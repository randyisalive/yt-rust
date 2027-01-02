import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PersonAddOutlinedIcon from "@mui/icons-material/PersonAddOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { AppInfo } from "../../types/app";

interface OnboardingViewProps {
  appInfo: AppInfo | null;
  error: string | null;
  onCreateLocalAccount: () => void;
  onContinuePreview: () => void;
  onOpenAbout: () => void;
}

export function OnboardingView({
  appInfo,
  error,
  onCreateLocalAccount,
  onContinuePreview,
  onOpenAbout,
}: OnboardingViewProps) {
  return (
    <Box
      sx={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        p: 3,
        bgcolor: "background.default",
      }}
    >
      <Paper
        variant="outlined"
        sx={{
          width: "100%",
          maxWidth: 440,
          p: { xs: 3, sm: 4 },
          borderRadius: 4,
          bgcolor: "background.paper",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: 2,
        }}
      >
        <Box
          sx={{
            width: 56,
            height: 40,
            borderRadius: 2.5,
            bgcolor: "primary.main",
            color: "primary.contrastText",
            display: "grid",
            placeItems: "center",
          }}
        >
          <PlayArrowIcon sx={{ fontSize: 28 }} />
        </Box>

        <Box>
          <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>
            Welcome to yt-rust
          </Typography>
          <Typography variant="body2" color="text.secondary">
            A local-first YouTube client powered by Rust. Create a private local profile with its
            own YouTube-style For You feed — optionally import your subscriptions, history, likes,
            and playlists from Google once, with zero persistent Google session.
          </Typography>
        </Box>

        {error && (
          <Alert severity="error" sx={{ width: "100%", textAlign: "left" }}>
            {error}
          </Alert>
        )}

        <Stack spacing={1.25} sx={{ width: "100%", mt: 0.5 }}>
          <Button
            variant="contained"
            size="large"
            fullWidth
            startIcon={<PersonAddOutlinedIcon />}
            onClick={onCreateLocalAccount}
            sx={{
              bgcolor: "text.primary",
              color: "background.paper",
              "&:hover": { opacity: 0.9, bgcolor: "text.primary" },
            }}
          >
            Create Local Account
          </Button>

          <Button
            color="inherit"
            size="small"
            onClick={onContinuePreview}
            sx={{ color: "text.secondary" }}
          >
            Explore dashboard
          </Button>
        </Stack>

        <Stack spacing={1} sx={{ width: "100%", pt: 1, textAlign: "left" }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "text.secondary" }}>
            <LockOutlinedIcon sx={{ fontSize: 15 }} />
            <Typography variant="caption">
              100% local profile — zero Google cookies stored on disk
            </Typography>
          </Stack>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "text.secondary" }}>
            <VerifiedUserOutlinedIcon sx={{ fontSize: 15 }} />
            <Typography variant="caption">
              Connect to Google only when importing your YouTube data, wiped immediately after
            </Typography>
          </Stack>
        </Stack>
      </Paper>

      <Box component="footer" sx={{ mt: 3 }}>
        <Chip
          size="small"
          variant="outlined"
          onClick={onOpenAbout}
          label={appInfo ? `${appInfo.displayVersion} (${appInfo.gitSha})` : "v1.0.0"}
          sx={{ cursor: "pointer" }}
        />
      </Box>
    </Box>
  );
}
