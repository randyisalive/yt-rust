import { useMemo } from "react";
import { ArrowLeft, ShieldBan } from "lucide-react";
import { filterOutAiVideos } from "../../lib/aiFilter";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type { FeedResponse, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";
import { StateCard } from "../ui/StateCard";
import { VideoGridSkeleton } from "../ui/VideoGridSkeleton";

interface SearchViewProps {
  query: string;
  filterParams: string | null;
  feed: FeedResponse | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  statsForNerds: boolean;
  onBack: () => void;
  onRetry: () => void;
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
  filterParams,
  feed,
  loading,
  loadingMore,
  error,
  hideAiVideos,
  strictAiKeywords,
  statsForNerds,
  onBack,
  onRetry,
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
  hoverPreviewEnabled,
}: SearchViewProps) {
  const { visible: videos, hiddenCount: aiHiddenCount } = useMemo(() => {
    const afterAi = filterOutAiVideos(feed?.videos ?? [], hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, hiddenCount: afterAi.hiddenCount };
  }, [feed?.videos, hideAiVideos, strictAiKeywords, mutedTopics]);

  const rawCount = feed?.videos.length ?? 0;

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <button type="button" className="ghost-toolbar-btn" onClick={onBack} title="Back (Esc)">
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <h1 className="search-heading">Results for &ldquo;{query}&rdquo;</h1>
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
            aria-pressed={filterParams === f.params}
            className={`chip-button ${filterParams === f.params ? "chip-active" : ""}`}
            onClick={() => onFilter(f.params)}
          >
            {f.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={hideAiVideos}
          className={`chip-button ai-filter-chip ${hideAiVideos ? "chip-active" : ""}`}
          onClick={onToggleHideAi}
          title="Hide videos flagged as AI-generated"
        >
          <ShieldBan size={14} />
          <span>{hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}</span>
        </button>
      </ScrollableBar>

      {error && rawCount === 0 ? (
        <StateCard
          tone="error"
          title="Search didn't go through"
          message={error}
          actions={[{ label: "Try again", onClick: onRetry }]}
        />
      ) : loading && videos.length === 0 ? (
        <VideoGridSkeleton count={12} />
      ) : videos.length === 0 ? (
        <StateCard
          title={`No results for “${query}”`}
          message={
            rawCount > 0 && aiHiddenCount > 0
              ? `${aiHiddenCount} AI-flagged results are hidden by the “No AI” filter.`
              : "Check the spelling, use fewer keywords, or remove the time filter."
          }
          actions={
            rawCount > 0 && aiHiddenCount > 0
              ? [{ label: "Show AI results", onClick: onToggleHideAi }]
              : filterParams
                ? [{ label: "Clear filter", onClick: () => onFilter(null) }]
                : []
          }
        />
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
