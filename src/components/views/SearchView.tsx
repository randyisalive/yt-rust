import { useMemo, useState } from "react";
import { ShieldBan } from "lucide-react";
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
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Search: &ldquo;{query}&rdquo;</h1>
          {statsForNerds && feed && (
            <span className="pill-muted">{feed.latencyMs.toFixed(0)} ms</span>
          )}
        </div>
      </div>

      <ScrollableBar ariaLabel="Search filters">
        {SEARCH_FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            className={`chip-button ${activeFilterLabel === f.label ? "chip-active" : ""}`}
            onClick={() => {
              setActiveFilterLabel(f.label);
              onFilter(f.params);
            }}
          >
            {f.label}
          </button>
        ))}
        <button
          type="button"
          className={`chip-button ai-filter-chip ${hideAiVideos ? "chip-active" : ""}`}
          onClick={onToggleHideAi}
        >
          <ShieldBan size={13} />
          <span>{hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}</span>
        </button>
      </ScrollableBar>

      {loading && videos.length === 0 ? (
        <div className="empty-state-card">Searching YouTube...</div>
      ) : error && videos.length === 0 ? (
        <div className="empty-state-card">
          <h2>Search failed</h2>
          <p className="muted-text">{error}</p>
          {onRetry && (
            <button type="button" className="primary-btn compact-btn" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      ) : videos.length === 0 ? (
        <div className="empty-state-card">No results found for &ldquo;{query}&rdquo;.</div>
      ) : (
        <>
          <div className="video-grid">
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
          </div>

          <InfiniteScrollSentinel
            hasMore={Boolean(feed?.continuation)}
            loading={loadingMore}
            onLoadMore={onLoadMore}
          />
        </>
      )}
    </div>
  );
}
