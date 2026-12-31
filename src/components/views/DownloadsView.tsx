import { useMemo, useState } from "react";
import AccessTimeOutlinedIcon from "@mui/icons-material/AccessTimeOutlined";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RefreshIcon from "@mui/icons-material/Refresh";
import ReplayIcon from "@mui/icons-material/Replay";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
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
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { FONT_MONO } from "../../theme";
import type { CachedVideoEntry, SmartCacheStatus, VideoSummary } from "../../types/app";
import { ScrollableBar } from "../ui/ScrollableBar";

type DownloadFilter = "all" | "ready" | "ai" | "downloading" | "failed";

interface DownloadsViewProps {
  smartCacheStatus: SmartCacheStatus | null;
  runningSmartDownload: boolean;
  smartDownloadMessage: string | null;
  onRefresh: () => void;
  onRunSmartDownload: () => void;
  onRetryVideo: (video: VideoSummary) => void;
  onDeleteCachedVideo: (videoId: string) => void;
  onClearCachedVideos: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onOpenSettings: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function entryToVideoSummary(entry: CachedVideoEntry): VideoSummary {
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

export function DownloadsView({
  smartCacheStatus,
  runningSmartDownload,
  smartDownloadMessage,
  onRefresh,
  onRunSmartDownload,
  onRetryVideo,
  onDeleteCachedVideo,
  onClearCachedVideos,
  onSelectVideo,
  onOpenChannel,
  onOpenSettings,
}: DownloadsViewProps) {
  const [filter, setFilter] = useState<DownloadFilter>("all");
  const [query, setQuery] = useState("");

  const items = smartCacheStatus?.items ?? [];
  const usedBytes = smartCacheStatus?.totalBytes ?? 0;
  const maxBytes = smartCacheStatus?.maxBytes ?? 2048 * 1024 * 1024;
  const usagePct = maxBytes > 0 ? Math.min(100, Math.round((usedBytes / maxBytes) * 100)) : 0;

  const counts = useMemo(() => {
    let ready = 0;
    let ai = 0;
    let downloading = 0;
    let failed = 0;
    for (const item of items) {
      if (item.status === "ready") ready += 1;
      if (item.aiSelected) ai += 1;
      if (item.status === "downloading" || item.status === "queued") downloading += 1;
      if (item.status === "failed") failed += 1;
    }
    return { all: items.length, ready, ai, downloading, failed };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "ready" && item.status !== "ready") return false;
      if (filter === "ai" && !item.aiSelected) return false;
      if (filter === "downloading" && item.status !== "downloading" && item.status !== "queued") {
        return false;
      }
      if (filter === "failed" && item.status !== "failed") return false;
      if (q) {
        const hay = `${item.title} ${item.channelTitle ?? ""} ${item.aiReason ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, query]);

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 1200, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <StorageOutlinedIcon color="primary" />
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            Smart Downloads
          </Typography>
          <Chip
            size="small"
            variant="outlined"
            label={`${smartCacheStatus?.readyCount ?? 0} ready · ${formatBytes(usedBytes)} / ${formatBytes(maxBytes)}`}
            sx={{ fontFamily: FONT_MONO, fontSize: 11.5 }}
          />
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <Button
            size="small"
            color="inherit"
            startIcon={<SettingsOutlinedIcon fontSize="small" />}
            onClick={onOpenSettings}
          >
            Configure 9router
          </Button>
          <Button
            size="small"
            color="inherit"
            startIcon={<RefreshIcon fontSize="small" />}
            onClick={onRefresh}
          >
            Refresh
          </Button>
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
          {items.length > 0 && (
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

      <Paper variant="outlined" sx={{ p: 2, bgcolor: "background.card", display: "flex", flexDirection: "column", gap: 1.25 }}>
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {smartCacheStatus?.config.enabled
              ? `AI 9router auto-caching enabled (${smartCacheStatus.config.routerModel} · max ${smartCacheStatus.config.maxCachedVideos} videos · ${smartCacheStatus.config.maxQuality})`
              : "AI 9router auto-caching is off — manual downloads still work anytime."}
            {smartCacheStatus?.ffmpegAvailable
              ? " · ffmpeg ready (720p/1080p muxing)"
              : " · progressive MP4 mode (install ffmpeg for 720p/1080p)"}
            {smartCacheStatus?.ytDlpAvailable ? " · yt-dlp fallback ready" : ""}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontFamily: FONT_MONO }}>
            {usagePct}% used
          </Typography>
        </Stack>

        <LinearProgress
          variant="determinate"
          value={usagePct}
          sx={{ height: 6, borderRadius: 99 }}
        />

        {smartDownloadMessage && <Alert severity="info" sx={{ py: 0.25 }}>{smartDownloadMessage}</Alert>}
      </Paper>

      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        sx={{ alignItems: { xs: "stretch", sm: "center" }, justifyContent: "space-between" }}
      >
        <ScrollableBar ariaLabel="Download filters">
          {(
            [
              ["all", `All (${counts.all})`],
              ["ready", `Ready (${counts.ready})`],
              ["ai", `AI 9router (${counts.ai})`],
              ["downloading", `Downloading (${counts.downloading})`],
              ["failed", `Failed (${counts.failed})`],
            ] as Array<[DownloadFilter, string]>
          ).map(([id, label]) => (
            <Chip
              key={id}
              label={label}
              size="small"
              color={filter === id ? "primary" : "default"}
              variant={filter === id ? "filled" : "outlined"}
              onClick={() => setFilter(id)}
              sx={{ flexShrink: 0 }}
            />
          ))}
        </ScrollableBar>

        <TextField
          size="small"
          placeholder="Filter downloads..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          sx={{ width: { xs: "100%", sm: 220 }, "& .MuiInputBase-root": { height: 34, fontSize: 13 } }}
        />
      </Stack>

      {filteredItems.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.75 }}>
            {items.length === 0
              ? "No cached videos yet"
              : "No downloads match the current filter"}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {items.length === 0 ? (
              <>
                Click <strong>Configure 9router</strong> to connect your AI endpoint and run{" "}
                <strong>Run AI Smart Download</strong>, or click{" "}
                <strong>Download to Local Cache</strong> in any video card&apos;s menu.
              </>
            ) : (
              "Try switching tabs or clearing your filter text."
            )}
          </Typography>
        </Paper>
      ) : (
        <Stack spacing={1.25}>
          {filteredItems.map((item) => {
            const isReady = item.status === "ready";
            const isDownloading = item.status === "downloading" || item.status === "queued";
            const isFailed = item.status === "failed";
            const videoObj = entryToVideoSummary(item);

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
                  onClick={() => onSelectVideo(videoObj)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") onSelectVideo(videoObj);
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

                <Stack spacing={0.6} sx={{ flex: 1, minWidth: 0 }}>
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
                            : isFailed
                              ? "Failed"
                              : "Queued"
                      }
                      sx={{ height: 20, fontSize: 11, flexShrink: 0 }}
                    />
                  </Stack>

                  <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", color: "text.secondary" }}>
                    {item.channelTitle &&
                      (item.channelId ? (
                        <Typography
                          component="button"
                          type="button"
                          variant="caption"
                          color="text.secondary"
                          onClick={() => onOpenChannel(item.channelId!)}
                          sx={{
                            border: 0,
                            bgcolor: "transparent",
                            p: 0,
                            font: "inherit",
                            cursor: "pointer",
                            "&:hover": { color: "text.primary" },
                          }}
                        >
                          {item.channelTitle}
                        </Typography>
                      ) : (
                        <Typography variant="caption" color="text.secondary">
                          {item.channelTitle}
                        </Typography>
                      ))}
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
                      sx={{ height: 5, borderRadius: 99, mt: 0.5 }}
                    />
                  )}

                  {isFailed && item.errorMessage && (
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
                    onClick={() => onSelectVideo(videoObj)}
                  >
                    {isReady ? "Play Offline" : "Watch Online"}
                  </Button>
                  {isFailed && (
                    <Tooltip title="Retry download">
                      <IconButton
                        size="small"
                        aria-label={`Retry ${item.title}`}
                        onClick={() => onRetryVideo(videoObj)}
                      >
                        <ReplayIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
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
  );
}
