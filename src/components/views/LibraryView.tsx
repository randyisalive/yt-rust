import { Bookmark, Clock, HardDrive, Heart, Play, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { CachedVideoEntry, FeedResponse, SmartCacheStatus, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { ScrollableBar } from "../ui/ScrollableBar";

export type LibraryTab = "WTW" | "CACHE" | "WL" | "LL";

interface LibraryViewProps {
  activePlaylist: LibraryTab;
  onChangePlaylist: (id: LibraryTab) => void;
  feed: FeedResponse | null;
  wantToWatchVideos: VideoSummary[];
  wantToWatchIds: Set<string>;
  smartCacheStatus: SmartCacheStatus | null;
  runningSmartDownload: boolean;
  smartDownloadMessage: string | null;
  onRunSmartDownload: () => void;
  onDeleteCachedVideo: (videoId: string) => void;
  onClearCachedVideos: () => void;
  cachedVideoIds: Set<string>;
  downloadingVideoIds: Set<string>;
  onCacheVideo: (video: VideoSummary) => void;
  loading: boolean;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onPlayPlaylist?: (
    playlist: {
      id: string;
      title: string;
      source: "library";
      items: VideoSummary[];
      reasons?: Record<string, string>;
    },
    startIndex: number,
  ) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  hoverPreviewEnabled: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cachedEntryToVideoSummary(entry: CachedVideoEntry): VideoSummary {
  return {
    id: entry.videoId,
    channelId: entry.channelId,
    channelTitle: entry.channelTitle,
    channelAvatarUrl: null,
    title: entry.title,
    thumbnailUrl: entry.thumbnailUrl,
    durationSeconds: entry.durationSeconds,
    durationText: entry.durationText,
    viewCountText: entry.viewCountText,
    publishedText: entry.publishedText,
    isLive: false,
    isShort: false,
    percentWatched: 0,
    updatedAt: entry.completedAt ?? entry.createdAt,
  };
}

export function LibraryView({
  activePlaylist,
  onChangePlaylist,
  feed,
  wantToWatchVideos,
  wantToWatchIds,
  smartCacheStatus,
  runningSmartDownload,
  smartDownloadMessage,
  onRunSmartDownload,
  onDeleteCachedVideo,
  onClearCachedVideos,
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  loading,
  onRefresh,
  onSelectVideo,
  onPlayPlaylist,
  onOpenChannel,
  onToggleWantToWatch,
  onReportAi,
  onMuteTopic,
  hoverPreviewEnabled,
}: LibraryViewProps) {
  const videos = activePlaylist === "WTW" ? wantToWatchVideos : (feed?.videos ?? []);
  const cacheItems = smartCacheStatus?.items ?? [];
  const usedBytes = smartCacheStatus?.totalBytes ?? 0;
  const maxBytes = smartCacheStatus?.maxBytes ?? 2048 * 1024 * 1024;
  const usagePct = maxBytes > 0 ? Math.min(100, Math.round((usedBytes / maxBytes) * 100)) : 0;

  const playlistLabel =
    activePlaylist === "WTW"
      ? "Want to Watch"
      : activePlaylist === "CACHE"
        ? "Smart Downloads"
        : activePlaylist === "WL"
          ? "Watch Later"
          : "Liked Videos";

  const playLibraryAt = (index: number) => {
    const items =
      activePlaylist === "CACHE" ? cacheItems.map(cachedEntryToVideoSummary) : videos;
    if (items.length === 0) return;
    if (onPlayPlaylist) {
      const reasons: Record<string, string> = {};
      if (activePlaylist === "CACHE") {
        for (const item of cacheItems) {
          if (item.aiSelected && item.aiReason) reasons[item.videoId] = item.aiReason;
        }
      }
      onPlayPlaylist(
        {
          id: `library:${activePlaylist}`,
          title: playlistLabel,
          source: "library",
          items,
          reasons: Object.keys(reasons).length > 0 ? reasons : undefined,
        },
        index,
      );
    } else {
      onSelectVideo(items[index]);
    }
  };

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Library</h1>
        </div>

        <div className="feed-toolbar-actions">
          {(activePlaylist === "CACHE" ? cacheItems.length > 0 : videos.length > 0) && (
            <button
              type="button"
              className="ghost-toolbar-btn player-back-btn"
              onClick={() => playLibraryAt(0)}
            >
              <Play size={14} />
              <span>Play All</span>
            </button>
          )}
          <button className="primary-btn compact-btn" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <ScrollableBar ariaLabel="Library playlists">
        <button
          type="button"
          className={`chip-button ${activePlaylist === "WTW" ? "chip-active" : ""}`}
          onClick={() => onChangePlaylist("WTW")}
        >
          <Bookmark size={14} fill={activePlaylist === "WTW" ? "currentColor" : "none"} />
          <span>Want to Watch ({wantToWatchVideos.length})</span>
        </button>
        <button
          type="button"
          className={`chip-button ${activePlaylist === "CACHE" ? "chip-active" : ""}`}
          onClick={() => onChangePlaylist("CACHE")}
        >
          <HardDrive size={14} />
          <span>Smart Downloads ({smartCacheStatus?.readyCount ?? 0})</span>
        </button>
        <button
          type="button"
          className={`chip-button ${activePlaylist === "WL" ? "chip-active" : ""}`}
          onClick={() => onChangePlaylist("WL")}
        >
          <Clock size={14} />
          <span>Watch Later</span>
        </button>
        <button
          type="button"
          className={`chip-button ${activePlaylist === "LL" ? "chip-active" : ""}`}
          onClick={() => onChangePlaylist("LL")}
        >
          <Heart size={14} />
          <span>Liked Videos</span>
        </button>
      </ScrollableBar>

      {activePlaylist === "CACHE" ? (
        <div className="smart-cache-panel">
          <div className="smart-cache-summary-card">
            <div className="smart-cache-summary-top">
              <div>
                <h2>
                  <HardDrive size={16} />
                  Smart Downloads
                </h2>
                <p className="muted-text">
                  {smartCacheStatus?.readyCount ?? 0} ready ·{" "}
                  {smartCacheStatus?.downloadingCount ?? 0} downloading ·{" "}
                  {formatBytes(usedBytes)} / {formatBytes(maxBytes)} used
                  {smartCacheStatus?.ffmpegAvailable
                    ? " · ffmpeg ready (720p/1080p)"
                    : " · progressive MP4 mode (install ffmpeg for 720p/1080p)"}
                </p>
              </div>
              <div className="smart-cache-summary-actions">
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  disabled={runningSmartDownload}
                  onClick={onRunSmartDownload}
                >
                  <Sparkles size={13} className={runningSmartDownload ? "spin" : ""} />
                  <span>{runningSmartDownload ? "Selecting…" : "Run AI Smart Download"}</span>
                </button>
                {cacheItems.length > 0 && (
                  <button
                    type="button"
                    className="ghost-toolbar-btn settings-danger-btn"
                    onClick={onClearCachedVideos}
                  >
                    <Trash2 size={13} />
                    <span>Clear All</span>
                  </button>
                )}
              </div>
            </div>

            <div className="smart-cache-storage-track">
              <div className="smart-cache-storage-fill" style={{ width: `${usagePct}%` }} />
            </div>

            {smartDownloadMessage && (
              <div className="smart-cache-status-msg">{smartDownloadMessage}</div>
            )}
          </div>

          {cacheItems.length === 0 ? (
            <div className="empty-state-card">
              <h2>No cached videos yet</h2>
              <p className="muted-text">
                Configure your AI 9router endpoint in <strong>Settings → Smart Video Cache</strong>{" "}
                and click <strong>Run AI Smart Download</strong>, or use{" "}
                <strong>Download to Local Cache</strong> on any video card.
              </p>
            </div>
          ) : (
            <div className="cached-video-list">
              {cacheItems.map((item, idx) => {
                const isReady = item.status === "ready";
                const isDownloading = item.status === "downloading" || item.status === "queued";
                return (
                  <article key={item.videoId} className="cached-video-row">
                    <div
                      className="cached-video-thumb-wrap"
                      role="button"
                      tabIndex={0}
                      onClick={() => playLibraryAt(idx)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          playLibraryAt(idx);
                        }
                      }}
                    >
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="cached-video-thumb"
                          loading="lazy"
                        />
                      ) : (
                        <div className="cached-video-thumb video-thumb-placeholder" />
                      )}
                      {item.durationText && (
                        <span className="video-duration">{item.durationText}</span>
                      )}
                    </div>

                    <div className="cached-video-info">
                      <div className="cached-video-title-row">
                        <h3>{item.title}</h3>
                        <span className={`cached-status-pill cached-status-${item.status}`}>
                          {item.status === "ready"
                            ? "Ready"
                            : item.status === "downloading"
                              ? `Downloading ${item.progressPercent}%`
                              : item.status === "failed"
                                ? "Failed"
                                : "Queued"}
                        </span>
                      </div>

                      <div className="cached-video-meta">
                        {item.channelTitle && <span>{item.channelTitle}</span>}
                        {item.publishedText && (
                          <span className="video-uploaded-time">
                            <Clock size={11} />
                            {item.publishedText}
                          </span>
                        )}
                        {item.qualityLabel && (
                          <span className="updater-meta-badge">{item.qualityLabel}</span>
                        )}
                        {item.fileSizeBytes > 0 && (
                          <span className="mono">{formatBytes(item.fileSizeBytes)}</span>
                        )}
                      </div>

                      {item.aiSelected && item.aiReason && (
                        <div className="cached-ai-reason">
                          <Sparkles size={12} />
                          <span>9router: {item.aiReason}</span>
                        </div>
                      )}

                      {isDownloading && (
                        <div className="smart-cache-storage-track cached-item-progress">
                          <div
                            className="smart-cache-storage-fill"
                            style={{ width: `${Math.max(4, item.progressPercent)}%` }}
                          />
                        </div>
                      )}

                      {item.status === "failed" && item.errorMessage && (
                        <div className="update-error-text">{item.errorMessage}</div>
                      )}
                    </div>

                    <div className="cached-video-actions">
                      <button
                        type="button"
                        className={isReady ? "primary-btn compact-btn" : "ghost-toolbar-btn"}
                        onClick={() => playLibraryAt(idx)}
                      >
                        <Play size={13} />
                        <span>{isReady ? "Play Offline" : "Watch Online"}</span>
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        title="Delete cached video"
                        aria-label={`Delete ${item.title}`}
                        onClick={() => onDeleteCachedVideo(item.videoId)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : videos.length === 0 ? (
        <div className="empty-state-card">
          <h2>
            {loading
              ? "Loading playlist..."
              : activePlaylist === "WTW"
                ? "No videos tagged Want to Watch yet"
                : "No videos in this playlist yet"}
          </h2>
          {activePlaylist === "WTW" && (
            <p className="muted-text">
              Click the bookmark icon on any video card or inside the player to save it here.
            </p>
          )}
        </div>
      ) : (
        <div className="video-grid">
          {videos.map((video, idx) => (
            <VideoCard
              key={video.id}
              video={video}
              isWantToWatch={wantToWatchIds.has(video.id)}
              onToggleWantToWatch={onToggleWantToWatch}
              isCached={cachedVideoIds.has(video.id)}
              isDownloading={downloadingVideoIds.has(video.id)}
              onCacheVideo={onCacheVideo}
              onDeleteCachedVideo={onDeleteCachedVideo}
              onSelect={() => playLibraryAt(idx)}
              onOpenChannel={onOpenChannel}
              onReportAi={onReportAi}
              onMuteTopic={onMuteTopic}
              hoverPreviewEnabled={hoverPreviewEnabled}
            />
          ))}
        </div>
      )}
    </div>
  );
}
