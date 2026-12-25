import { useMemo, useState } from "react";
import { Filter, RefreshCw, ShieldBan, Sparkles, Users, X, Zap } from "lucide-react";
import { filterOutAiVideos } from "../../lib/aiFilter";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type {
  Channel,
  FeedResponse,
  HomeFeedMode,
  VideoSummary,
  WatchedFilter,
} from "../../types/app";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";
import { VideoCard } from "./VideoCard";

interface HomeFeedViewProps {
  mode: HomeFeedMode;
  onChangeMode: (mode: HomeFeedMode) => void;
  homeFeed: FeedResponse | null;
  subsFeed: FeedResponse | null;
  selectedChannelsVideos: VideoSummary[];
  selectedChannelsLoading: boolean;
  channels: Channel[];
  selectedChannelIds: string[];
  onToggleChannelSelect: (channelId: string) => void;
  onClearSelectedChannels: () => void;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  isAuthenticated: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  hideShortsDefault: boolean;
  hoverPreviewEnabled: boolean;
  statsForNerds: boolean;
  developerMode: boolean;
  onToggleHideAi: () => void;
  mutedTopics: string[];
  onMuteTopic: (video: VideoSummary) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onSignIn: () => void;
  onOpenSystem: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWatched: (video: VideoSummary, watched: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  wantToWatchIds: Set<string>;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
}

const SOURCE_LABELS: Record<string, string> = {
  memory: "L1 moka",
  sqlite: "SQLite WAL",
  network: "Live InnerTube",
  empty: "No cache",
};

export function HomeFeedView({
  mode,
  onChangeMode,
  homeFeed,
  subsFeed,
  selectedChannelsVideos,
  selectedChannelsLoading,
  channels,
  selectedChannelIds,
  onToggleChannelSelect,
  onClearSelectedChannels,
  loading,
  loadingMore,
  error,
  isAuthenticated,
  hideAiVideos,
  strictAiKeywords,
  hideShortsDefault,
  hoverPreviewEnabled,
  statsForNerds,
  developerMode,
  onToggleHideAi,
  mutedTopics,
  onMuteTopic,
  onRefresh,
  onLoadMore,
  onSignIn,
  onOpenSystem,
  onSelectVideo,
  onOpenChannel,
  onToggleWatched,
  onReportAi,
  wantToWatchIds,
  onToggleWantToWatch,
}: HomeFeedViewProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [hideShorts, setHideShorts] = useState(hideShortsDefault);
  const [liveOnly, setLiveOnly] = useState(false);
  const [channelQuery, setChannelQuery] = useState("");

  const activeFeed = mode === "for_you" ? homeFeed : mode === "subscriptions" ? subsFeed : null;

  // Channels for the pinned 68px avatar row: selected first when picking, then live/new content first.
  const avatarRowChannels = useMemo(() => {
    const selectedSet = new Set(selectedChannelIds);
    const q = channelQuery.trim().toLowerCase();
    const matched = q ? channels.filter((c) => c.title.toLowerCase().includes(q)) : channels;

    const pinned = mode === "selected_channels" ? matched.filter((c) => selectedSet.has(c.id)) : [];
    const rest = mode === "selected_channels" ? matched.filter((c) => !selectedSet.has(c.id)) : matched;
    const withUpdates = rest.filter((c) => c.isLive || c.hasNewContent);
    const others = rest.filter((c) => !c.isLive && !c.hasNewContent);
    return [...pinned, ...withUpdates, ...others].slice(0, 100);
  }, [channels, selectedChannelIds, channelQuery, mode]);

  const rawVideos = useMemo<VideoSummary[]>(() => {
    if (mode === "for_you") return homeFeed?.videos ?? [];
    if (mode === "subscriptions") return subsFeed?.videos ?? [];
    return selectedChannelsVideos;
  }, [mode, homeFeed?.videos, subsFeed?.videos, selectedChannelsVideos]);

  const { visible: filteredVideos, hiddenCount: aiHiddenCount } = useMemo(() => {
    const base = rawVideos.filter((v) => {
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
      return true;
    });
    const afterAi = filterOutAiVideos(base, hideAiVideos, strictAiKeywords);
    const afterTopics = filterOutMutedTopics(afterAi.visible, mutedTopics);
    return { visible: afterTopics.visible, hiddenCount: afterAi.hiddenCount };
  }, [rawVideos, hideShorts, liveOnly, watchedFilter, hideAiVideos, strictAiKeywords, mutedTopics]);

  const isBusy = mode === "selected_channels" ? selectedChannelsLoading : loading;
  const hasMore =
    mode === "for_you"
      ? Boolean(homeFeed?.continuation)
      : mode === "subscriptions"
        ? Boolean(subsFeed?.continuation)
        : false;

  const isAllChipActive = mode === "for_you" && watchedFilter === "all" && !liveOnly;

  return (
    <div className="home-layout">
      {/* Row 1: Pinned 60px Category & Filter Chip Row */}
      <div className="home-chips-row">
        <ScrollableBar variant="paired-right" ariaLabel="Feed modes and filters">
          <button
            type="button"
            className={`chip-button ${isAllChipActive ? "chip-active" : ""}`}
            onClick={() => {
              onChangeMode("for_you");
              setWatchedFilter("all");
              setLiveOnly(false);
            }}
          >
            All
          </button>

          <button
            type="button"
            className={`chip-button ${mode === "subscriptions" ? "chip-active" : ""}`}
            onClick={() => onChangeMode("subscriptions")}
          >
            Subscriptions
          </button>

          <button
            type="button"
            className={`chip-button ${mode === "selected_channels" ? "chip-active" : ""}`}
            onClick={() => onChangeMode("selected_channels")}
          >
            Selected{selectedChannelIds.length > 0 ? ` (${selectedChannelIds.length})` : ""}
          </button>

          {(
            [
              ["unwatched", "Unwatched"],
              ["continue_watching", "In Progress"],
              ["watched", "Watched"],
            ] as Array<[WatchedFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`chip-button ${watchedFilter === id ? "chip-active" : ""}`}
              onClick={() => setWatchedFilter((prev) => (prev === id ? "all" : id))}
            >
              {label}
            </button>
          ))}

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
            title="Hide videos flagged as AI-generated / altered or synthetic content"
          >
            <ShieldBan size={13} />
            <span>
              {hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}
            </span>
          </button>

          <button
            type="button"
            className="chip-button chip-refresh"
            onClick={onRefresh}
            disabled={isBusy}
            title="Refresh feed"
          >
            <RefreshCw size={12} className={isBusy ? "spin" : ""} />
            <span>{isBusy ? "Refreshing..." : "Refresh"}</span>
          </button>

          {statsForNerds && activeFeed && (
            <span
              className={`source-pill source-${activeFeed.source}`}
              title="Feed source and Rust read latency (Stats for nerds)"
            >
              <Zap size={11} />
              <span>
                {SOURCE_LABELS[activeFeed.source] ?? activeFeed.source} ·{" "}
                {activeFeed.latencyMs.toFixed(1)} ms
                {activeFeed.isStale ? " (updating...)" : ""}
              </span>
            </span>
          )}
        </ScrollableBar>
      </div>

      {/* Row 2: Pinned 68px Channel Avatar Row (red dot under channels with new/live videos) */}
      {channels.length > 0 && (
        <div className="home-channels-row">
          <ScrollableBar variant="paired-right" ariaLabel="Subscribed channels">
            {avatarRowChannels.map((ch) => {
              const isSelected = selectedChannelIds.includes(ch.id);
              const hasActivity = Boolean(ch.hasNewContent || ch.isLive);
              const label = `${ch.title}${ch.isLive ? " (LIVE)" : ch.hasNewContent ? " (New)" : ""}`;
              return (
                <button
                  key={ch.id}
                  type="button"
                  className={`channel-avatar-item ${
                    mode === "selected_channels" && isSelected ? "channel-avatar-selected" : ""
                  }`}
                  onClick={() => {
                    if (mode === "selected_channels") {
                      onToggleChannelSelect(ch.id);
                    } else {
                      onOpenChannel(ch.id);
                    }
                  }}
                  title={
                    mode === "selected_channels"
                      ? `${isSelected ? "Remove" : "Include"} ${ch.title}`
                      : label
                  }
                  aria-label={label}
                >
                  <span className="channel-avatar-circle">
                    {ch.avatarUrl ? (
                      <img
                        src={ch.avatarUrl}
                        alt={ch.title}
                        className="channel-avatar-img"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <span className="channel-avatar-img channel-avatar-fallback">
                        {ch.title.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                  </span>
                  <span
                    className={`channel-avatar-dot ${hasActivity ? "channel-avatar-dot-visible" : ""}`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </ScrollableBar>
        </div>
      )}

      {/* Independently scrolling Video Grid region */}
      <div className="home-feed-scroll">
        <div className="home-feed-inner">
          {mode === "selected_channels" && isAuthenticated && (
            <div className="channel-selector-compact">
              <div className="channel-selector-title">
                <Filter size={13} />
                <span>
                  Tap avatars above to filter ({selectedChannelIds.length} selected)
                </span>
              </div>
              <div className="channel-selector-controls">
                <input
                  className="channel-selector-search"
                  placeholder={`Search ${channels.length || ""} channels...`}
                  value={channelQuery}
                  onChange={(e) => setChannelQuery(e.target.value)}
                />
                {selectedChannelIds.length > 0 && (
                  <button
                    type="button"
                    className="ghost-toolbar-btn compact-clear-btn"
                    onClick={onClearSelectedChannels}
                  >
                    <X size={12} />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {error && <div className="feed-banner feed-banner-error">{error}</div>}

          {!isAuthenticated && rawVideos.length === 0 && !isBusy && (
            <div className="empty-state-card">
              <Sparkles size={22} className="empty-state-icon" />
              <h2>Sign in to load your personalized YouTube feeds</h2>
              <p className="muted-text">
                Switch freely between For You recommendations, chronological Subscriptions, or your
                own hand-picked Selected Subscriptions feed.
              </p>
              <div className="empty-state-actions">
                <button className="primary-btn" onClick={onSignIn}>
                  Continue with Google
                </button>
                {developerMode && (
                  <button className="ghost-toolbar-btn" onClick={onOpenSystem}>
                    View Roadmap &amp; Diagnostics
                  </button>
                )}
              </div>
            </div>
          )}

          {isAuthenticated &&
            mode === "selected_channels" &&
            selectedChannelIds.length === 0 &&
            !isBusy && (
              <div className="empty-state-card">
                <Users size={22} className="empty-state-icon" />
                <h2>Pick your favorite channels above</h2>
                <p className="muted-text">
                  Tap one or more subscribed channel avatars above to curate a distraction-free
                  homepage of only their uploads.
                </p>
              </div>
            )}

          {isBusy && rawVideos.length === 0 && (
            <div className="video-grid" aria-busy="true">
              {Array.from({ length: 16 }).map((_, idx) => (
                <div key={idx} className="video-skeleton">
                  <div className="skeleton-thumb" />
                </div>
              ))}
            </div>
          )}

          {rawVideos.length > 0 && filteredVideos.length === 0 && !isBusy && (
            <div className="empty-state-card">
              <h2>No videos match the active filter</h2>
              <button
                className="ghost-toolbar-btn"
                onClick={() => {
                  setWatchedFilter("all");
                  setLiveOnly(false);
                }}
              >
                Reset filters
              </button>
            </div>
          )}

          {filteredVideos.length > 0 && (
            <>
              <div className="video-grid">
                {filteredVideos.map((video) => (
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
                hasMore={hasMore}
                loading={loadingMore}
                onLoadMore={onLoadMore}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
