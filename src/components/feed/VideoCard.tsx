import { memo, useEffect, useRef, useState } from "react";
import AccessTimeOutlinedIcon from "@mui/icons-material/AccessTimeOutlined";
import BlockIcon from "@mui/icons-material/Block";
import BookmarkIcon from "@mui/icons-material/Bookmark";
import BookmarkBorderOutlinedIcon from "@mui/icons-material/BookmarkBorderOutlined";
import CheckIcon from "@mui/icons-material/Check";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import ReportProblemOutlinedIcon from "@mui/icons-material/ReportProblemOutlined";
import SensorsIcon from "@mui/icons-material/Sensors";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import ThumbDownOffAltOutlinedIcon from "@mui/icons-material/ThumbDownOffAltOutlined";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import WatchLaterOutlinedIcon from "@mui/icons-material/WatchLaterOutlined";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  canHoverPreview,
  setActiveHoverPreview,
  subscribeHoverPreview,
} from "../../lib/hoverPreview";
import { getPreviewStreamUrl, prefetchVideo } from "../../lib/ipc";
import type { VideoSummary } from "../../types/app";

interface VideoCardProps {
  video: VideoSummary;
  onSelect?: (video: VideoSummary) => void;
  onOpenChannel?: (channelId: string) => void;
  onToggleWatched?: (video: VideoSummary, watched: boolean) => void;
  onReportAi?: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic?: (video: VideoSummary) => void;
  onNotInterested?: (video: VideoSummary) => void;
  onBlockChannel?: (channelId: string, channelTitle: string) => void;
  onAddWatchLater?: (video: VideoSummary) => void;
  showRecommendationReason?: boolean;
  isWantToWatch?: boolean;
  onToggleWantToWatch?: (video: VideoSummary, want: boolean) => void;
  isCached?: boolean;
  isDownloading?: boolean;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
  onRemove?: (video: VideoSummary) => void;
  hoverPreviewEnabled?: boolean;
  layout?: "grid" | "list";
}

