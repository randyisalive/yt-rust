import { useEffect, useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import ReportProblemOutlinedIcon from "@mui/icons-material/ReportProblemOutlined";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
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
import { FONT_MONO } from "../../theme";
import type { VideoSummary } from "../../types/app";

export type FlagAiRequest =
  | {
      kind: "video";
      video: VideoSummary;
      report: -1 | 1;
    }
  | {
      kind: "channel";
      channelId: string;
      channelTitle: string;
      flagged: boolean;
    };

interface FlagAiModalProps {
  request: FlagAiRequest | null;
  onCancel: () => void;
  onConfirm: (request: FlagAiRequest, alsoFlagChannel: boolean) => void;
}

export function FlagAiModal({ request, onCancel, onConfirm }: FlagAiModalProps) {
  const [alsoFlagChannel, setAlsoFlagChannel] = useState(false);

  useEffect(() => {
    setAlsoFlagChannel(false);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") onConfirm(request, alsoFlagChannel);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request, onConfirm, alsoFlagChannel]);

  const isVideoFlag = request?.kind === "video" && request.report === 1;
  const isVideoUnflag = request?.kind === "video" && request.report === -1;
  const isChannelFlag = request?.kind === "channel" && request.flagged;
  const isSafe = Boolean(isVideoUnflag || (request?.kind === "channel" && !request.flagged));

  const title = isVideoFlag
    ? "Flag this video as AI-generated?"
    : isVideoUnflag
      ? "Mark this video as Not AI?"
      : isChannelFlag
        ? "Flag this entire channel as AI?"
        : "Unflag this channel?";

  const subtitle = isVideoFlag
    ? "This video will be marked as AI-generated and hidden whenever No AI filter is enabled."
    : isVideoUnflag
      ? "Your override takes highest priority so this video stays visible even if auto-detection flagged it."
      : request?.kind === "channel" && request.flagged
        ? `All videos from "${request.channelTitle}" will be flagged as AI-generated and hidden when No AI is enabled.`
        : request?.kind === "channel"
          ? `Videos from "${request.channelTitle}" will no longer be flagged by your channel override.`
          : "";

  const confirmLabel = isVideoFlag
    ? alsoFlagChannel
      ? "Flag Video & Channel"
      : "Flag as AI"
    : isVideoUnflag
      ? "Mark as Not AI"
      : isChannelFlag
        ? "Flag Channel as AI"
        : "Unflag Channel";

  return (
    <Dialog open={Boolean(request)} onClose={onCancel} fullWidth maxWidth="xs">
      {request && (
        <>
          <DialogTitle sx={{ pr: 6 }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
              <Box
                sx={{
                  width: 36,
                  height: 36,
                  borderRadius: 2,
                  bgcolor: isSafe ? "success.main" : "warning.main",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                  opacity: 0.9,
                }}
              >
                {isSafe ? (
                  <VerifiedUserOutlinedIcon fontSize="small" />
                ) : (
                  <ReportProblemOutlinedIcon fontSize="small" />
                )}
              </Box>
              <Box>
                <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700, display: "block" }}>
                  {title}
                </Typography>
                <Typography variant="caption" color="text.secondary" component="span">
                  {subtitle}
                </Typography>
              </Box>
            </Stack>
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
            {request.kind === "video" && (
              <Paper
                variant="outlined"
                sx={{ p: 1.25, display: "flex", gap: 1.5, bgcolor: "background.default" }}
              >
                {request.video.thumbnailUrl && (
                  <Box
                    component="img"
                    src={request.video.thumbnailUrl}
                    alt={request.video.title}
                    sx={{ width: 108, height: 61, objectFit: "cover", borderRadius: 1.5, flexShrink: 0 }}
                  />
                )}
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {request.video.title}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                    {request.video.channelTitle ?? "YouTube"}
                  </Typography>
                  {request.video.aiReasons && (
                    <Typography variant="caption" color="warning.main" sx={{ display: "block", mt: 0.5 }}>
                      Detected signal: {request.video.aiReasons}
                    </Typography>
                  )}
                </Box>
              </Paper>
            )}

            {request.kind === "channel" && (
              <Paper variant="outlined" sx={{ p: 1.5, bgcolor: "background.default" }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {request.channelTitle}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ fontFamily: FONT_MONO }}>
                  {request.channelId}
                </Typography>
              </Paper>
            )}

            {isVideoFlag && request.video.channelId && (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={alsoFlagChannel}
                    onChange={(e) => setAlsoFlagChannel(e.target.checked)}
                    size="small"
                  />
                }
                label={
                  <Typography variant="body2">
                    Also flag <strong>{request.video.channelTitle ?? "this channel"}</strong> as AI
                    (manageable in Settings)
                  </Typography>
                }
              />
            )}
          </DialogContent>

          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button color="inherit" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color={isVideoUnflag ? "primary" : isSafe ? "success" : "warning"}
              startIcon={
                isVideoUnflag ? (
                  <VerifiedUserOutlinedIcon fontSize="small" />
                ) : (
                  <ReportProblemOutlinedIcon fontSize="small" />
                )
              }
              onClick={() => onConfirm(request, alsoFlagChannel)}
            >
              {confirmLabel}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
