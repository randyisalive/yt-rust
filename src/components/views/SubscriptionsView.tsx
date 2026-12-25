import { useMemo, useState } from "react";
import { ShieldBan } from "lucide-react";
import { filterOutAiVideos } from "../../lib/aiFilter";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type { FeedResponse, VideoSummary, WatchedFilter } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { RefreshButton } from "../ui/RefreshButton";
import { ScrollableBar } from "../ui/ScrollableBar";
import { StateCard } from "../ui/StateCard";
import { VideoGridSkeleton } from "../ui/VideoGridSkeleton";
import { WatchStatusSelect } from "../ui/WatchStatusSelect";

interface SubscriptionsViewProps {
  feed: FeedResponse | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  isAuthenticated: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  onToggleHideAi: () => void;
  onRefresh: () => void;
  onSignIn: () => void;
  onLoadMore: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  mutedTopics: string[];
  onMuteTopic: (video: VideoSummary) => void;
  wantToWatchIds: Set<string>;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  hoverPreviewEnabled: boolean;
}

export function SubscriptionsView({
  feed,
  loading,
  loadingMore,
  error,
  isAuthenticated,
  hideAiVideos,
  strictAiKeywords,
  onToggleHideAi,
  onRefresh,
  onSignIn,
  onLoadMore,
  onSelectVideo,
  onOpenChannel,
  onToggleWatched,
  onReportAi,
  mutedTopics,
  onMuteTopic,
  wantToWatchIds,
  onToggleWantToWatch,
  hoverPreviewEnabled,
}: SubscriptionsViewProps) {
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

  const hasVideos = (feed?.videos.length ?? 0) > 0;
  const filtersActive = watchedFilter !== "all" || liveOnly || search.trim().length > 0;

  const resetFilters = () => {
    setWatchedFilter("all");
    setLiveOnly(false);
    setSearch("");
  };

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Subscriptions</h1>
          {hasVideos && <span className="pill-muted">{filtered.length} videos</span>}
        </div>

        <div className="feed-toolbar-right">
          <input
            className="filter-input"
            type="search"
            placeholder="Filter recent uploads…"
            aria-label="Filter recent uploads"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <RefreshButton onClick={onRefresh} busy={loading} label="Refresh subscriptions" />
        </div>
      </div>

      <ScrollableBar ariaLabel="Subscriptions filters">
        <WatchStatusSelect value={watchedFilter} onChange={setWatchedFilter} />
        <button
          type="button"
          aria-pressed={hideShorts}
          className={`chip-button ${hideShorts ? "chip-active" : ""}`}
          onClick={() => setHideShorts((v) => !v)}
        >
          Hide Shorts
        </button>
        <button
          type="button"
          aria-pressed={liveOnly}
          className={`chip-button ${liveOnly ? "chip-active" : ""}`}
          onClick={() => setLiveOnly((v) => !v)}
        >
          Live
        </button>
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

      {error && !hasVideos ? (
        <StateCard
          tone="error"
          title="Couldn't load your subscriptions"
          message={error}
          actions={[{ label: "Retry", onClick: onRefresh }]}
        />
      ) : loading && !hasVideos ? (
        <VideoGridSkeleton count={12} />
      ) : !hasVideos && !isAuthenticated ? (
        <StateCard
          title="Sign in to see your subscriptions"
          message="New uploads from the channels you follow show up here."
          actions={[{ label: "Sign in", onClick: onSignIn }]}
        />
      ) : filtered.length === 0 ? (
        <StateCard
          title={hasVideos ? "No videos match your filters" : "No recent uploads yet"}
          message={
            hasVideos
              ? "Try loosening a filter or clearing the search."
              : "Check back later, or refresh to look for new uploads."
          }
          actions={
            hasVideos && filtersActive
              ? [{ label: "Clear filters", onClick: resetFilters }]
              : [{ label: "Refresh", onClick: onRefresh }]
          }
        />
      ) : (
        <>
          {error && (
            <div className="feed-banner feed-banner-error feed-banner-row">
              <span>Couldn't refresh: {error}</span>
              <button type="button" className="ghost-toolbar-btn" onClick={onRefresh}>
                Retry
              </button>
            </div>
          )}
          <div className="video-grid">
            {filtered.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onSelect={onSelectVideo}
                onOpenChannel={onOpenChannel}
                onToggleWatched={onToggleWatched}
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
