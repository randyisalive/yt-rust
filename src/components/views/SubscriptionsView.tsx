import { useMemo, useState } from "react";
import { LayoutGrid, List, RefreshCw } from "lucide-react";
import type { FeedResponse, VideoSummary, WatchedFilter } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";

interface SubscriptionsViewProps {
  feed: FeedResponse | null;
  loading: boolean;
  loadingMore: boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
}

export function SubscriptionsView({
  feed,
  loading,
  loadingMore,
  onRefresh,
  onLoadMore,
  onSelectVideo,
  onOpenChannel,
  onToggleWatched,
}: SubscriptionsViewProps) {
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [hideShorts, setHideShorts] = useState(true);
  const [liveOnly, setLiveOnly] = useState(false);
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (feed?.videos ?? []).filter((v) => {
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
  }, [feed?.videos, hideShorts, liveOnly, watchedFilter, search]);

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
