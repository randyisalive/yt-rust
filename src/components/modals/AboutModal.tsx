import { useEffect, useState } from "react";
import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import CloseIcon from "@mui/icons-material/Close";
import DownloadForOfflineIcon from "@mui/icons-material/DownloadForOffline";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import MemoryIcon from "@mui/icons-material/Memory";
import RefreshIcon from "@mui/icons-material/Refresh";
import StorageIcon from "@mui/icons-material/Storage";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { checkForUpdates, isTauriRuntime, ROADMAP_MILESTONES } from "../../lib/ipc";
import { FONT_MONO } from "../../theme";
import { UpdaterStatusPanel } from "../ui/UpdaterStatusPanel";
import type {
  AppInfo,
  CacheStats,
  DbHealth,
  UpdateCheckResult,
  UpdateProgress,
} from "../../types/app";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  appInfo: AppInfo | null;
  dbHealth: DbHealth | null;
  cacheStats: CacheStats | null;
  onOpenChangelog?: () => void;
  autoCheckToken?: number;
  availableUpdate?: UpdateCheckResult | null;
  installingUpdate?: boolean;
  updateProgress?: UpdateProgress | null;
  updateError?: string | null;
  onUpdateFound?: (info: UpdateCheckResult) => void;
  onInstallUpdate?: () => void;
}

