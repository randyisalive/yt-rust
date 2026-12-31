import { useEffect, useState } from "react";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import CloseIcon from "@mui/icons-material/Close";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { VideoSummary } from "../../types/app";

interface SwitchVideoModalProps {
  currentVideo: VideoSummary | null;
  nextVideo: VideoSummary | null;
  onCancel: () => void;
  onConfirm: (dontAskAgain: boolean) => void;
}

export function SwitchVideoModal({
  currentVideo,
  nextVideo,
  onCancel,
  onConfirm,
}: SwitchVideoModalProps) {
  const [dontAskAgain, setDontAskAgain] = useState(false);

  useEffect(() => {
    setDontAskAgain(false);
  }, [nextVideo?.id]);

  useEffect(() => {
    if (!currentVideo || !nextVideo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") onConfirm(dontAskAgain);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentVideo, nextVideo, onConfirm, dontAskAgain]);

  const open = Boolean(currentVideo && nextVideo);

  return (
    <Dialog open={open} onClose={onCancel} fullWidth maxWidth="sm">
      {currentVideo && nextVideo && (
        <>
          <DialogTitle sx={{ pr: 6 }}>
            <Typography variant="h6" component="span" sx={{ fontWeight: 700, display: "block" }}>
              Switch to a new video?
            </Typography>
            <Typography variant="body2" color="text.secondary" component="span">
              Playing this video will replace what you&apos;re currently watching.
            </Typography>
            <IconButton
              onClick={onCancel}
              aria-label="Close"
              size="small"
              sx={{ position: "absolute", right: 12, top: 12 }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </DialogTitle>

          <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1.5}
              sx={{ alignItems: "center" }}
            >
              <Paper variant="outlined" sx={{ flex: 1, p: 1.25, width: "100%", bgcolor: "background.default" }}>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block", mb: 0.75, fontWeight: 600, textTransform: "uppercase" }}
                >
                  Currently playing
                </Typography>
                {currentVideo.thumbnailUrl && (
                  <Box
                    component="img"
                    src={currentVideo.thumbnailUrl}
                    alt={currentVideo.title}
                    sx={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", borderRadius: 1.5, mb: 1 }}
                  />
                )}
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {currentVideo.title}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {currentVideo.channelTitle ?? "YouTube"}
                </Typography>
              </Paper>

              <ArrowForwardIcon
                sx={{
                  color: "text.secondary",
                  transform: { xs: "rotate(90deg)", sm: "none" },
                  flexShrink: 0,
                }}
              />

              <Paper
                variant="outlined"
                sx={{
                  flex: 1,
                  p: 1.25,
                  width: "100%",
                  borderColor: "primary.main",
                  bgcolor: "background.default",
                }}
              >
                <Typography
                  variant="caption"
                  color="primary.main"
                  sx={{ display: "block", mb: 0.75, fontWeight: 700, textTransform: "uppercase" }}
                >
                  Selected video
                </Typography>
                {nextVideo.thumbnailUrl && (
                  <Box
                    component="img"
                    src={nextVideo.thumbnailUrl}
                    alt={nextVideo.title}
                    sx={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", borderRadius: 1.5, mb: 1 }}
                  />
                )}
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {nextVideo.title}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {nextVideo.channelTitle ?? "YouTube"}
                </Typography>
              </Paper>
            </Stack>

            <FormControlLabel
              control={
                <Checkbox
                  checked={dontAskAgain}
                  onChange={(e) => setDontAskAgain(e.target.checked)}
                  size="small"
                />
              }
              label={
                <Typography variant="body2" color="text.secondary">
                  Don&apos;t ask again (can be changed in Settings)
                </Typography>
              }
            />
          </DialogContent>

          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button color="inherit" onClick={onCancel}>
              Keep Watching
            </Button>
            <Button
              variant="contained"
              color="primary"
              startIcon={<PlayArrowIcon fontSize="small" />}
              onClick={() => onConfirm(dontAskAgain)}
            >
              Play New Video
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
