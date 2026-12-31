import { useMemo, useState } from "react";
import BlockIcon from "@mui/icons-material/Block";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { filterOutAiVideos } from "../../lib/aiFilter";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type { FeedResponse, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";

interface SearchViewProps {
  query: string;
  feed: FeedResponse | null;
  loading: boolean;
  loadingMore: boolean;
  error?: string | null;
  onRetry?: () => void;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  statsForNerds: boolean;
  onToggleHideAi: () => void;
  onFilter: (params: string | null) => void;
  onLoadMore: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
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

const SEARCH_FILTERS = [
  { label: "All", params: null },
  { label: "Today", params: "EgIIAg%3D%3D" },
  { label: "This week", params: "EgIIAw%3D%3D" },
  { label: "Under 4 min", params: "EgIYAQ%3D%3D" },
  { label: "Over 20 min", params: "EgIYAg%3D%3D" },
];

export function SearchView({
  query,
  feed,
  loading,
  loadingMore,
  error = null,
  onRetry,
  hideAiVideos,
  strictAiKeywords,
  statsForNerds,
  onToggleHideAi,
  onFilter,
  onLoadMore,
  onSelectVideo,
  onOpenChannel,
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
}: SearchViewProps) {
  const [activeFilterLabel, setActiveFilterLabel] = useState("All");
  const { visible: videos, hiddenCount: aiHiddenCount } = useMemo(() => {
    const afterAi = filterOutAiVideos(feed?.videos ?? [], hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, hiddenCount: afterAi.hiddenCount };
  }, [feed?.videos, hideAiVideos, strictAiKeywords, mutedTopics]);

  return (
    <Stack spacing={2} sx={{ maxWidth: 1680, mx: "auto", width: "100%" }}>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap" }}>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
          Search: &ldquo;{query}&rdquo;
        </Typography>
        {statsForNerds && feed && (
          <Chip size="small" variant="outlined" label={`${feed.latencyMs.toFixed(0)} ms`} sx={{ height: 22 }} />
        )}
      </Stack>

      <ScrollableBar ariaLabel="Search filters">
        {SEARCH_FILTERS.map((f) => (
          <Chip
            key={f.label}
            label={f.label}
            size="small"
            color={activeFilterLabel === f.label ? "primary" : "default"}
            variant={activeFilterLabel === f.label ? "filled" : "outlined"}
            onClick={() => {
              setActiveFilterLabel(f.label);
              onFilter(f.params);
            }}
            sx={{ flexShrink: 0 }}
          />
        ))}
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

      {loading && videos.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="body1" color="text.secondary">
            Searching YouTube...
          </Typography>
        </Paper>
      ) : error && videos.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.75 }}>
            Search failed
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {error}
          </Typography>
          {onRetry && (
            <Button variant="contained" color="primary" size="small" onClick={onRetry}>
              Retry
            </Button>
          )}
        </Paper>
      ) : videos.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="body1" color="text.secondary">
            No results found for &ldquo;{query}&rdquo;.
          </Typography>
        </Paper>
      ) : (
        <>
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
            {videos.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onSelect={onSelectVideo}
                onOpenChannel={onOpenChannel}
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
