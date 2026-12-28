import { useMemo, useState } from "react";
import { Check, Compass, Filter, RefreshCw, ShieldBan, Sparkles, TvMinimalPlay, Users, X, Zap } from "lucide-react";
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
  cachedVideoIds?: Set<string>;
  downloadingVideoIds?: Set<string>;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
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
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  onDeleteCachedVideo,
}: HomeFeedViewProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [hideShorts, setHideShorts] = useState(hideShortsDefault);
  const [liveOnly, setLiveOnly] = useState(false);
  const [channelQuery, setChannelQuery] = useState("");

  const activeFeed = mode === "for_you" ? homeFeed : mode === "subscriptions" ? subsFeed : null;

  // Ordered channel pills: selected channels pinned first, then filtered channels (capped to 120 in DOM for instant render; full 995 searchable via channelQuery).
  const visiblePickerChannels = useMemo(() => {
    const selectedSet = new Set(selectedChannelIds);
    const q = channelQuery.trim().toLowerCase();
    const matched = q
      ? channels.filter((c) => c.title.toLowerCase().includes(q))
      : channels;

    const pinned = matched.filter((c) => selectedSet.has(c.id));
    const rest = matched.filter((c) => !selectedSet.has(c.id));
    return [...pinned, ...rest].slice(0, 140);
  }, [channels, selectedChannelIds, channelQuery]);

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

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Home</h1>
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
        </div>

        <div className="feed-toolbar-right">
          {developerMode && (
            <button className="ghost-toolbar-btn hide-on-mobile" onClick={onOpenSystem}>
              Roadmap &amp; Stats
            </button>
          )}
          <button className="primary-btn compact-btn" onClick={onRefresh} disabled={isBusy}>
            <RefreshCw size={14} className={isBusy ? "spin" : ""} />
            <span>{isBusy ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* Primary Scrollable Homepage Mode & Quick-Filter Navbar */}
      <ScrollableBar ariaLabel="Homepage feed modes and filters">
        <div className="mode-segmented" role="tablist" aria-label="Home feed mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "for_you"}
            className={`mode-seg-btn ${mode === "for_you" ? "mode-seg-btn-active" : ""}`}
            onClick={() => onChangeMode("for_you")}
          >
            <Compass size={14} />
            <span>For You</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "subscriptions"}
            className={`mode-seg-btn ${mode === "subscriptions" ? "mode-seg-btn-active" : ""}`}
            onClick={() => onChangeMode("subscriptions")}
          >
            <TvMinimalPlay size={14} />
            <span>Subscriptions</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "selected_channels"}
            className={`mode-seg-btn ${mode === "selected_channels" ? "mode-seg-btn-active" : ""}`}
            onClick={() => onChangeMode("selected_channels")}
          >
            <Users size={14} />
            <span>
              Selected{selectedChannelIds.length > 0 ? ` (${selectedChannelIds.length})` : ""}
            </span>
          </button>
        </div>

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
            className={`chip-button ${watchedFilter === id ? "chip-active" : ""}`}
            onClick={() => setWatchedFilter(id)}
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
          <span>{hideAiVideos ? (aiHiddenCount > 0 ? `No AI (${aiHiddenCount})` : "No AI") : "Show AI"}</span>
        </button>
      </ScrollableBar>

      {/* Selected Subscriptions Channel Picker Bar */}
      {mode === "selected_channels" && isAuthenticated && (
        <div className="channel-selector-panel">
          <div className="channel-selector-header">
            <div className="channel-selector-title">
              <Filter size={13} />
              <span>
                Select subscribed channels for your custom feed ({selectedChannelIds.length}{" "}
                selected)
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

          {channels.length > 0 ? (
            <ScrollableBar ariaLabel="Select subscribed channels">
              {visiblePickerChannels.map((ch) => {
                const isSelected = selectedChannelIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className={`channel-chip ${isSelected ? "channel-chip-selected" : ""}`}
                    onClick={() => onToggleChannelSelect(ch.id)}
                    title={ch.title}
                  >
                    {ch.avatarUrl ? (
                      <img src={ch.avatarUrl} alt={ch.title} className="channel-chip-avatar" />
                    ) : (
                      <span className="channel-chip-avatar video-avatar-fallback">
                        {ch.title.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="channel-chip-name">{ch.title}</span>
                    {isSelected && <Check size={12} className="channel-chip-check" />}
                  </button>
                );
              })}
            </ScrollableBar>
          ) : (
            <p className="muted-text">Loading your subscribed channels...</p>
          )}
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
              Tap one or more subscribed channels in the scrollable bar above to curate a
              distraction-free homepage of only their uploads.
            </p>
          </div>
        )}

      {isBusy && rawVideos.length === 0 && (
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

      {rawVideos.length > 0 && filteredVideos.length === 0 && !isBusy && (
        <div className="empty-state-card">
          <h2>No videos match the active filter</h2>
          <button className="ghost-toolbar-btn" onClick={() => setWatchedFilter("all")}>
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
                isCached={cachedVideoIds?.has(video.id)}
                isDownloading={downloadingVideoIds?.has(video.id)}
                onCacheVideo={onCacheVideo}
                onDeleteCachedVideo={onDeleteCachedVideo}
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
  );
}
