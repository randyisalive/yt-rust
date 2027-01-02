import { useEffect, useState } from "react";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { VideoSummary } from "../../types/app";

interface SwitchVideoModalProps {
  currentVideo: VideoSummary | null;
  nextVideo: VideoSummary | null;
  onCancel: () => void;
  onConfirm: (dontAskAgain: boolean) => void;
}

interface PreviewCardProps {
  video: VideoSummary;
  label: string;
  variant: "current" | "next";
}

function VideoPreviewCard({ video, label, variant }: PreviewCardProps) {
  const isNext = variant === "next";
  const percentWatched = Math.min(100, Math.max(0, video.percentWatched ?? 0));

  return (
    <Box
      sx={(t) => ({
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        height: "100%",
        p: 1,
        borderRadius: "14px",
        transition: "background-color 180ms ease, border-color 180ms ease",
        border: "1px solid",
        borderColor: isNext ? "rgba(255, 255, 255, 0.14)" : "transparent",
        bgcolor: isNext ? "rgba(255, 255, 255, 0.045)" : "rgba(255, 255, 255, 0.02)",
        ...t.applyStyles("light", {
          borderColor: isNext ? "rgba(0, 0, 0, 0.10)" : "transparent",
          bgcolor: isNext ? "rgba(0, 0, 0, 0.035)" : "rgba(0, 0, 0, 0.015)",
        }),
      })}
    >
      <Box
        sx={{
          position: "relative",
          width: "100%",
          aspectRatio: "16 / 9",
          borderRadius: "10px",
          overflow: "hidden",
          bgcolor: "action.hover",
          mb: 1.25,
          flexShrink: 0,
        }}
      >
        {video.thumbnailUrl && (
          <Box
            component="img"
            src={video.thumbnailUrl}
            alt={video.title}
            sx={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
              opacity: isNext ? 1 : 0.72,
              filter: isNext ? "none" : "saturate(0.75)",
              transition: "opacity 180ms ease, filter 180ms ease",
            }}
          />
        )}

        {/* Top gradient scrim so the overlaid status pill always reads crisply */}
        <Box
          sx={{
            position: "absolute",
            inset: "0 0 auto 0",
            height: 44,
            background: "linear-gradient(to bottom, rgba(0,0,0,0.58), transparent)",
            pointerEvents: "none",
          }}
        />

        {/* Status pill overlaid on thumbnail */}
        <Box
          sx={{
            position: "absolute",
            top: 8,
            left: 8,
            display: "inline-flex",
            alignItems: "center",
            gap: 0.6,
            px: 1,
            py: 0.3,
            borderRadius: "999px",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            bgcolor: isNext ? "primary.main" : "rgba(15, 15, 15, 0.68)",
            color: "#ffffff",
            fontSize: "0.6875rem",
            fontWeight: 700,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            lineHeight: 1.2,
            boxShadow: isNext ? "0 2px 10px rgba(255, 0, 51, 0.32)" : "none",
          }}
        >
          {isNext && (
            <Box
              component="span"
              sx={{
                width: 5,
                height: 5,
                borderRadius: "50%",
                bgcolor: "#ffffff",
                opacity: 0.9,
              }}
            />
          )}
          {label}
        </Box>

        {/* Duration / Live pill */}
        {(video.isLive || video.durationText) && (
          <Box
            sx={{
              position: "absolute",
              bottom: percentWatched > 0 && !isNext ? 8 : 6,
              right: 6,
              px: 0.75,
              py: 0.2,
              borderRadius: "6px",
              bgcolor: video.isLive ? "primary.main" : "rgba(10, 10, 10, 0.78)",
              backdropFilter: "blur(6px)",
              WebkitBackdropFilter: "blur(6px)",
              color: "#ffffff",
              fontSize: "0.6875rem",
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              lineHeight: 1.3,
            }}
          >
            {video.isLive ? "LIVE" : video.durationText}
          </Box>
        )}

        {/* Resume progress bar on currently playing video */}
        {!isNext && percentWatched > 0 && (
          <Box
            sx={{
              position: "absolute",
              inset: "auto 0 0 0",
              height: 3,
              bgcolor: "rgba(255, 255, 255, 0.22)",
            }}
          >
            <Box
              sx={{
                height: "100%",
                width: `${percentWatched}%`,
                bgcolor: "primary.main",
              }}
            />
          </Box>
        )}
      </Box>

      <Box sx={{ px: 0.5, pb: 0.5, display: "flex", flexDirection: "column", flex: 1 }}>
        <Typography
          variant="body2"
          title={video.title}
          sx={{
            fontWeight: 600,
            lineHeight: 1.35,
            color: isNext ? "text.primary" : "text.secondary",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            mb: 0.5,
          }}
        >
          {video.title}
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          sx={{ mt: "auto", opacity: isNext ? 0.9 : 0.72 }}
        >
          {video.channelTitle ?? "YouTube"}
        </Typography>
      </Box>
    </Box>
  );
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
      if (e.key !== "Enter") return;
      const target = e.target as HTMLElement | null;
      if (target && (target.closest("button") || target.closest("input"))) return;
      onConfirm(dontAskAgain);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentVideo, nextVideo, onConfirm, dontAskAgain]);

  const open = Boolean(currentVideo && nextVideo);

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      fullWidth
      maxWidth="sm"
      slotProps={{
        backdrop: {
          sx: (t) => ({
            bgcolor: "rgba(0, 0, 0, 0.58)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            ...t.applyStyles("light", {
              bgcolor: "rgba(15, 15, 15, 0.32)",
            }),
          }),
        },
        paper: {
          sx: (t) => ({
            position: "relative",
            overflow: "hidden",
            borderRadius: "20px",
            maxWidth: 580,
            border: "1px solid rgba(255, 255, 255, 0.10)",
            bgcolor: "rgba(22, 22, 22, 0.96)",
            boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.04) inset",
            ...t.applyStyles("light", {
              border: "1px solid rgba(0, 0, 0, 0.08)",
              bgcolor: "rgba(255, 255, 255, 0.97)",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.18)",
            }),
          }),
        },
      }}
    >
      {currentVideo && nextVideo && (
        <>
          {/* Subtle ambient glow pulled from the selected thumbnail */}
          {nextVideo.thumbnailUrl && (
            <Box
              aria-hidden="true"
              sx={(t) => ({
                position: "absolute",
                top: -40,
                right: -40,
                width: 280,
                height: 200,
                backgroundImage: `url(${nextVideo.thumbnailUrl})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(64px) saturate(1.4)",
                opacity: 0.16,
                pointerEvents: "none",
                ...t.applyStyles("light", {
                  opacity: 0.1,
                }),
              })}
            />
          )}

          {/* Header */}
          <Stack
            direction="row"
            spacing={2}
            sx={{
              position: "relative",
              alignItems: "flex-start",
              justifyContent: "space-between",
              px: 3,
              pt: 2.75,
              pb: 2,
            }}
          >
            <Box>
              <Typography
                variant="h6"
                component="h2"
                sx={{ fontWeight: 700, fontSize: "1.125rem", lineHeight: 1.3, letterSpacing: "-0.015em" }}
              >
                Switch to a new video?
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35 }}>
                Playing this video will replace what you&apos;re currently watching.
              </Typography>
            </Box>
            <IconButton
              onClick={onCancel}
              aria-label="Close"
              size="small"
              sx={{
                mt: -0.25,
                mr: -0.75,
                color: "text.secondary",
                "&:hover": { color: "text.primary", bgcolor: "action.hover" },
              }}
            >
              <CloseRoundedIcon fontSize="small" />
            </IconButton>
          </Stack>

          {/* Transition stage */}
          <Box sx={{ position: "relative", px: 2.5, pb: 2.75 }}>
            <Box
              sx={{
                position: "relative",
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                gap: 1.75,
                alignItems: "stretch",
              }}
            >
              <VideoPreviewCard video={currentVideo} label="Now Playing" variant="current" />
              <VideoPreviewCard video={nextVideo} label="Up Next" variant="next" />

              {/* Centered seam transition badge */}
              <Box
                aria-hidden="true"
                sx={(t) => ({
                  position: "absolute",
                  top: { xs: "50%", sm: 76 },
                  left: "50%",
                  transform: "translate(-50%, -50%)",
                  width: 30,
                  height: 30,
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  bgcolor: "#242424",
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  color: "text.primary",
                  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
                  pointerEvents: "none",
                  zIndex: 2,
                  ...t.applyStyles("light", {
                    bgcolor: "#ffffff",
                    border: "1px solid rgba(0, 0, 0, 0.10)",
                    boxShadow: "0 4px 14px rgba(0, 0, 0, 0.12)",
                  }),
                })}
              >
                <ArrowForwardRoundedIcon
                  sx={{
                    fontSize: 16,
                    transform: { xs: "rotate(90deg)", sm: "none" },
                  }}
                />
              </Box>
            </Box>
          </Box>

          {/* Unified footer */}
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={(t) => ({
              position: "relative",
              alignItems: { xs: "stretch", sm: "center" },
              justifyContent: "space-between",
              px: 2.5,
              py: 1.75,
              borderTop: "1px solid rgba(255, 255, 255, 0.07)",
              bgcolor: "rgba(255, 255, 255, 0.02)",
              ...t.applyStyles("light", {
                borderTop: "1px solid rgba(0, 0, 0, 0.07)",
                bgcolor: "rgba(0, 0, 0, 0.02)",
              }),
            })}
          >
            <Box
              component="label"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: 0.75,
                cursor: "pointer",
                userSelect: "none",
                minWidth: 0,
              }}
            >
              <Checkbox
                checked={dontAskAgain}
                onChange={(e) => setDontAskAgain(e.target.checked)}
                size="small"
                sx={{ p: 0.5, ml: -0.5 }}
              />
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: "0.8125rem" }}>
                Don&apos;t ask again
                <Box component="span" sx={{ opacity: 0.65 }}>
                  {" · Change in Settings"}
                </Box>
              </Typography>
            </Box>

            <Stack
              direction="row"
              spacing={1}
              sx={{ justifyContent: { xs: "flex-end", sm: "flex-start" }, flexShrink: 0 }}
            >
              <Button
                variant="outlined"
                color="inherit"
                onClick={onCancel}
                sx={{
                  px: 2,
                  borderRadius: "999px",
                  fontSize: "0.8125rem",
                  whiteSpace: "nowrap",
                }}
              >
                Keep Watching
              </Button>
              <Button
                variant="contained"
                color="primary"
                startIcon={<PlayArrowRoundedIcon sx={{ fontSize: 18 }} />}
                onClick={() => onConfirm(dontAskAgain)}
                sx={{
                  px: 2.25,
                  borderRadius: "999px",
                  fontSize: "0.8125rem",
                  whiteSpace: "nowrap",
                  boxShadow: "0 4px 16px rgba(255, 0, 51, 0.28)",
                  "&:hover": {
                    boxShadow: "0 6px 20px rgba(255, 0, 51, 0.4)",
                  },
                }}
              >
                Play New Video
              </Button>
            </Stack>
          </Stack>
        </>
      )}
    </Dialog>
  );
}
