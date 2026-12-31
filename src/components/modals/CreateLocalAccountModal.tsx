import { useEffect, useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import PersonAddOutlinedIcon from "@mui/icons-material/PersonAddOutlined";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

interface CreateLocalAccountModalProps {
  open: boolean;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (params: {
    displayName: string;
    handle: string | null;
    avatarUrl: string | null;
  }) => void;
}

function deriveSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return slug || "user";
}

export function CreateLocalAccountModal({
  open,
  loading = false,
  error = null,
  onClose,
  onSubmit,
}: CreateLocalAccountModalProps) {
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");

  useEffect(() => {
    if (!open) {
      setDisplayName("");
      setHandle("");
      setAvatarUrl("");
    }
  }, [open]);

  const trimmedName = displayName.trim();
  const previewSlug = deriveSlug(trimmedName);
  const initial = (trimmedName || "U").slice(0, 1).toUpperCase();
  const normalizedHandle = handle.trim()
    ? handle.trim().startsWith("@")
      ? handle.trim()
      : `@${handle.trim()}`
    : `@${previewSlug}`;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName || loading) return;
    onSubmit({
      displayName: trimmedName,
      handle: handle.trim() || null,
      avatarUrl: avatarUrl.trim() || null,
    });
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleFormSubmit}>
        <DialogTitle sx={{ pr: 6 }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
            <Box
              sx={{
                width: 36,
                height: 36,
                borderRadius: 2,
                bgcolor: "action.hover",
                color: "primary.main",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <PersonAddOutlinedIcon fontSize="small" />
            </Box>
            <Box>
              <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700, display: "block" }}>
                Create Local Account
              </Typography>
              <Typography variant="caption" color="text.secondary" component="span">
                100% private profile stored on this device — no Google login required.
              </Typography>
            </Box>
          </Stack>
          <IconButton
            type="button"
            onClick={onClose}
            aria-label="Close"
            size="small"
            sx={{ position: "absolute", right: 12, top: 12 }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <Paper
            variant="outlined"
            sx={{ p: 1.5, display: "flex", alignItems: "center", gap: 1.5, bgcolor: "background.default" }}
          >
            <Avatar
              src={avatarUrl.trim() || undefined}
              alt={trimmedName || "Local profile"}
              sx={{ width: 44, height: 44, bgcolor: "primary.main", fontWeight: 700 }}
            >
              {initial}
            </Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                  {trimmedName || "Your Name"}
                </Typography>
                <Chip size="small" label="Local" sx={{ height: 18, fontSize: 10 }} />
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {normalizedHandle}
              </Typography>
            </Box>
          </Paper>

          <TextField
            label="Display name"
            required
            fullWidth
            size="small"
            placeholder="e.g. Alex"
            value={displayName}
            autoFocus
            slotProps={{ htmlInput: { maxLength: 50 } }}
            onChange={(e) => setDisplayName(e.target.value)}
          />

          <TextField
            label="Handle (optional)"
            fullWidth
            size="small"
            placeholder={`@${previewSlug}`}
            value={handle}
            slotProps={{ htmlInput: { maxLength: 32 } }}
            onChange={(e) => setHandle(e.target.value)}
          />

          <TextField
            label="Avatar URL (optional)"
            type="url"
            fullWidth
            size="small"
            placeholder="https://example.com/avatar.png"
            value={avatarUrl}
            onChange={(e) => setAvatarUrl(e.target.value)}
          />

          <Alert
            severity="info"
            icon={<VerifiedUserOutlinedIcon fontSize="small" />}
            sx={{ py: 0.5 }}
          >
            <Typography variant="caption">
              Includes isolated Home feed, Subscriptions, Watch History, Liked Videos, Watch Later,
              Want to Watch, AI filters, and User Stats.
            </Typography>
          </Alert>

          {error && <Alert severity="error">{error}</Alert>}
        </DialogContent>

        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button type="button" color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            color="primary"
            disabled={loading || !trimmedName}
          >
            {loading ? "Creating..." : "Create Account"}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
