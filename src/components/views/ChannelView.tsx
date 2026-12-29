import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ListVideo,
  Play,
  ShieldBan,
  Sparkles,
  Trash2,
} from "lucide-react";
import { filterOutAiVideos } from "../../lib/aiFilter";
import {
  deleteAiChannelPlaylist,
  generateAiChannelPlaylist,
  getLibraryPlaylist,
} from "../../lib/ipc";
import { filterOutMutedTopics } from "../../lib/topicFilter";
import type {
  AiChannelPlaylist,
  ChannelPageResponse,
  PlaylistSummary,
  VideoSummary,
  WatchedFilter,
} from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { InfiniteScrollSentinel } from "../ui/InfiniteScrollSentinel";
import { ScrollableBar } from "../ui/ScrollableBar";

interface ChannelViewProps {
  page: ChannelPageResponse | null;
  loading: boolean;
  loadingMore: boolean;
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  onToggleHideAi: () => void;
  onBack: () => void;
  onChangeTab: (tab: string) => void;
  onLoadMore: () => void;
  onToggleSubscribe: (channelId: string, subscribe: boolean) => void;
  onAiPlaylistsUpdated?: (channelId: string, next: AiChannelPlaylist[]) => void;
  onSelectVideo: (video: VideoSummary) => void;
  onPlayPlaylist?: (
    playlist: {
      id: string;
      title: string;
      source: "creator" | "ai";
      items: VideoSummary[];
      reasons?: Record<string, string>;
    },
    startIndex: number,
  ) => void;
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
  hideAiVideos,
  strictAiKeywords,
  onToggleHideAi,
  onBack,
  onChangeTab,
  onLoadMore,
  onToggleSubscribe,
  onAiPlaylistsUpdated,
  onSelectVideo,
  onPlayPlaylist,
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
}: ChannelViewProps) {
  const [watchedFilter, setWatchedFilter] = useState<WatchedFilter>("all");
  const [search, setSearch] = useState("");

  // Creator playlist & AI playlist drill-down state
  const [activeCreatorPlaylist, setActiveCreatorPlaylist] = useState<PlaylistSummary | null>(null);
  const [creatorPlaylistVideos, setCreatorPlaylistVideos] = useState<VideoSummary[]>([]);
  const [creatorPlaylistLoading, setCreatorPlaylistLoading] = useState(false);

  const [aiPlaylistsLocal, setAiPlaylistsLocal] = useState<AiChannelPlaylist[]>([]);
  const [activeAiPlaylist, setActiveAiPlaylist] = useState<AiChannelPlaylist | null>(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const channel = page?.channel;
  const currentTab = page?.tab ?? "videos";
  const isPlaylistsTab = currentTab === "playlists";

  useEffect(() => {
    setAiPlaylistsLocal(page?.aiPlaylists ?? []);
  }, [page?.channel.id, page?.aiPlaylists]);

  useEffect(() => {
    setActiveCreatorPlaylist(null);
    setCreatorPlaylistVideos([]);
    setActiveAiPlaylist(null);
    setAiError(null);
  }, [page?.channel.id, currentTab]);

  const videos = page?.videos ?? [];
  const creatorPlaylists = page?.playlists ?? [];

  const watchedCount = useMemo(
    () => videos.filter((v) => v.percentWatched >= 85).length,
    [videos],
  );

  const enrichVideo = (video: VideoSummary): VideoSummary =>
    channel
      ? {
          ...video,
          channelId: video.channelId ?? channel.id,
          channelAvatarUrl: video.channelAvatarUrl ?? channel.avatarUrl,
          channelTitle:
            !video.channelTitle || /\bviews?\b|\bwatching\b/i.test(video.channelTitle)
              ? channel.title
              : video.channelTitle,
        }
      : video;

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

  const filteredCreatorPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return creatorPlaylists;
    return creatorPlaylists.filter((pl) => pl.title.toLowerCase().includes(q));
  }, [creatorPlaylists, search]);

  const openCreatorPlaylist = async (pl: PlaylistSummary) => {
    setActiveAiPlaylist(null);
    setActiveCreatorPlaylist(pl);
    setCreatorPlaylistVideos([]);
    setCreatorPlaylistLoading(true);
    try {
      const feed = await getLibraryPlaylist(pl.id);
      setCreatorPlaylistVideos(feed.videos);
    } finally {
      setCreatorPlaylistLoading(false);
    }
  };

  const handleGenerateAiPlaylist = async () => {
    if (!channel || aiGenerating) return;
    setAiGenerating(true);
    setAiError(null);
    try {
      const created = await generateAiChannelPlaylist({
        channelId: channel.id,
        channelTitle: channel.title,
        prompt: aiPrompt.trim() || null,
      });
      const next = [created, ...aiPlaylistsLocal.filter((p) => p.id !== created.id)];
      setAiPlaylistsLocal(next);
      onAiPlaylistsUpdated?.(channel.id, next);
      setAiPrompt("");
      setActiveAiPlaylist(created);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiGenerating(false);
    }
  };

  const handleDeleteAiPlaylist = async (playlistId: string) => {
    if (!channel) return;
    try {
      const next = await deleteAiChannelPlaylist(channel.id, playlistId);
      setAiPlaylistsLocal(next);
      onAiPlaylistsUpdated?.(channel.id, next);
      if (activeAiPlaylist?.id === playlistId) {
        setActiveAiPlaylist(null);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    }
  };

  const playCreatorPlaylistAt = (index: number) => {
    if (!activeCreatorPlaylist || creatorPlaylistVideos.length === 0) return;
    const enriched = creatorPlaylistVideos.map(enrichVideo);
    if (onPlayPlaylist) {
      onPlayPlaylist(
        {
          id: activeCreatorPlaylist.id,
          title: activeCreatorPlaylist.title,
          source: "creator",
          items: enriched,
        },
        index,
      );
    } else {
      onSelectVideo(enriched[index]);
    }
  };

  const playAiPlaylistAt = (pl: AiChannelPlaylist, index: number) => {
    if (pl.items.length === 0) return;
    const items = pl.items.map((entry) => enrichVideo(entry.video));
    const reasons: Record<string, string> = {};
    for (const entry of pl.items) {
      if (entry.reason) reasons[entry.video.id] = entry.reason;
    }
    if (onPlayPlaylist) {
      onPlayPlaylist(
        {
          id: pl.id,
          title: pl.title,
          source: "ai",
          items,
          reasons,
        },
        index,
      );
    } else {
      onSelectVideo(items[index]);
    }
  };

  const renderVideoCard = (video: VideoSummary, onSelectOverride?: (v: VideoSummary) => void) => (
    <VideoCard
      key={video.id}
      video={enrichVideo(video)}
      onSelect={onSelectOverride ?? onSelectVideo}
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
  );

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
                  {isPlaylistsTab
                    ? `${creatorPlaylists.length} creator playlist${creatorPlaylists.length === 1 ? "" : "s"} · ${aiPlaylistsLocal.length} AI playlist${aiPlaylistsLocal.length === 1 ? "" : "s"}`
                    : `${watchedCount} / ${videos.length} watched on loaded videos`}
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
              className={`chip-button ${currentTab === t.id ? "chip-active" : ""}`}
              onClick={() => onChangeTab(t.id)}
            >
              {t.label}
            </button>
          ))}

          {!isPlaylistsTab && (
            <>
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
              <button
                type="button"
                className={`ghost-toolbar-btn ai-filter-chip ${hideAiVideos ? "chip-active" : ""}`}
                onClick={onToggleHideAi}
              >
                <ShieldBan size={13} />
                <span>
                  {hideAiVideos
                    ? aiHiddenCount > 0
                      ? `No AI (${aiHiddenCount})`
                      : "No AI"
                    : "Show AI"}
                </span>
              </button>
            </>
          )}
        </ScrollableBar>

        {!activeCreatorPlaylist && !activeAiPlaylist && (
          <input
            className="filter-input"
            placeholder={isPlaylistsTab ? "Search playlists..." : "Search within channel..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </div>

      {isPlaylistsTab ? (
        activeCreatorPlaylist ? (
          <div className="channel-playlist-detail">
            <div className="channel-playlist-detail-header">
              <button
                type="button"
                className="ghost-toolbar-btn player-back-btn"
                onClick={() => setActiveCreatorPlaylist(null)}
              >
                <ArrowLeft size={14} />
                <span>Back to Playlists</span>
              </button>
              <div>
                <h2>{activeCreatorPlaylist.title}</h2>
                <span className="muted-text">
                  {[activeCreatorPlaylist.videoCountText, activeCreatorPlaylist.updatedText]
                    .filter(Boolean)
                    .join(" • ")}
                </span>
              </div>
              {creatorPlaylistVideos.length > 0 && (
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  onClick={() => playCreatorPlaylistAt(0)}
                >
                  <Play size={13} />
                  <span>Play All</span>
                </button>
              )}
            </div>

            {creatorPlaylistLoading ? (
              <div className="empty-state-card">Loading playlist videos…</div>
            ) : creatorPlaylistVideos.length === 0 ? (
              <div className="empty-state-card">No playable videos found in this playlist.</div>
            ) : (
              <div className="video-grid">
                {creatorPlaylistVideos.map((v, idx) =>
                  renderVideoCard(v, () => playCreatorPlaylistAt(idx)),
                )}
              </div>
            )}
          </div>
        ) : activeAiPlaylist ? (
          <div className="channel-playlist-detail">
            <div className="channel-playlist-detail-header">
              <button
                type="button"
                className="ghost-toolbar-btn player-back-btn"
                onClick={() => setActiveAiPlaylist(null)}
              >
                <ArrowLeft size={14} />
                <span>Back to Playlists</span>
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2>
                  <Sparkles size={16} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                  {activeAiPlaylist.title}
                </h2>
                <span className="muted-text">{activeAiPlaylist.description}</span>
              </div>
              {activeAiPlaylist.items.length > 0 && (
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  onClick={() => playAiPlaylistAt(activeAiPlaylist, 0)}
                >
                  <Play size={13} />
                  <span>Play All</span>
                </button>
              )}
              <button
                type="button"
                className="ghost-toolbar-btn settings-danger-btn"
                onClick={() => void handleDeleteAiPlaylist(activeAiPlaylist.id)}
              >
                <Trash2 size={13} />
                <span>Delete</span>
              </button>
            </div>

            <div className="cached-video-list">
              {activeAiPlaylist.items.map((entry, idx) => (
                <article key={entry.video.id} className="cached-video-row">
                  <div
                    className="cached-video-thumb-wrap"
                    role="button"
                    tabIndex={0}
                    onClick={() => playAiPlaylistAt(activeAiPlaylist, idx)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        playAiPlaylistAt(activeAiPlaylist, idx);
                      }
                    }}
                  >
                    {entry.video.thumbnailUrl ? (
                      <img
                        src={entry.video.thumbnailUrl}
                        alt={entry.video.title}
                        className="cached-video-thumb"
                        loading="lazy"
                      />
                    ) : (
                      <div className="cached-video-thumb video-thumb-placeholder" />
                    )}
                    <span className="playlist-index-badge">#{idx + 1}</span>
                    {entry.video.durationText && (
                      <span className="video-duration">{entry.video.durationText}</span>
                    )}
                  </div>

                  <div className="cached-video-info">
                    <div className="cached-video-title-row">
                      <h3>{entry.video.title}</h3>
                    </div>
                    <div className="cached-video-meta">
                      {entry.video.viewCountText && <span>{entry.video.viewCountText}</span>}
                      {entry.video.publishedText && <span>{entry.video.publishedText}</span>}
                    </div>
                    <div className="cached-ai-reason">
                      <Sparkles size={12} />
                      <span>9router: {entry.reason}</span>
                    </div>
                  </div>

                  <div className="cached-video-actions">
                    <button
                      type="button"
                      className="primary-btn compact-btn"
                      onClick={() => playAiPlaylistAt(activeAiPlaylist, idx)}
                    >
                      <Play size={13} />
                      <span>Play</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : (
          <div className="channel-playlists-wrap">
            {/* AI Channel Playlists */}
            <section className="channel-pl-section">
              <div className="channel-pl-section-head">
                <div>
                  <h2>
                    <Sparkles size={16} />
                    AI Channel Playlists
                  </h2>
                  <p className="muted-text" style={{ margin: 0 }}>
                    Let <strong>9router</strong> curate themed playlists from{" "}
                    {channel?.title ?? "this channel"}&apos;s videos.
                  </p>
                </div>
              </div>

              <div className="ai-playlist-generator-bar">
                <input
                  className="filter-input ai-playlist-prompt-input"
                  placeholder="Optional goal (e.g. Best starting videos, deep-dive lore, short & funny)..."
                  value={aiPrompt}
                  disabled={aiGenerating}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleGenerateAiPlaylist();
                  }}
                />
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  disabled={aiGenerating || !channel}
                  onClick={() => void handleGenerateAiPlaylist()}
                >
                  <Sparkles size={14} className={aiGenerating ? "spin" : ""} />
                  <span>{aiGenerating ? "Curating…" : "Generate AI Playlist"}</span>
                </button>
              </div>

              {aiError && <div className="update-error-text">{aiError}</div>}

              {aiPlaylistsLocal.length > 0 && (
                <div className="playlist-grid">
                  {aiPlaylistsLocal.map((pl) => (
                    <article
                      key={pl.id}
                      className="playlist-card playlist-card-ai"
                      role="button"
                      tabIndex={0}
                      onClick={() => setActiveAiPlaylist(pl)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") setActiveAiPlaylist(pl);
                      }}
                    >
                      <div className="playlist-thumb-wrap">
                        {pl.items[0]?.video.thumbnailUrl ? (
                          <img
                            src={pl.items[0].video.thumbnailUrl}
                            alt={pl.title}
                            className="video-thumb"
                            loading="lazy"
                          />
                        ) : (
                          <div className="video-thumb video-thumb-placeholder" />
                        )}
                        <span className="playlist-ai-badge">
                          <Sparkles size={11} />
                          AI
                        </span>
                        <span className="playlist-count-overlay">
                          <ListVideo size={12} />
                          {pl.items.length} videos
                        </span>
                      </div>
                      <div className="playlist-card-body">
                        <div className="playlist-card-title-row">
                          <h3 className="video-title" title={pl.title}>
                            {pl.title}
                          </h3>
                          <button
                            type="button"
                            className="icon-button-xs"
                            title="Delete AI playlist"
                            aria-label={`Delete ${pl.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteAiPlaylist(pl.id);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        <p className="playlist-card-desc">{pl.description}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Creator Created Playlists */}
            <section className="channel-pl-section">
              <div className="channel-pl-section-head">
                <h2>
                  <ListVideo size={16} />
                  Created Playlists ({filteredCreatorPlaylists.length})
                </h2>
              </div>

              {loading && creatorPlaylists.length === 0 ? (
                <div className="empty-state-card">Loading creator playlists…</div>
              ) : filteredCreatorPlaylists.length === 0 ? (
                <div className="empty-state-card">
                  {creatorPlaylists.length === 0
                    ? "This channel has no public playlists yet."
                    : "No playlists match your search."}
                </div>
              ) : (
                <>
                  <div className="playlist-grid">
                    {filteredCreatorPlaylists.map((pl) => (
                      <article
                        key={pl.id}
                        className="playlist-card"
                        role="button"
                        tabIndex={0}
                        onClick={() => void openCreatorPlaylist(pl)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") void openCreatorPlaylist(pl);
                        }}
                      >
                        <div className="playlist-thumb-wrap">
                          {pl.thumbnailUrl ? (
                            <img
                              src={pl.thumbnailUrl}
                              alt={pl.title}
                              className="video-thumb"
                              loading="lazy"
                            />
                          ) : (
                            <div className="video-thumb video-thumb-placeholder" />
                          )}
                          <span className="playlist-count-overlay">
                            <ListVideo size={12} />
                            {pl.videoCountText ?? "Playlist"}
                          </span>
                        </div>
                        <div className="playlist-card-body">
                          <h3 className="video-title" title={pl.title}>
                            {pl.title}
                          </h3>
                          <div className="video-meta">
                            {[pl.videoCountText, pl.updatedText].filter(Boolean).join(" • ") ||
                              "View full playlist"}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>

                  <InfiniteScrollSentinel
                    hasMore={Boolean(page?.continuation)}
                    loading={loadingMore}
                    onLoadMore={onLoadMore}
                    label="Load more playlists"
                  />
                </>
              )}
            </section>
          </div>
        )
      ) : loading && videos.length === 0 ? (
        <div className="empty-state-card">Loading channel videos...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state-card">No videos match the current filter.</div>
      ) : (
        <>
          <div className="video-grid">{filtered.map((v) => renderVideoCard(v))}</div>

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
