import AccessTimeOutlinedIcon from "@mui/icons-material/AccessTimeOutlined";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import BookmarkIcon from "@mui/icons-material/Bookmark";
import BookmarkBorderOutlinedIcon from "@mui/icons-material/BookmarkBorderOutlined";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import FavoriteBorderOutlinedIcon from "@mui/icons-material/FavoriteBorderOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PlaylistPlayOutlinedIcon from "@mui/icons-material/PlaylistPlayOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { FONT_MONO } from "../../theme";
import type {
  CachedVideoEntry,
  FeedResponse,
  LocalPlaylist,
  SmartCacheStatus,
  VideoSummary,
} from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { ScrollableBar } from "../ui/ScrollableBar";

export type LibraryTab = "WTW" | "CACHE" | "WL" | "LL" | "CUSTOM";

interface LibraryViewProps {
  activePlaylist: LibraryTab;
  onChangePlaylist: (id: LibraryTab) => void;
  localPlaylists?: LocalPlaylist[];
  selectedCustomPlaylistId?: string | null;
  customPlaylistVideos?: VideoSummary[];
  onSelectCustomPlaylist?: (id: string) => void;
  onDeleteCustomPlaylist?: (id: string) => void;
  onRemoveFromLocalPlaylist?: (playlistId: string, videoId: string) => void;
  feed: FeedResponse | null;
  wantToWatchVideos: VideoSummary[];
  wantToWatchIds: Set<string>;
  smartCacheStatus: SmartCacheStatus | null;
  runningSmartDownload: boolean;
  smartDownloadMessage: string | null;
  onRunSmartDownload: () => void;
  onDeleteCachedVideo: (videoId: string) => void;
  onClearCachedVideos: () => void;
  cachedVideoIds: Set<string>;
  downloadingVideoIds: Set<string>;
  onCacheVideo: (video: VideoSummary) => void;
  loading: boolean;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onPlayPlaylist?: (
    playlist: {
      id: string;
      title: string;
      source: "library";
      items: VideoSummary[];
      reasons?: Record<string, string>;
    },
    startIndex: number,
  ) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  hoverPreviewEnabled: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cachedEntryToVideoSummary(entry: CachedVideoEntry): VideoSummary {
  return {
    id: entry.videoId,
    channelId: entry.channelId,
    channelTitle: entry.channelTitle,
    channelAvatarUrl: null,
    title: entry.title,
    thumbnailUrl: entry.thumbnailUrl,
    durationSeconds: entry.durationSeconds,
    durationText: entry.durationText,
    viewCountText: entry.viewCountText,
    publishedText: entry.publishedText,
    isLive: false,
    isShort: false,
    percentWatched: 0,
    updatedAt: entry.completedAt ?? entry.createdAt,
  };
}

function statusChipColor(status: CachedVideoEntry["status"]): "success" | "info" | "error" | "default" {
  if (status === "ready") return "success";
  if (status === "downloading") return "info";
  if (status === "failed") return "error";
  return "default";
}

export function LibraryView({
  activePlaylist,
  onChangePlaylist,
  localPlaylists = [],
  selectedCustomPlaylistId = null,
  customPlaylistVideos = [],
  onSelectCustomPlaylist,
  onDeleteCustomPlaylist,
  onRemoveFromLocalPlaylist,
  feed,
  wantToWatchVideos,
  wantToWatchIds,
  smartCacheStatus,
  runningSmartDownload,
  smartDownloadMessage,
  onRunSmartDownload,
  onDeleteCachedVideo,
  onClearCachedVideos,
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  loading,
  onRefresh,
  onSelectVideo,
  onPlayPlaylist,
  onOpenChannel,
  onToggleWantToWatch,
  onReportAi,
  onMuteTopic,
  hoverPreviewEnabled,
}: LibraryViewProps) {
  const customPlaylists = localPlaylists.filter((p) => !p.isSystem && p.id !== "WL");
  const activeCustomPlaylist =
    activePlaylist === "CUSTOM"
      ? customPlaylists.find((p) => p.id === selectedCustomPlaylistId) ?? null
      : null;

  const videos =
    activePlaylist === "WTW"
      ? wantToWatchVideos
      : activePlaylist === "CUSTOM"
        ? customPlaylistVideos
        : (feed?.videos ?? []);
  const cacheItems = smartCacheStatus?.items ?? [];
  const usedBytes = smartCacheStatus?.totalBytes ?? 0;
  const maxBytes = smartCacheStatus?.maxBytes ?? 2048 * 1024 * 1024;
  const usagePct = maxBytes > 0 ? Math.min(100, Math.round((usedBytes / maxBytes) * 100)) : 0;

  const playlistLabel =
    activePlaylist === "WTW"
      ? "Want to Watch"
      : activePlaylist === "CACHE"
        ? "Smart Downloads"
        : activePlaylist === "WL"
          ? "Watch Later"
          : activePlaylist === "CUSTOM"
            ? (activeCustomPlaylist?.title ?? "Playlist")
            : "Liked Videos";

  const playLibraryAt = (index: number) => {
    const items =
      activePlaylist === "CACHE" ? cacheItems.map(cachedEntryToVideoSummary) : videos;
    if (items.length === 0) return;
    if (onPlayPlaylist) {
      const reasons: Record<string, string> = {};
      if (activePlaylist === "CACHE") {
        for (const item of cacheItems) {
          if (item.aiSelected && item.aiReason) reasons[item.videoId] = item.aiReason;
        }
      }
      onPlayPlaylist(
        {
          id: `library:${activePlaylist}`,
          title: playlistLabel,
          source: "library",
          items,
          reasons: Object.keys(reasons).length > 0 ? reasons : undefined,
        },
        index,
      );
    } else {
      onSelectVideo(items[index]);
    }
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 1680, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
          Library
        </Typography>

        <Stack direction="row" spacing={1}>
          {(activePlaylist === "CACHE" ? cacheItems.length > 0 : videos.length > 0) && (
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<PlayArrowIcon fontSize="small" />}
              onClick={() => playLibraryAt(0)}
            >
              Play All
            </Button>
          )}
          <Button
            size="small"
            variant="contained"
            color="primary"
            onClick={onRefresh}
            disabled={loading}
            startIcon={
              loading ? <CircularProgress size={14} color="inherit" /> : <RefreshIcon fontSize="small" />
            }
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      <ScrollableBar ariaLabel="Library playlists">
        <Chip
          icon={
            activePlaylist === "WTW" ? (
              <BookmarkIcon sx={{ fontSize: 16 }} />
            ) : (
              <BookmarkBorderOutlinedIcon sx={{ fontSize: 16 }} />
            )
          }
          label={`Want to Watch (${wantToWatchVideos.length})`}
          size="small"
          color={activePlaylist === "WTW" ? "primary" : "default"}
          variant={activePlaylist === "WTW" ? "filled" : "outlined"}
          onClick={() => onChangePlaylist("WTW")}
          sx={{ flexShrink: 0 }}
        />
        <Chip
          icon={<StorageOutlinedIcon sx={{ fontSize: 16 }} />}
          label={`Smart Downloads (${smartCacheStatus?.readyCount ?? 0})`}
          size="small"
          color={activePlaylist === "CACHE" ? "primary" : "default"}
          variant={activePlaylist === "CACHE" ? "filled" : "outlined"}
          onClick={() => onChangePlaylist("CACHE")}
          sx={{ flexShrink: 0 }}
        />
        <Chip
          icon={<AccessTimeOutlinedIcon sx={{ fontSize: 16 }} />}
          label="Watch Later"
          size="small"
          color={activePlaylist === "WL" ? "primary" : "default"}
          variant={activePlaylist === "WL" ? "filled" : "outlined"}
          onClick={() => onChangePlaylist("WL")}
          sx={{ flexShrink: 0 }}
        />
        <Chip
          icon={<FavoriteBorderOutlinedIcon sx={{ fontSize: 16 }} />}
          label="Liked Videos"
          size="small"
          color={activePlaylist === "LL" ? "primary" : "default"}
          variant={activePlaylist === "LL" ? "filled" : "outlined"}
          onClick={() => onChangePlaylist("LL")}
          sx={{ flexShrink: 0 }}
        />
        {customPlaylists.map((pl) => (
          <Chip
            key={pl.id}
            icon={<PlaylistPlayOutlinedIcon sx={{ fontSize: 16 }} />}
            label={`${pl.title} (${pl.videoCount})`}
            size="small"
            color={activePlaylist === "CUSTOM" && selectedCustomPlaylistId === pl.id ? "primary" : "default"}
            variant={activePlaylist === "CUSTOM" && selectedCustomPlaylistId === pl.id ? "filled" : "outlined"}
            onClick={() => onSelectCustomPlaylist?.(pl.id)}
            onDelete={
              onDeleteCustomPlaylist
                ? () => onDeleteCustomPlaylist(pl.id)
                : undefined
            }
            sx={{ flexShrink: 0, maxWidth: 240 }}
          />
        ))}
      </ScrollableBar>

      {activePlaylist === "CACHE" ? (
        <Stack spacing={2}>
          <Paper variant="outlined" sx={{ p: 2, bgcolor: "background.card", display: "flex", flexDirection: "column", gap: 1.25 }}>
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={1.5}
              sx={{ alignItems: { xs: "flex-start", md: "center" }, justifyContent: "space-between" }}
            >
              <Box>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mb: 0.25 }}>
                  <StorageOutlinedIcon fontSize="small" color="primary" />
                  <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                    Smart Downloads
                  </Typography>
                </Stack>
                <Typography variant="caption" color="text.secondary">
                  {smartCacheStatus?.readyCount ?? 0} ready ·{" "}
                  {smartCacheStatus?.downloadingCount ?? 0} downloading ·{" "}
                  {formatBytes(usedBytes)} / {formatBytes(maxBytes)} used
                  {smartCacheStatus?.ffmpegAvailable
                    ? " · ffmpeg ready (720p/1080p)"
                    : " · progressive MP4 mode (install ffmpeg for 720p/1080p)"}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  disabled={runningSmartDownload}
                  startIcon={
                    runningSmartDownload ? (
                      <CircularProgress size={14} color="inherit" />
                    ) : (
                      <AutoAwesomeOutlinedIcon fontSize="small" />
                    )
                  }
                  onClick={onRunSmartDownload}
                >
                  {runningSmartDownload ? "Selecting…" : "Run AI Smart Download"}
                </Button>
                {cacheItems.length > 0 && (
                  <Button
                    size="small"
                    color="error"
                    startIcon={<DeleteOutlinedIcon fontSize="small" />}
                    onClick={onClearCachedVideos}
                  >
                    Clear All
                  </Button>
                )}
              </Stack>
            </Stack>

            <LinearProgress variant="determinate" value={usagePct} sx={{ height: 6, borderRadius: 99 }} />

            {smartDownloadMessage && <Alert severity="info" sx={{ py: 0.25 }}>{smartDownloadMessage}</Alert>}
          </Paper>

          {cacheItems.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.75 }}>
                No cached videos yet
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Configure your AI 9router endpoint in <strong>Settings → Smart Video Cache</strong>{" "}
                and click <strong>Run AI Smart Download</strong>, or use{" "}
                <strong>Download to Local Cache</strong> on any video card.
              </Typography>
            </Paper>
          ) : (
            <Stack spacing={1.25}>
              {cacheItems.map((item, idx) => {
                const isReady = item.status === "ready";
                const isDownloading = item.status === "downloading" || item.status === "queued";
                return (
                  <Paper
                    key={item.videoId}
                    variant="outlined"
                    sx={{
                      p: 1.25,
                      bgcolor: "background.card",
                      display: "flex",
                      flexDirection: { xs: "column", sm: "row" },
                      gap: 1.5,
                      alignItems: { xs: "stretch", sm: "center" },
                    }}
                  >
                    <Box
                      role="button"
                      tabIndex={0}
                      onClick={() => playLibraryAt(idx)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") playLibraryAt(idx);
                      }}
                      sx={{
                        position: "relative",
                        width: { xs: "100%", sm: 176 },
                        aspectRatio: "16 / 9",
                        borderRadius: 2,
                        overflow: "hidden",
                        bgcolor: "action.hover",
                        flexShrink: 0,
                        cursor: "pointer",
                      }}
                    >
                      {item.thumbnailUrl && (
                        <Box
                          component="img"
                          src={item.thumbnailUrl}
                          alt={item.title}
                          loading="lazy"
                          sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                        />
                      )}
                      {item.durationText && (
                        <Box
                          component="span"
                          sx={{
                            position: "absolute",
                            bottom: 5,
                            right: 5,
                            px: 0.65,
                            py: 0.15,
                            borderRadius: 1,
                            bgcolor: "rgba(0,0,0,0.82)",
                            color: "#fff",
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        >
                          {item.durationText}
                        </Box>
                      )}
                    </Box>

                    <Stack spacing={0.5} sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start", justifyContent: "space-between" }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                          {item.title}
                        </Typography>
                        <Chip
                          size="small"
                          color={statusChipColor(item.status)}
                          variant="outlined"
                          label={
                            isReady
                              ? "Ready"
                              : item.status === "downloading"
                                ? `Downloading ${item.progressPercent}%`
                                : item.status === "failed"
                                  ? "Failed"
                                  : "Queued"
                          }
                          sx={{ height: 20, fontSize: 11, flexShrink: 0 }}
                        />
                      </Stack>

                      <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", color: "text.secondary" }}>
                        {item.channelTitle && <Typography variant="caption">{item.channelTitle}</Typography>}
                        {item.publishedText && (
                          <Stack direction="row" spacing={0.35} sx={{ alignItems: "center" }}>
                            <AccessTimeOutlinedIcon sx={{ fontSize: 12 }} />
                            <Typography variant="caption">{item.publishedText}</Typography>
                          </Stack>
                        )}
                        {item.qualityLabel && (
                          <Chip size="small" label={item.qualityLabel} sx={{ height: 18, fontSize: 10.5 }} />
                        )}
                        {item.fileSizeBytes > 0 && (
                          <Typography variant="caption" sx={{ fontFamily: FONT_MONO }}>
                            {formatBytes(item.fileSizeBytes)}
                          </Typography>
                        )}
                      </Stack>

                      {item.aiSelected && item.aiReason && (
                        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", color: "info.main" }}>
                          <AutoAwesomeOutlinedIcon sx={{ fontSize: 13 }} />
                          <Typography variant="caption">9router: {item.aiReason}</Typography>
                        </Stack>
                      )}

                      {isDownloading && (
                        <LinearProgress
                          variant="determinate"
                          value={Math.max(4, item.progressPercent)}
                          sx={{ height: 5, borderRadius: 99 }}
                        />
                      )}

                      {item.status === "failed" && item.errorMessage && (
                        <Typography variant="caption" color="error.main">
                          {item.errorMessage}
                        </Typography>
                      )}
                    </Stack>

                    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", flexShrink: 0 }}>
                      <Button
                        size="small"
                        variant={isReady ? "contained" : "outlined"}
                        color={isReady ? "primary" : "inherit"}
                        startIcon={<PlayArrowIcon fontSize="small" />}
                        onClick={() => playLibraryAt(idx)}
                      >
                        {isReady ? "Play Offline" : "Watch Online"}
                      </Button>
                      <Tooltip title="Delete cached video">
                        <IconButton
                          size="small"
                          aria-label={`Delete ${item.title}`}
                          onClick={() => onDeleteCachedVideo(item.videoId)}
                        >
                          <DeleteOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </Stack>
      ) : videos.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.75 }}>
            {loading
              ? "Loading playlist..."
              : activePlaylist === "WTW"
                ? "No videos tagged Want to Watch yet"
                : "No videos in this playlist yet"}
          </Typography>
          {activePlaylist === "WTW" && (
            <Typography variant="body2" color="text.secondary">
              Click the bookmark icon on any video card or inside the player to save it here.
            </Typography>
          )}
        </Paper>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "1fr",
              sm: "repeat(auto-fill, minmax(270px, 1fr))",
              lg: "repeat(auto-fill, minmax(290px, 1fr))",
            },
            gap: { xs: 1.5, sm: 2 },
          }}
        >
          {videos.map((video, idx) => (
            <VideoCard
              key={video.id}
              video={video}
              isWantToWatch={wantToWatchIds.has(video.id)}
              onToggleWantToWatch={onToggleWantToWatch}
              isCached={cachedVideoIds.has(video.id)}
              isDownloading={downloadingVideoIds.has(video.id)}
              onCacheVideo={onCacheVideo}
              onDeleteCachedVideo={onDeleteCachedVideo}
              onSelect={() => playLibraryAt(idx)}
              onOpenChannel={onOpenChannel}
              onReportAi={onReportAi}
              onMuteTopic={onMuteTopic}
              onRemove={
                activePlaylist === "WL" && onRemoveFromLocalPlaylist
                  ? (v) => onRemoveFromLocalPlaylist("WL", v.id)
                  : activePlaylist === "CUSTOM" && selectedCustomPlaylistId && onRemoveFromLocalPlaylist
                    ? (v) => onRemoveFromLocalPlaylist(selectedCustomPlaylistId, v.id)
                    : undefined
              }
              hoverPreviewEnabled={hoverPreviewEnabled}
            />
          ))}
        </Box>
      )}
    </Stack>
  );
}
