import { RefreshCw, Sparkles, Zap } from "lucide-react";
import type { FeedResponse, VideoSummary } from "../../types/app";
import { VideoCard } from "./VideoCard";

interface HomeFeedViewProps {
  feed: FeedResponse | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  isAuthenticated: boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
  onSignIn: () => void;
  onOpenSystem: () => void;
  onSelectVideo: (video: VideoSummary) => void;
}

const SOURCE_LABELS: Record<string, string> = {
  memory: "L1 moka",
  sqlite: "SQLite WAL",
  network: "Live InnerTube",
  empty: "No cache",
};

export function HomeFeedView({
  feed,
  loading,
  loadingMore,
  error,
  isAuthenticated,
  onRefresh,
  onLoadMore,
  onSignIn,
  onOpenSystem,
  onSelectVideo,
}: HomeFeedViewProps) {
  const videos = feed?.videos ?? [];

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Home</h1>
          {feed && (
            <span
              className={`source-pill source-${feed.source}`}
              title="Feed source and Rust read latency"
            >
              <Zap size={11} />
              <span>
                {SOURCE_LABELS[feed.source] ?? feed.source} · {feed.latencyMs.toFixed(1)} ms
                {feed.isStale ? " (updating...)" : ""}
              </span>
            </span>
          )}
        </div>

        <div className="feed-toolbar-right">
          <button className="ghost-toolbar-btn" onClick={onOpenSystem}>
            Roadmap &amp; Stats
          </button>
          <button className="primary-btn compact-btn" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            <span>{loading ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {error && <div className="feed-banner feed-banner-error">{error}</div>}

      {!isAuthenticated && videos.length === 0 && !loading && (
        <div className="empty-state-card">
          <Sparkles size={22} className="empty-state-icon" />
          <h2>Sign in to load your personalized YouTube Home feed</h2>
          <p className="muted-text">
            Once connected, Rust caches your feed in SQLite WAL + L1 moka so relaunches render in
            under 100ms while refreshing silently in the background.
          </p>
          <div className="empty-state-actions">
            <button className="primary-btn" onClick={onSignIn}>
              Continue with Google
            </button>
            <button className="ghost-toolbar-btn" onClick={onOpenSystem}>
              View Roadmap &amp; Diagnostics
            </button>
          </div>
        </div>
      )}

      {loading && videos.length === 0 && (
        <div className="video-grid" aria-busy="true">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="video-skeleton">
              <div className="skeleton-thumb" />
              <div className="skeleton-row">
                <div className="skeleton-avatar" />
                <div className="skeleton-lines">
                  <div className="skeleton-line skeleton-line-lg" />
                  <div className="skeleton-line skeleton-line-sm" />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {videos.length > 0 && (
        <>
          <div className="video-grid">
            {videos.map((video) => (
              <VideoCard key={video.id} video={video} onSelect={onSelectVideo} />
            ))}
          </div>

          {feed?.continuation && (
            <div className="load-more-wrap">
              <button
                className="chip-button load-more-btn"
                onClick={onLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? "Loading more..." : "Load more videos"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