export const VideoCard = memo(function VideoCard({
  video,
  onSelect,
  onOpenChannel,
  onToggleWatched,
  onReportAi,
  onMuteTopic,
  onNotInterested,
  onBlockChannel,
  onAddWatchLater,
  showRecommendationReason = false,
  isWantToWatch = false,
  onToggleWantToWatch,
  isCached = false,
  isDownloading = false,
  onCacheVideo,
  onDeleteCachedVideo,
  onRemove,
  hoverPreviewEnabled = true,
  layout = "grid",
}: VideoCardProps) {
  const prefetchTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const hoverTokenRef = useRef(0);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [menuAnchorEl, setMenuAnchorEl] = useState<HTMLElement | null>(null);
  const menuOpen = Boolean(menuAnchorEl);

  const isWatched = video.percentWatched >= 85;
  const hasActions = Boolean(
    onToggleWantToWatch ||
      onAddWatchLater ||
      onCacheVideo ||
      onDeleteCachedVideo ||
      onNotInterested ||
      onBlockChannel ||
      onMuteTopic ||
      onToggleWatched ||
      onReportAi ||
      onRemove,
  );

  // Global single-slot coordinator: only one preview ever plays at once.
  useEffect(() => {
    return subscribeHoverPreview((activeId) => {
      if (activeId !== video.id) {
        hoverTokenRef.current += 1;
        setPreviewSrc(null);
        setPreviewReady(false);
      }
    });
  }, [video.id]);

  // Clean up timers on unmount.
  useEffect(() => {
    return () => {
      hoverTokenRef.current += 1;
      if (prefetchTimerRef.current !== null) window.clearTimeout(prefetchTimerRef.current);
      if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
    };
  }, []);

  const stopPreview = () => {
    hoverTokenRef.current += 1;
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.pause();
    }
    if (previewSrc !== null) {
      setPreviewSrc(null);
      setPreviewReady(false);
      setActiveHoverPreview(null);
    }
  };

  const handleMouseEnter = () => {
    if (menuOpen) return;
    const token = ++hoverTokenRef.current;

    prefetchTimerRef.current = window.setTimeout(() => {
      void prefetchVideo(video.id);
    }, 160);

    if (hoverPreviewEnabled && canHoverPreview()) {
      previewTimerRef.current = window.setTimeout(() => {
        void getPreviewStreamUrl(video.id).then((url) => {
          if (!url || hoverTokenRef.current !== token) return;
          setActiveHoverPreview(video.id);
          setPreviewReady(false);
          setPreviewSrc(url);
        });
      }, 420);
    }
  };

  const isList = layout === "list";

  return (
    <Card
      component="article"
      role="button"
      tabIndex={0}
      onClick={() => {
        if (menuOpen) {
          setMenuAnchorEl(null);
          return;
        }
        stopPreview();
        onSelect?.(video);
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={stopPreview}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          stopPreview();
          onSelect?.(video);
        }
      }}
      sx={{
        display: "flex",
        flexDirection: isList ? "row" : "column",
        gap: isList ? 1.5 : 0,
        p: isList ? 1 : 0,
        bgcolor: "transparent",
        border: "none",
        borderRadius: 3,
        cursor: "pointer",
        transition: "background-color 140ms ease",
        "&:hover": {
          bgcolor: "action.hover",
        },
        "&:focus-visible": {
          outline: 2,
          outlineColor: "primary.main",
        },
      }}
    >
      {/* Thumbnail container */}
      <Box
        sx={{
          position: "relative",
          aspectRatio: "16 / 9",
          width: isList ? { xs: 140, sm: 210 } : "100%",
          flexShrink: 0,
          borderRadius: 2.5,
          overflow: "hidden",
          bgcolor: "action.hover",
        }}
      >
        {video.thumbnailUrl ? (
          <Box
            component="img"
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            decoding="async"
            sx={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
            }}
          />
        ) : (
          <Box sx={{ width: "100%", height: "100%", bgcolor: "background.card" }} />
        )}

        {previewSrc && (
          <Box
            component="video"
            ref={videoPreviewRef}
            src={previewSrc}
            muted
            autoPlay
            loop
            playsInline
            controls={false}
            disablePictureInPicture
            preload="auto"
            aria-hidden="true"
            onPlaying={() => setPreviewReady(true)}
            onError={() => {
              setPreviewSrc(null);
              setPreviewReady(false);
            }}
            sx={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              opacity: previewReady ? 1 : 0,
              transition: "opacity 180ms ease",
              pointerEvents: "none",
            }}
          />
        )}

        {/* Top-left badges */}
        {!previewReady && (isWatched || isWantToWatch || isCached || isDownloading) && (
          <Stack
            direction="row"
            spacing={0.5}
            sx={{ position: "absolute", top: 6, left: 6, flexWrap: "wrap" }}
          >
            {isWatched && (
              <Chip
                size="small"
                icon={<CheckIcon sx={{ fontSize: 12, color: "#fff !important" }} />}
                label="Watched"
                sx={{
                  height: 20,
                  fontSize: 10.5,
                  fontWeight: 600,
                  bgcolor: "rgba(0,0,0,0.78)",
                  color: "#fff",
                  "& .MuiChip-label": { px: 0.75 },
                }}
              />
            )}
            {isWantToWatch && !isWatched && (
              <Chip
                size="small"
                icon={<BookmarkIcon sx={{ fontSize: 11, color: "#fff !important" }} />}
                label="Saved"
                sx={{
                  height: 20,
                  fontSize: 10.5,
                  fontWeight: 600,
                  bgcolor: "rgba(59,130,246,0.9)",
                  color: "#fff",
                  "& .MuiChip-label": { px: 0.75 },
                }}
              />
            )}
            {(isCached || isDownloading) && (
              <Chip
                size="small"
                icon={<StorageOutlinedIcon sx={{ fontSize: 11, color: "#fff !important" }} />}
                label={isDownloading ? "Caching…" : "Cached"}
                sx={{
                  height: 20,
                  fontSize: 10.5,
                  fontWeight: 600,
                  bgcolor: isDownloading ? "rgba(245,158,11,0.9)" : "rgba(22,163,74,0.9)",
                  color: "#fff",
                  "& .MuiChip-label": { px: 0.75 },
                }}
              />
            )}
          </Stack>
        )}

        {/* Top-right AI badge */}
        {video.isAiGenerated && !previewReady && (
          <Chip
            size="small"
            label={`AI${video.aiScore && video.aiScore < 100 ? ` ${video.aiScore}%` : ""}`}
            title={`AI Generated${video.aiScore ? ` (${video.aiScore}%)` : ""}${video.aiReasons ? ` — ${video.aiReasons}` : ""}`}
            sx={{
              position: "absolute",
              top: 6,
              right: 6,
              height: 20,
              fontSize: 10.5,
              fontWeight: 700,
              bgcolor: "rgba(245,158,11,0.92)",
              color: "#111",
              "& .MuiChip-label": { px: 0.75 },
            }}
          />
        )}

        {/* Bottom-right duration / LIVE badge */}
        {!previewReady &&
          (video.isLive ? (
            <Chip
              size="small"
              icon={<SensorsIcon sx={{ fontSize: 12, color: "#fff !important" }} />}
              label="LIVE"
              sx={{
                position: "absolute",
                bottom: video.percentWatched > 0 ? 8 : 6,
                right: 6,
                height: 20,
                fontSize: 10.5,
                fontWeight: 700,
                bgcolor: "#dc2626",
                color: "#fff",
                "& .MuiChip-label": { px: 0.75 },
              }}
            />
          ) : (
            video.durationText && (
              <Box
                component="span"
                sx={{
                  position: "absolute",
                  bottom: video.percentWatched > 0 ? 8 : 6,
                  right: 6,
                  px: 0.75,
                  py: 0.2,
                  borderRadius: 1,
                  bgcolor: "rgba(0,0,0,0.82)",
                  color: "#fff",
                  fontSize: 11.5,
                  fontWeight: 600,
                  lineHeight: 1.35,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {video.durationText}
              </Box>
            )
          ))}

        {video.percentWatched > 0 && (
          <LinearProgress
            variant="determinate"
            value={Math.min(100, video.percentWatched)}
            title={`${video.percentWatched}% watched`}
            sx={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: 3.5,
              bgcolor: "rgba(255,255,255,0.28)",
              "& .MuiLinearProgress-bar": { bgcolor: "primary.main" },
            }}
          />
        )}
      </Box>

      {/* Metadata row */}
      <Stack
        direction="row"
        spacing={1.25}
        sx={{
          flex: 1,
          minWidth: 0,
          alignItems: "flex-start",
          pt: isList ? 0.25 : 1.25,
          px: isList ? 0 : 0.5,
          pb: isList ? 0.25 : 1,
        }}
      >
        {!isList && (
          <Avatar
            src={video.channelAvatarUrl ?? undefined}
            alt={video.channelTitle ?? "Channel"}
            onClick={(e) => {
              if (video.channelId && onOpenChannel) {
                e.stopPropagation();
                onOpenChannel(video.channelId);
              }
            }}
            sx={{
              width: 34,
              height: 34,
              fontSize: 13,
              fontWeight: 600,
              flexShrink: 0,
              cursor: video.channelId && onOpenChannel ? "pointer" : "inherit",
            }}
          >
            {(video.channelTitle ?? "Y").slice(0, 1).toUpperCase()}
          </Avatar>
        )}

        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography
            component="h3"
            variant="body2"
            title={video.title}
            sx={{
              fontWeight: 600,
              lineHeight: 1.35,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              mb: 0.35,
            }}
          >
            {video.title}
          </Typography>

          {video.channelTitle && (
            <Typography
              component="button"
              type="button"
              variant="caption"
              color="text.secondary"
              onClick={(e) => {
                if (video.channelId && onOpenChannel) {
                  e.stopPropagation();
                  onOpenChannel(video.channelId);
                }
              }}
              sx={{
                display: "inline-block",
                maxWidth: "100%",
                p: 0,
                border: 0,
                bgcolor: "transparent",
                font: "inherit",
                textAlign: "left",
                cursor: "pointer",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                "&:hover": { color: "text.primary" },
              }}
            >
              {video.channelTitle}
            </Typography>
          )}

          {(video.viewCountText || video.publishedText) && (
            <Stack
              direction="row"
              spacing={0.6}
              sx={{ alignItems: "center", flexWrap: "wrap", color: "text.secondary", mt: 0.15 }}
            >
              {video.viewCountText && (
                <Typography variant="caption" color="text.secondary">
                  {video.viewCountText}
                </Typography>
              )}
              {video.viewCountText && video.publishedText && (
                <Typography variant="caption" color="text.secondary" aria-hidden="true">
                  •
                </Typography>
              )}
              {video.publishedText && (
                <Stack
                  direction="row"
                  spacing={0.35}
                  title={`Uploaded ${video.publishedText}`}
                  sx={{ alignItems: "center" }}
                >
                  <AccessTimeOutlinedIcon sx={{ fontSize: 12 }} />
                  <Typography variant="caption" color="text.secondary">
                    {video.publishedText}
                  </Typography>
                </Stack>
              )}
            </Stack>
          )}

          {showRecommendationReason && video.recommendationReason && (
            <Typography
              variant="caption"
              color="info.main"
              title={video.topicCluster ? `${video.recommendationReason} (${video.topicCluster})` : video.recommendationReason}
              noWrap
              sx={{ display: "block", fontSize: 10.5, mt: 0.25 }}
            >
              {video.recommendationReason}
            </Typography>
          )}
        </Box>

        {hasActions && (
          <Box onClick={(e) => e.stopPropagation()} sx={{ flexShrink: 0, mr: -0.5 }}>
            <IconButton
              size="small"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title="More actions"
              onClick={(e) => {
                stopPreview();
                setMenuAnchorEl(e.currentTarget);
              }}
              sx={{ color: "text.secondary", "&:hover": { color: "text.primary" } }}
            >
              <MoreVertIcon sx={{ fontSize: 18 }} />
            </IconButton>

            <Menu
              anchorEl={menuAnchorEl}
              open={menuOpen}
              onClose={() => setMenuAnchorEl(null)}
              slotProps={{ paper: { sx: { minWidth: 220 } } }}
            >
              {onToggleWantToWatch && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onToggleWantToWatch(video, !isWantToWatch);
                  }}
                >
                  <ListItemIcon sx={{ color: isWantToWatch ? "info.main" : undefined }}>
                    {isWantToWatch ? (
                      <BookmarkIcon fontSize="small" />
                    ) : (
                      <BookmarkBorderOutlinedIcon fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText>
                    {isWantToWatch ? "Remove from Want to Watch" : "Save to Want to Watch"}
                  </ListItemText>
                </MenuItem>
              )}

              {onAddWatchLater && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onAddWatchLater(video);
                  }}
                >
                  <ListItemIcon>
                    <WatchLaterOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Save to Watch Later</ListItemText>
                </MenuItem>
              )}

              {isCached && onDeleteCachedVideo ? (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onDeleteCachedVideo(video.id);
                  }}
                  sx={{ color: "success.main" }}
                >
                  <ListItemIcon sx={{ color: "success.main" }}>
                    <StorageOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Remove from Local Cache</ListItemText>
                </MenuItem>
              ) : (
                onCacheVideo &&
                !video.isLive && (
                  <MenuItem
                    disabled={isDownloading}
                    onClick={() => {
                      setMenuAnchorEl(null);
                      onCacheVideo(video);
                    }}
                  >
                    <ListItemIcon>
                      <DownloadOutlinedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>
                      {isDownloading ? "Downloading to cache…" : "Download to Local Cache"}
                    </ListItemText>
                  </MenuItem>
                )
              )}

              {onToggleWatched && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onToggleWatched(video, !isWatched);
                  }}
                >
                  <ListItemIcon>
                    {isWatched ? (
                      <VisibilityOffOutlinedIcon fontSize="small" />
                    ) : (
                      <VisibilityOutlinedIcon fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText>{isWatched ? "Mark as unwatched" : "Mark as watched"}</ListItemText>
                </MenuItem>
              )}

              {onNotInterested && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onNotInterested(video);
                  }}
                >
                  <ListItemIcon>
                    <ThumbDownOffAltOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Not interested</ListItemText>
                </MenuItem>
              )}

              {onBlockChannel && video.channelId && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onBlockChannel(
                      video.channelId!,
                      video.channelTitle ?? video.channelId!,
                    );
                  }}
                >
                  <ListItemIcon>
                    <PersonOffOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Don&apos;t recommend channel</ListItemText>
                </MenuItem>
              )}

              {onMuteTopic && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onMuteTopic(video);
                  }}
                >
                  <ListItemIcon>
                    <BlockIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Don&apos;t recommend this topic</ListItemText>
                </MenuItem>
              )}

              {onReportAi && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onReportAi(video, video.isAiGenerated ? -1 : 1);
                  }}
                  sx={{ color: video.isAiGenerated ? "success.main" : "warning.main" }}
                >
                  <ListItemIcon
                    sx={{ color: video.isAiGenerated ? "success.main" : "warning.main" }}
                  >
                    {video.isAiGenerated ? (
                      <VerifiedUserOutlinedIcon fontSize="small" />
                    ) : (
                      <ReportProblemOutlinedIcon fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText>
                    {video.isAiGenerated ? "Mark as Not AI" : "Report as AI-generated"}
                  </ListItemText>
                </MenuItem>
              )}

              {onRemove && (
                <MenuItem
                  onClick={() => {
                    setMenuAnchorEl(null);
                    onRemove(video);
                  }}
                  sx={{ color: "error.main" }}
                >
                  <ListItemIcon sx={{ color: "error.main" }}>
                    <DeleteOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Remove from history</ListItemText>
                </MenuItem>
              )}
            </Menu>
          </Box>
        )}
      </Stack>
    </Card>
  );
});
