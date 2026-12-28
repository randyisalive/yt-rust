import { useMemo, useState } from "react";
import { LayoutGrid, List, RefreshCw, ShieldBan } from "lucide-react";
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
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Subscriptions</h1>
          <span className="pill-muted">{filtered.length} videos</span>
        </div>

        <div className="feed-toolbar-right">
          <input
            className="filter-input"
            placeholder="Filter recent uploads..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            className="icon-button"
            onClick={() => setLayout((l) => (l === "grid" ? "list" : "grid"))}
            title="Toggle grid/list"
          >
            {layout === "grid" ? <List size={17} /> : <LayoutGrid size={17} />}
          </button>
          <button className="primary-btn compact-btn" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <ScrollableBar ariaLabel="Subscriptions filters">
        {(
          [
            ["all", "All"],
            ["unwatched", "Unwatched"],
            ["continue_watching", "Continue Watching"],
            ["watched", "Watched"],
          ] as Array<[WatchedFilter, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`chip-button ${watchedFilter === id ? "chip-active" : ""}`}
            onClick={() => setWatchedFilter(id)}
          >
            {label}
          </button>
        ))}

        <span className="bar-divider" aria-hidden="true" />

        <button
          type="button"
          className={`chip-button ${hideShorts ? "chip-active" : ""}`}
          onClick={() => setHideShorts((v) => !v)}
        >
          Hide Shorts
        </button>
        <button
          type="button"
          className={`chip-button ${liveOnly ? "chip-active" : ""}`}
          onClick={() => setLiveOnly((v) => !v)}
        >
          Live
        </button>
        <button
          type="button"
          className={`chip-button ai-filter-chip ${hideAiVideos ? "chip-active" : ""}`}
          onClick={onToggleHideAi}
        >
          <ShieldBan size={13} />
          <span>{hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}</span>
        </button>
      </ScrollableBar>

      {filtered.length === 0 ? (
        <div className="empty-state-card">
          <h2>{loading ? "Loading subscriptions..." : "No subscription videos match filters"}</h2>
        </div>
      ) : (
        <>
          <div className={layout === "grid" ? "video-grid" : "video-list"}>
            {filtered.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                layout={layout}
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