function KeyValueGrid({ rows }: { rows: Array<{ label: string; value: React.ReactNode }> }) {
  return (
    <Box
      component="dl"
      sx={{
        display: "grid",
        gridTemplateColumns: "150px 1fr",
        rowGap: 0.75,
        columnGap: 2,
        m: 0,
        fontSize: 13,
      }}
    >
      {rows.map((row) => (
        <Box key={row.label} sx={{ display: "contents" }}>
          <Typography component="dt" variant="body2" color="text.secondary">
            {row.label}
          </Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, wordBreak: "break-word" }}>
            {row.value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

export function AboutModal({
  open,
  onClose,
  appInfo,
  dbHealth,
  cacheStats,
  onOpenChangelog,
  autoCheckToken = 0,
  availableUpdate = null,
  installingUpdate = false,
  updateProgress = null,
  updateError = null,
  onUpdateFound,
  onInstallUpdate,
}: AboutModalProps) {
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(availableUpdate);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [statusTriggerToken, setStatusTriggerToken] = useState(0);

  useEffect(() => {
    if (availableUpdate) setUpdateInfo(availableUpdate);
  }, [availableUpdate]);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setCheckError(null);
    setStatusTriggerToken((n) => n + 1);
    try {
      const result = await checkForUpdates();
      setUpdateInfo(result);
      if (result.hasUpdate) onUpdateFound?.(result);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    if (!open || autoCheckToken === 0) return;
    void handleCheckUpdate();
  }, [open, autoCheckToken]);

  const runtimeLabel = isTauriRuntime() ? "Tauri v2 Native Desktop" : "Web Preview Mode";
  const canSelfUpdate = isTauriRuntime() && Boolean(onInstallUpdate);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" scroll="paper">
      <DialogTitle sx={{ pr: 6 }}>
        <Typography variant="h6" component="span" sx={{ fontWeight: 700, display: "block" }}>
          About yt-rust
        </Typography>
        <Typography variant="body2" color="text.secondary" component="span">
          {appInfo?.displayVersion ?? "v0.9.1"} · {runtimeLabel}
        </Typography>
        <IconButton
          onClick={onClose}
          aria-label="Close modal"
          size="small"
          sx={{ position: "absolute", right: 12, top: 12 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}>
            <Button
              size="small"
              variant="outlined"
              onClick={() => void handleCheckUpdate()}
              disabled={checkingUpdate || installingUpdate}
              startIcon={
                checkingUpdate ? (
                  <CircularProgress size={13} color="inherit" />
                ) : (
                  <RefreshIcon fontSize="small" />
                )
              }
            >
              {checkingUpdate ? "Checking..." : "Check for Updates"}
            </Button>
            {canSelfUpdate && updateInfo?.hasUpdate && (
              <Button
                size="small"
                variant="contained"
                color="primary"
                onClick={() => onInstallUpdate?.()}
                disabled={installingUpdate}
                startIcon={<DownloadForOfflineIcon fontSize="small" />}
              >
                {installingUpdate
                  ? updateProgress?.phase === "installing"
                    ? "Restarting..."
                    : `Downloading${updateProgress?.percent != null ? ` ${updateProgress.percent}%` : "..."}`
                  : `Install v${updateInfo.latestVersion} & Restart`}
              </Button>
            )}
            {onOpenChangelog && (
              <Button
                size="small"
                color="inherit"
                onClick={() => {
                  onClose();
                  onOpenChangelog();
                }}
              >
                View Changelog
              </Button>
            )}
            {updateInfo && !installingUpdate && (
              <Typography variant="caption" color="text.secondary">
                {updateInfo.hasUpdate
                  ? `v${updateInfo.latestVersion} available!`
                  : `Up to date (v${updateInfo.currentVersion})`}
              </Typography>
            )}
          </Stack>

          {installingUpdate && (
            <LinearProgress
              variant={updateProgress?.percent != null ? "determinate" : "indeterminate"}
              value={updateProgress?.percent ?? undefined}
              sx={{ borderRadius: 99, height: 6 }}
            />
          )}

          {(updateError || checkError) && (
            <Alert severity="error" sx={{ py: 0.25 }}>
              {updateError ?? checkError}
            </Alert>
          )}

          {updateInfo?.hasUpdate && updateInfo.releaseNotes && (
            <Paper
              variant="outlined"
              component="pre"
              sx={{
                p: 1.5,
                m: 0,
                bgcolor: "background.default",
                fontFamily: FONT_MONO,
                fontSize: 12,
                whiteSpace: "pre-wrap",
                maxHeight: 160,
                overflowY: "auto",
              }}
            >
              {updateInfo.releaseNotes}
            </Paper>
          )}

          <UpdaterStatusPanel compact triggerToken={statusTriggerToken} />
        </Stack>

        <Divider />

        <Stack spacing={1.25}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <MemoryIcon sx={{ fontSize: 16, color: "text.secondary" }} />
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              Build Metadata
            </Typography>
          </Stack>
          <KeyValueGrid
            rows={[
              { label: "SemVer", value: appInfo?.version ?? "0.9.1" },
              {
                label: "Git Commit",
                value: <Box component="span" sx={{ fontFamily: FONT_MONO }}>{appInfo?.gitSha ?? "dev"}</Box>,
              },
              { label: "Build Profile", value: appInfo?.buildProfile ?? "unknown" },
              { label: "Build Date", value: appInfo?.buildDate ?? "-" },
              {
                label: "Target",
                value: <Box component="span" sx={{ fontFamily: FONT_MONO }}>{appInfo?.target ?? "-"}</Box>,
              },
            ]}
          />
        </Stack>

        <Divider />

        <Stack spacing={1.25}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <StorageIcon sx={{ fontSize: 16, color: "text.secondary" }} />
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              Two-Tier Local Cache
            </Typography>
          </Stack>
          <KeyValueGrid
            rows={[
              {
                label: "L1 Memory (moka)",
                value: cacheStats
                  ? `${cacheStats.feedEntries} feeds / ${cacheStats.playerEntries} players (${cacheStats.hitRatePercent}% hit)`
                  : "Unavailable",
              },
              {
                label: "L2 Disk (SQLite)",
                value: dbHealth
                  ? `${dbHealth.journalMode} · sync=${dbHealth.synchronousMode}`
                  : "Unavailable",
              },
              {
                label: "Schema Version",
                value: `v${dbHealth?.schemaVersion ?? appInfo?.schemaVersion ?? 1}`,
              },
              {
                label: "DB Health",
                value: (
                  <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                    <CheckCircleOutlinedIcon sx={{ fontSize: 15, color: "success.main" }} />
                    <span>{dbHealth?.isHealthy ? "Healthy" : "Pending"}</span>
                  </Stack>
                ),
              },
            ]}
          />
        </Stack>

        <Divider />

        <Stack spacing={1}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <FolderOpenIcon sx={{ fontSize: 16, color: "text.secondary" }} />
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              Local Paths
            </Typography>
          </Stack>
          <KeyValueGrid
            rows={[
              {
                label: "Data",
                value: (
                  <Box component="code" sx={{ fontFamily: FONT_MONO, fontSize: 12 }}>
                    {appInfo?.dataDir ?? "-"}
                  </Box>
                ),
              },
              {
                label: "Logs",
                value: (
                  <Box component="code" sx={{ fontFamily: FONT_MONO, fontSize: 12 }}>
                    {appInfo?.logDir ?? "-"}
                  </Box>
                ),
              },
            ]}
          />
        </Stack>

        <Divider />

        <Stack spacing={1}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            Roadmap Progress ({ROADMAP_MILESTONES.filter((m) => m.status === "done").length} /{" "}
            {ROADMAP_MILESTONES.length} Shipped)
          </Typography>
          <Stack spacing={0.75}>
            {ROADMAP_MILESTONES.map((m) => (
              <Stack
                key={m.version}
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", justifyContent: "space-between" }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
                  <Chip
                    size="small"
                    label={m.version}
                    sx={{ height: 20, fontSize: 11, fontFamily: FONT_MONO, flexShrink: 0 }}
                  />
                  <Typography variant="body2" noWrap>
                    {m.title}
                  </Typography>
                </Stack>
                <Chip
                  size="small"
                  label={
                    m.status === "done"
                      ? "Done"
                      : m.status === "in_progress"
                        ? "Active"
                        : "Planned"
                  }
                  color={
                    m.status === "done"
                      ? "success"
                      : m.status === "in_progress"
                        ? "warning"
                        : "default"
                  }
                  variant="outlined"
                  sx={{ height: 20, fontSize: 11, flexShrink: 0 }}
                />
              </Stack>
            ))}
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}
