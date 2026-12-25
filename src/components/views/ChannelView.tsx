import { useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, ShieldBan } from "lucide-react";
import { filterOutAiVideos } from "../../lib/aiFilter";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type { ChannelPageResponse, VideoSummary, WatchedFilter } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";
import { StateCard } from "../ui/StateCard";
import { VideoGridSkeleton } from "../ui/VideoGridSkeleton";
import { WatchStatusSelect } from "../ui/WatchStatusSelect";

interface ChannelViewProps {
  page: ChannelPageResponse | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  onRetry: () => void;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  onToggleHideAi: () => void;
  onBack: () => void;
  onChangeTab: (tab: string) => void;
  onLoadMore: () => void;
  onToggleSubscribe: (channelId: string, subscribe: boolean) => void;
  onSelectVideo: (video: VideoSummary) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  mutedTopics: string[];
  onMuteTopic: (video: VideoSummary) => void;
  wantToWatchIds: Set<string>;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  hoverPreviewEnabled: boolean;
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
  error,
  onRetry,
  hideAiVideos,
  strictAiKeywords,
  onToggleHideAi,
  onBack,
  onChangeTab,
  onLoadMore,
  onToggleSubscribe,
  onSelectVideo,
  onToggleWatched,
  onReportAi,
  mutedTopics,
  onMuteTopic,
  wantToWatchIds,
  onToggleWantToWatch,
  hoverPreviewEnabled,
}: ChannelViewProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [search, setSearch] = useState("");

  const videos = page?.videos ?? [];
  const watchedCount = useMemo(
    () => videos.filter((v) => v.percentWatched >= 85).length,
    [videos],
  );

  const { visible: filtered, hiddenCount: aiHiddenCount } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = videos.filter((v) => {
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
    const afterAi = filterOutAiVideos(base, hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, hiddenCount: afterAi.hiddenCount };
  }, [videos, watchedFilter, search, hideAiVideos, strictAiKeywords, mutedTopics]);

  const channel = page?.channel;

  return (
    <div className="feed-container">
      <div className="player-topbar">
        <button className="ghost-toolbar-btn player-back-btn" onClick={onBack} title="Back (Esc)">
          <ArrowLeft size={16} />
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
              aria-pressed={(page?.tab ?? "videos") === t.id}
              onClick={() => onChangeTab(t.id)}
            >
              {t.label}
            </button>
          ))}

          <span className="bar-divider" aria-hidden="true" />

          <WatchStatusSelect value={watchedFilter} onChange={setWatchedFilter} />
          <button
            type="button"
            aria-pressed={hideAiVideos}
            className={`chip-button ai-filter-chip ${hideAiVideos ? "chip-active" : ""}`}
            onClick={onToggleHideAi}
          >
            <ShieldBan size={14} />
            <span>{hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}</span>
          </button>
        </ScrollableBar>

        <input
          className="filter-input"
          type="search"
          placeholder="Search within channel…"
          aria-label="Search within channel"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {error && videos.length === 0 ? (
        <StateCard
          tone="error"
          title="Couldn't load this channel"
          message={error}
          actions={[{ label: "Retry", onClick: onRetry }, { label: "Go back", onClick: onBack, variant: "ghost" }]}
        />
      ) : loading && videos.length === 0 ? (
        <VideoGridSkeleton count={8} />
      ) : filtered.length === 0 ? (
        <StateCard
          title="No videos match the current filter"
          message="Try another tab, status, or clear the search box."
          actions={[
            {
              label: "Clear filters",
              onClick: () => {
                setWatchedFilter("all");
                setSearch("");
              },
            },
          ]}
        />
      ) : (
        <>
          <div className="video-grid">
            {filtered.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onSelect={onSelectVideo}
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
            hasMore={Boolean(page?.continuation)}
            loading={loadingMore}
            onLoadMore={onLoadMore}
          />
        </>
      )}
    </div>
  );
}
