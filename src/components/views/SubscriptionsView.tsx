import { useMemo, useState } from "react";
import BlockIcon from "@mui/icons-material/Block";
import GridViewOutlinedIcon from "@mui/icons-material/GridViewOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import ViewListOutlinedIcon from "@mui/icons-material/ViewListOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { filterOutAiVideos } from "../../lib/aiFilter";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type { FeedResponse, VideoSummary, WatchedFilter } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";

interface SubscriptionsViewProps {
  feed: FeedResponse | null;
  loading: boolean;
  loadingMore: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  onToggleHideAi: () => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  mutedTopics: string[];
  onMuteTopic: (video: VideoSummary) => void;
  wantToWatchIds: Set<string>;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  cachedVideoIds?: Set<string>;
  downloadingVideoIds?: Set<string>;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
  hoverPreviewEnabled: boolean;
}

export function SubscriptionsView({
  feed,
  loading,
  loadingMore,
  hideAiVideos,
  strictAiKeywords,
  onToggleHideAi,
  onRefresh,
  onLoadMore,
  onSelectVideo,
  onOpenChannel,
  onToggleWatched,
  onReportAi,
  mutedTopics,
  onMuteTopic,
  wantToWatchIds,
  onToggleWantToWatch,
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  onDeleteCachedVideo,
  hoverPreviewEnabled,
}: SubscriptionsViewProps) {
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [hideShorts, setHideShorts] = useState(true);
  const [liveOnly, setLiveOnly] = useState(false);
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [search, setSearch] = useState("");

  const { visible: filtered, hiddenCount: aiHiddenCount } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = (feed?.videos ?? []).filter((v) => {
      if (hideShorts && v.isShort) return false;
      if (liveOnly && !v.isLive) return false;
      if (watchedFilter === "unwatched" && v.percentWatched > 0) return false;
      if (
        watchedFilter === "continue_watching" &&
        (v.percentWatched === 0 || v.percentWatched >= 85)
      ) {
        return false;
      }
      if (watchedFilter === "watched" && v.percentWatched < 85) return false;
      if (
        q &&
        !v.title.toLowerCase().includes(q) &&
        !(v.channelTitle ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const afterAi = filterOutAiVideos(base, hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, hiddenCount: afterAi.hiddenCount };
  }, [feed?.videos, hideShorts, liveOnly, watchedFilter, search, hideAiVideos, strictAiKeywords, mutedTopics]);

  return (
    <Stack spacing={2} sx={{ maxWidth: 1680, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            Subscriptions
          </Typography>
          <Chip size="small" variant="outlined" label={`${filtered.length} videos`} sx={{ height: 22 }} />
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <TextField
            size="small"
            placeholder="Filter recent uploads..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ width: { xs: 170, sm: 220 }, "& .MuiInputBase-root": { height: 34, fontSize: 13 } }}
          />
          <Tooltip title="Toggle grid/list">
            <IconButton
              size="small"
              onClick={() => setLayout((l) => (l === "grid" ? "list" : "grid"))}
              aria-label="Toggle grid or list layout"
            >
              {layout === "grid" ? (
                <ViewListOutlinedIcon fontSize="small" />
              ) : (
                <GridViewOutlinedIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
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

      <ScrollableBar ariaLabel="Subscriptions filters">
        {(
          [
            ["all", "All"],
            ["unwatched", "Unwatched"],
            ["continue_watching", "Continue Watching"],
            ["watched", "Watched"],
          ] as Array<[WatchedFilter, string]>
        ).map(([id, label]) => (
          <Chip
            key={id}
            label={label}
            size="small"
            color={watchedFilter === id ? "primary" : "default"}
            variant={watchedFilter === id ? "filled" : "outlined"}
            onClick={() => setWatchedFilter(id)}
            sx={{ flexShrink: 0 }}
          />
        ))}

        <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 0.5 }} />

        <Chip
          label="Hide Shorts"
          size="small"
          color={hideShorts ? "primary" : "default"}
          variant={hideShorts ? "filled" : "outlined"}
          onClick={() => setHideShorts((v) => !v)}
          sx={{ flexShrink: 0 }}
        />
        <Chip
          label="Live"
          size="small"
          color={liveOnly ? "primary" : "default"}
          variant={liveOnly ? "filled" : "outlined"}
          onClick={() => setLiveOnly((v) => !v)}
          sx={{ flexShrink: 0 }}
        />
        <Chip
          size="small"
          icon={<BlockIcon sx={{ fontSize: 14 }} />}
          label={hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}
          color={hideAiVideos ? "warning" : "default"}
          variant={hideAiVideos ? "filled" : "outlined"}
          onClick={onToggleHideAi}
          sx={{ flexShrink: 0 }}
        />
      </ScrollableBar>

      {filtered.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            {loading ? "Loading subscriptions..." : "No subscription videos match filters"}
          </Typography>
        </Paper>
      ) : (
        <>
          {layout === "grid" ? (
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
              {filtered.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  layout="grid"
                  onSelect={onSelectVideo}
                  onOpenChannel={onOpenChannel}
                  onToggleWatched={onToggleWatched}
                  onReportAi={onReportAi}
                  onMuteTopic={onMuteTopic}
                  isWantToWatch={wantToWatchIds.has(video.id)}
                  onToggleWantToWatch={onToggleWantToWatch}
                  isCached={cachedVideoIds?.has(video.id)}
                  isDownloading={downloadingVideoIds?.has(video.id)}
                  onCacheVideo={onCacheVideo}
                  onDeleteCachedVideo={onDeleteCachedVideo}
                  hoverPreviewEnabled={hoverPreviewEnabled}
                />
              ))}
            </Box>
          ) : (
            <Stack spacing={1}>
              {filtered.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  layout="list"
                  onSelect={onSelectVideo}
                  onOpenChannel={onOpenChannel}
                  onToggleWatched={onToggleWatched}
                  onReportAi={onReportAi}
                  onMuteTopic={onMuteTopic}
                  isWantToWatch={wantToWatchIds.has(video.id)}
                  onToggleWantToWatch={onToggleWantToWatch}
                  isCached={cachedVideoIds?.has(video.id)}
                  isDownloading={downloadingVideoIds?.has(video.id)}
                  onCacheVideo={onCacheVideo}
                  onDeleteCachedVideo={onDeleteCachedVideo}
                  hoverPreviewEnabled={hoverPreviewEnabled}
                />
              ))}
            </Stack>
          )}

          <InfiniteScrollSentinel
            hasMore={Boolean(feed?.continuation)}
            loading={loadingMore}
            onLoadMore={onLoadMore}
          />
        </>
      )}
    </Stack>
  );
}
