import CloseIcon from "@mui/icons-material/Close";
import DownloadForOfflineIcon from "@mui/icons-material/DownloadForOffline";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { UpdateCheckResult, UpdateProgress } from "../../types/app";

interface UpdateBannerProps {
  update: UpdateCheckResult;
  installing: boolean;
  progress: UpdateProgress | null;
  error: string | null;
  onInstall: () => void;
  onOpenDetails: () => void;
  onDismiss: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateBanner({
  update,
  installing,
  progress,
  error,
  onInstall,
  onOpenDetails,
  onDismiss,
}: UpdateBannerProps) {
  const pct = progress?.percent ?? null;
  const label = installing
    ? progress?.phase === "installing"
      ? `Installing v${update.latestVersion} and restarting…`
      : progress?.total
        ? `Downloading v${update.latestVersion}… ${formatMb(progress.downloaded)} / ${formatMb(progress.total)}`
        : `Downloading v${update.latestVersion}…`
    : `yt-rust v${update.latestVersion} is ready (you have v${update.currentVersion})`;

  return (
    <Box sx={{ position: "relative", borderBottom: 1, borderColor: "divider" }}>
      <Alert
        severity={error ? "error" : "info"}
        role="status"
        icon={
          installing ? (
            <CircularProgress size={16} color="inherit" />
          ) : (
            <DownloadForOfflineIcon fontSize="small" />
          )
        }
        action={
          !installing ? (
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <Button size="small" color="inherit" onClick={onOpenDetails}>
                Notes
              </Button>
              <Button size="small" variant="contained" color="primary" onClick={onInstall}>
                Update &amp; Restart
              </Button>
              <IconButton
                size="small"
                color="inherit"
                onClick={onDismiss}
                aria-label="Dismiss update notification"
                title="Dismiss"
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Stack>
          ) : undefined
        }
        sx={{
          borderRadius: 0,
          py: 0.5,
          px: 2,
          alignItems: "center",
          "& .MuiAlert-message": {
            display: "flex",
            alignItems: "center",
            gap: 1.5,
            flexWrap: "wrap",
          },
        }}
      >
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {label}
        </Typography>
        {error && (
          <Typography variant="caption" color="error.main">
            {error}
          </Typography>
        )}
      </Alert>

      {installing && (
        <LinearProgress
          variant={pct !== null ? "determinate" : "indeterminate"}
          value={pct ?? undefined}
          sx={{ height: 3 }}
        />
      )}
    </Box>
  );
}
