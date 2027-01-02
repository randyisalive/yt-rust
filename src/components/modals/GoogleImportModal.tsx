import { useEffect, useRef, useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import CloudDownloadOutlinedIcon from "@mui/icons-material/CloudDownloadOutlined";
import CookieOutlinedIcon from "@mui/icons-material/CookieOutlined";
import FolderZipOutlinedIcon from "@mui/icons-material/FolderZipOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import {
  cancelGoogleImport,
  getGoogleImportStatus,
  importYoutubeData,
  isTauriRuntime,
  onGoogleImportProgress,
  startGoogleImportAuth,
  startGoogleImportWithCookies,
} from "../../lib/ipc";
import { extractTakeoutZip } from "../../lib/takeoutZip";
import type { GoogleImportOptions, GoogleImportProgress } from "../../types/app";

interface GoogleImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

const DEFAULT_OPTIONS: GoogleImportOptions = {
  importProfile: true,
  importSubscriptions: true,
  importHistory: true,
  historyLimit: 1000,
  importLiked: true,
  importWatchLater: true,
  importPlaylists: true,
  mode: "merge",
};

type ImportTab = "google_login" | "cookies" | "takeout";

export function GoogleImportModal({ open, onClose, onImported }: GoogleImportModalProps) {
  const isDesktop = isTauriRuntime();
  const [tab, setTab] = useState<ImportTab>(isDesktop ? "google_login" : "cookies");
  const [options, setOptions] = useState<GoogleImportOptions>(DEFAULT_OPTIONS);
  const [cookieHeader, setCookieHeader] = useState("");
  const [progress, setProgress] = useState<GoogleImportProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [takeoutMessage, setTakeoutMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      completedRef.current = false;
      setError(null);
      setTakeoutMessage(null);
      return;
    }
    setTab(isDesktop ? "google_login" : "cookies");
    void getGoogleImportStatus().then((st) => {
      if (st.active?.running) {
        setProgress(st.active);
        setBusy(true);
      }
    });
  }, [open, isDesktop]);

  useEffect(() => {
    if (!open) return;
    let unlisten: (() => void) | null = null;
    void onGoogleImportProgress((p) => {
      setProgress(p);
      setBusy(p.running);
      if (p.error) setError(p.error);
      if (!p.running && (p.stage === "done" || p.stage === "cancelled") && !completedRef.current) {
        completedRef.current = true;
        onImported();
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [open, onImported]);

  // Poll status on web/yt-server where Tauri events are unavailable.
  useEffect(() => {
    if (!open || isDesktop || !busy) return;
    const timer = window.setInterval(() => {
      void getGoogleImportStatus().then((st) => {
        if (!st.active) return;
        setProgress(st.active);
        if (!st.active.running) {
          setBusy(false);
          if (st.active.error) setError(st.active.error);
          if (!completedRef.current && (st.active.stage === "done" || st.active.stage === "cancelled")) {
            completedRef.current = true;
            onImported();
          }
        }
      });
    }, 900);
    return () => window.clearInterval(timer);
  }, [open, isDesktop, busy, onImported]);

  const handleStartWebviewImport = async () => {
    setError(null);
    setBusy(true);
    completedRef.current = false;
    try {
      await startGoogleImportAuth(options);
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStartCookieImport = async () => {
    const trimmed = cookieHeader.trim();
    if (!trimmed) {
      setError("Paste your YouTube Cookie header first.");
      return;
    }
    setError(null);
    setBusy(true);
    completedRef.current = false;
    try {
      await startGoogleImportWithCookies(trimmed, options);
      setCookieHeader("");
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCancel = async () => {
    await cancelGoogleImport().catch(() => {});
  };

  const handleTakeoutFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setTakeoutMessage(null);
    setBusy(true);
    try {
      if (file.name.toLowerCase().endsWith(".zip")) {
        const extracted = await extractTakeoutZip(file);
        const notes: string[] = [];
        for (const entry of extracted) {
          const summary = await importYoutubeData(entry.content, options.mode);
          notes.push(`${entry.name}: ${summary.message}`);
        }
        setTakeoutMessage(notes.join(" · "));
      } else {
        const text = await file.text();
        const summary = await importYoutubeData(text, options.mode);
        setTakeoutMessage(summary.message);
      }
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ pr: 6 }}>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
          <CloudDownloadOutlinedIcon color="primary" />
          <Box>
            <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700, display: "block" }}>
              Import YouTube Data from Google
            </Typography>
            <Typography variant="caption" color="text.secondary" component="span">
              One-time read-only import into your local account. Zero Google cookies are stored.
            </Typography>
          </Box>
        </Stack>
        <IconButton
          onClick={onClose}
          disabled={busy}
          aria-label="Close"
          size="small"
          sx={{ position: "absolute", right: 12, top: 12 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <Alert severity="info" icon={<LockOutlinedIcon fontSize="small" />} sx={{ py: 0.5 }}>
          <Typography variant="caption">
            Credentials exist strictly in RAM for this import only. On desktop, the isolated auth
            window clears all browsing data and closes immediately after capture.
          </Typography>
        </Alert>

        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v as ImportTab)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{ borderBottom: 1, borderColor: "divider", minHeight: 38 }}
        >
          {isDesktop && (
            <Tab
              value="google_login"
              label="Connect Google"
              icon={<CloudDownloadOutlinedIcon sx={{ fontSize: 16 }} />}
              iconPosition="start"
              sx={{ minHeight: 38, textTransform: "none" }}
            />
          )}
          <Tab
            value="cookies"
            label="One-Time Cookie"
            icon={<CookieOutlinedIcon sx={{ fontSize: 16 }} />}
            iconPosition="start"
            sx={{ minHeight: 38, textTransform: "none" }}
          />
          <Tab
            value="takeout"
            label="Takeout / Backup"
            icon={<FolderZipOutlinedIcon sx={{ fontSize: 16 }} />}
            iconPosition="start"
            sx={{ minHeight: 38, textTransform: "none" }}
          />
        </Tabs>

        {/* Conflict mode + dataset selector */}
        <Paper variant="outlined" sx={{ p: 1.5, bgcolor: "background.default" }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1}
            sx={{ alignItems: { sm: "center" }, justifyContent: "space-between", mb: tab === "takeout" ? 0 : 1 }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Conflict mode
            </Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={options.mode}
              disabled={busy}
              onChange={(_, v) => {
                if (v) setOptions((prev) => ({ ...prev, mode: v as "merge" | "replace" }));
              }}
            >
              <ToggleButton value="merge" sx={{ textTransform: "none", py: 0.25, px: 1.5 }}>
                Merge
              </ToggleButton>
              <ToggleButton value="replace" sx={{ textTransform: "none", py: 0.25, px: 1.5 }}>
                Replace
              </ToggleButton>
            </ToggleButtonGroup>
          </Stack>

          {tab !== "takeout" && (
            <Stack spacing={0.25}>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 0 }}>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={options.importProfile}
                      disabled={busy}
                      onChange={(e) => setOptions((p) => ({ ...p, importProfile: e.target.checked }))}
                    />
                  }
                  label={<Typography variant="body2">Profile (name, handle, avatar)</Typography>}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={options.importSubscriptions}
                      disabled={busy}
                      onChange={(e) =>
                        setOptions((p) => ({ ...p, importSubscriptions: e.target.checked }))
                      }
                    />
                  }
                  label={<Typography variant="body2">All Subscriptions</Typography>}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={options.importHistory}
                      disabled={busy}
                      onChange={(e) => setOptions((p) => ({ ...p, importHistory: e.target.checked }))}
                    />
                  }
                  label={<Typography variant="body2">Watch History</Typography>}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={options.importLiked}
                      disabled={busy}
                      onChange={(e) => setOptions((p) => ({ ...p, importLiked: e.target.checked }))}
                    />
                  }
                  label={<Typography variant="body2">Liked Videos</Typography>}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={options.importWatchLater}
                      disabled={busy}
                      onChange={(e) =>
                        setOptions((p) => ({ ...p, importWatchLater: e.target.checked }))
                      }
                    />
                  }
                  label={<Typography variant="body2">Watch Later</Typography>}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={options.importPlaylists}
                      disabled={busy}
                      onChange={(e) => setOptions((p) => ({ ...p, importPlaylists: e.target.checked }))}
                    />
                  }
                  label={<Typography variant="body2">Saved Playlists</Typography>}
                />
              </Box>
              {options.importHistory && (
                <TextField
                  select
                  size="small"
                  label="History import depth"
                  value={options.historyLimit}
                  disabled={busy}
                  onChange={(e) => setOptions((p) => ({ ...p, historyLimit: Number(e.target.value) }))}
                  sx={{ mt: 1, maxWidth: 240 }}
                >
                  <MenuItem value={200}>Quick (~200 videos)</MenuItem>
                  <MenuItem value={1000}>Standard (~1,000 videos)</MenuItem>
                  <MenuItem value={5000}>Deep (~5,000 videos)</MenuItem>
                </TextField>
              )}
            </Stack>
          )}
        </Paper>

        {tab === "google_login" && isDesktop && (
          <Stack spacing={1.25}>
            <Typography variant="body2" color="text.secondary">
              Opens an isolated Google sign-in window, harvests your selected YouTube datasets,
              immediately clears the WebView and wipes all cookies from RAM, and rebuilds your local
              For You feed.
            </Typography>
            <Button
              variant="contained"
              color="primary"
              disabled={busy}
              onClick={handleStartWebviewImport}
              startIcon={<CloudDownloadOutlinedIcon />}
            >
              {busy ? "Import Running..." : "Connect Google Account (One-Time Import)"}
            </Button>
          </Stack>
        )}

        {tab === "cookies" && (
          <Stack spacing={1.25}>
            <Typography variant="body2" color="text.secondary">
              Open <code>youtube.com</code> in your browser, copy the <code>Cookie</code> request
              header from DevTools Network tab, and paste it below. It is used once in memory and
              immediately wiped.
            </Typography>
            <TextField
              multiline
              minRows={3}
              maxRows={6}
              fullWidth
              size="small"
              placeholder="SAPISID=...; SID=...; HSID=...; SSID=..."
              value={cookieHeader}
              disabled={busy}
              onChange={(e) => setCookieHeader(e.target.value)}
            />
            <Button
              variant="contained"
              color="primary"
              disabled={busy || !cookieHeader.trim()}
              onClick={handleStartCookieImport}
              startIcon={<CookieOutlinedIcon />}
            >
              {busy ? "Importing..." : "Run One-Time Cookie Import"}
            </Button>
          </Stack>
        )}

        {tab === "takeout" && (
          <Stack spacing={1.25}>
            <Typography variant="body2" color="text.secondary">
              Import a Google Takeout <code>.zip</code> archive, <code>subscriptions.csv</code>,{" "}
              <code>watch-history.json</code>, or a <code>yt-rust</code> JSON backup — completely
              offline.
            </Typography>
            <input
              ref={fileRef}
              type="file"
              accept=".zip,.json,.csv"
              hidden
              onChange={handleTakeoutFile}
            />
            <Button
              variant="contained"
              color="primary"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              startIcon={<FolderZipOutlinedIcon />}
            >
              Choose Takeout ZIP / CSV / JSON
            </Button>
            {takeoutMessage && <Alert severity="success">{takeoutMessage}</Alert>}
          </Stack>
        )}

        {progress && (
          <Paper variant="outlined" sx={{ p: 1.5, bgcolor: "background.default" }}>
            <Stack spacing={1}>
              <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {progress.message || progress.stage}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {progress.percent}%
                </Typography>
              </Stack>
              <LinearProgress
                variant="determinate"
                value={Math.min(100, Math.max(0, progress.percent))}
                sx={{ height: 6, borderRadius: 99 }}
              />
              <Typography variant="caption" color="text.secondary">
                Subs: {progress.subscriptionsImported} · History: {progress.historyImported} ·
                Liked: {progress.likedImported} · Watch Later: {progress.watchLaterImported} ·
                Playlists: {progress.playlistsImported} ({progress.playlistItemsImported} items)
              </Typography>
              {progress.running && (
                <Button size="small" color="warning" onClick={handleCancel} sx={{ alignSelf: "flex-start" }}>
                  Cancel Import
                </Button>
              )}
            </Stack>
          </Paper>
        )}

        {error && <Alert severity="error">{error}</Alert>}
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy} color="inherit">
          {progress?.stage === "done" ? "Done" : "Close"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
