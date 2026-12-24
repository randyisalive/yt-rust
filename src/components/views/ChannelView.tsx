import { useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import type { ChannelPageResponse, VideoSummary, WatchedFilter } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";

interface ChannelViewProps {
  page: ChannelPageResponse | null;
  loading: boolean;
  loadingMore: boolean;
  onBack: () => void;
  onChangeTab: (tab: string) => void;
  onLoadMore: () => void;
  onToggleSubscribe: (channelId: string, subscribe: boolean) => void;
  onSelectVideo: (video: VideoSummary) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
}

const CHANNEL_TABS = [
  { id: "videos", label: "Videos" },
  { id: "live", label: "Live" },
  { id: "shorts", label: "Shorts" },
  { id: "playlists", label: "Playlists" },
];

export function ChannelView({
  page,
  loading,
  loadingMore,
  onBack,
  onChangeTab,
  onLoadMore,
  onToggleSubscribe,
  onSelectVideo,
  onToggleWatched,
}: ChannelViewProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [search, setSearch] = useState("");

  const videos = page?.videos ?? [];
  const watchedCount = useMemo(
    () => videos.filter((v) => v.percentWatched >= 85).length,
    [videos],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (watchedFilter === "unwatched" && v.percentWatched > 0) return false;
      if (
        watchedFilter === "continue_watching" &&
        (v.percentWatched === 0 || v.percentWatched >= 85)
      ) {
        return false;
      }
      if (watchedFilter === "watched" && v.percentWatched < 85) return false;
      if (q && !v.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [videos, watchedFilter, search]);

  const channel = page?.channel;

  return (
    <div className="feed-container">
      <div className="player-topbar">
        <button className="ghost-toolbar-btn player-back-btn" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>Back</span>
        </button>
      </div>

      {channel?.bannerUrl && (
        <div className="channel-banner">
          <img src={channel.bannerUrl} alt={channel.title} />
        </div>
      )}

      {channel && (
        <div className="channel-header-card">
          <div className="channel-header-left">
            {channel.avatarUrl ? (
              <img className="channel-avatar-lg" src={channel.avatarUrl} alt={channel.title} />
            ) : (
              <div className="channel-avatar-lg video-avatar-fallback">
                {channel.title.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <h1>{channel.title}</h1>
              <div className="muted-text">
                {[channel.handle, channel.subscriberCountText].filter(Boolean).join(" • ")}
              </div>
              <div className="channel-watched-pill">
                <CheckCircle2 size={12} />
                <span>
                  {watchedCount} / {videos.length} watched on loaded videos
                </span>
              </div>
            </div>
          </div>

          <button
            className={channel.isSubscribed ? "ghost-toolbar-btn" : "primary-btn"}
            onClick={() => onToggleSubscribe(channel.id, !channel.isSubscribed)}
          >
            {channel.isSubscribed ? "Subscribed" : "Subscribe"}
          </button>
        </div>
      )}

      <div className="channel-tabs-row">
        <ScrollableBar ariaLabel="Channel tabs and watched filters">
          {CHANNEL_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`chip-button ${(page?.tab ?? "videos") === t.id ? "chip-active" : ""}`}
              onClick={() => onChangeTab(t.id)}
            >
              {t.label}
            </button>
          ))}

          <span className="bar-divider" aria-hidden="true" />

          {(
            [
              ["all", "All"],
              ["unwatched", "Unwatched"],
              ["continue_watching", "In Progress"],
              ["watched", "Watched"],
            ] as Array<[WatchedFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`ghost-toolbar-btn ${watchedFilter === id ? "chip-active" : ""}`}
              onClick={() => setWatchedFilter(id)}
            >
              {label}
            </button>
          ))}
        </ScrollableBar>

        <input
          className="filter-input"
          placeholder="Search within channel..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading && videos.length === 0 ? (
        <div className="empty-state-card">Loading channel videos...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state-card">No videos match the current filter.</div>
      ) : (
        <>
          <div className="video-grid">
            {filtered.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onSelect={onSelectVideo}
                onToggleWatched={onToggleWatched}
              />
            ))}
          </div>

          <InfiniteScrollSentinel
            hasMore={Boolean(page?.continuation)}
            loading={loadingMore}
            onLoadMore={onLoadMore}
          />
        </>
      )}
    </div>
  );
}
