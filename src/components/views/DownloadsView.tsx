import { useMemo, useState } from "react";
import {
  Clock,
  HardDrive,
  Play,
  RefreshCw,
  RotateCw,
  Settings,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { CachedVideoEntry, SmartCacheStatus, VideoSummary } from "../../types/app";
import { ScrollableBar } from "../ui/ScrollableBar";

type DownloadFilter = "all" | "ready" | "ai" | "downloading" | "failed";

interface DownloadsViewProps {
  smartCacheStatus: SmartCacheStatus | null;
  runningSmartDownload: boolean;
  smartDownloadMessage: string | null;
  onRefresh: () => void;
  onRunSmartDownload: () => void;
  onRetryVideo: (video: VideoSummary) => void;
  onDeleteCachedVideo: (videoId: string) => void;
  onClearCachedVideos: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onOpenSettings: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function entryToVideoSummary(entry: CachedVideoEntry): VideoSummary {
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

export function DownloadsView({
  smartCacheStatus,
  runningSmartDownload,
  smartDownloadMessage,
  onRefresh,
  onRunSmartDownload,
  onRetryVideo,
  onDeleteCachedVideo,
  onClearCachedVideos,
  onSelectVideo,
  onOpenChannel,
  onOpenSettings,
}: DownloadsViewProps) {
  const [filter, setFilter] = useState<DownloadFilter>("all");
  const [query, setQuery] = useState("");

  const items = smartCacheStatus?.items ?? [];
  const usedBytes = smartCacheStatus?.totalBytes ?? 0;
  const maxBytes = smartCacheStatus?.maxBytes ?? 2048 * 1024 * 1024;
  const usagePct = maxBytes > 0 ? Math.min(100, Math.round((usedBytes / maxBytes) * 100)) : 0;

  const counts = useMemo(() => {
    let ready = 0;
    let ai = 0;
    let downloading = 0;
    let failed = 0;
    for (const item of items) {
      if (item.status === "ready") ready += 1;
      if (item.aiSelected) ai += 1;
      if (item.status === "downloading" || item.status === "queued") downloading += 1;
      if (item.status === "failed") failed += 1;
    }
    return { all: items.length, ready, ai, downloading, failed };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "ready" && item.status !== "ready") return false;
      if (filter === "ai" && !item.aiSelected) return false;
      if (filter === "downloading" && item.status !== "downloading" && item.status !== "queued") {
        return false;
      }
      if (filter === "failed" && item.status !== "failed") return false;
      if (q) {
        const hay = `${item.title} ${item.channelTitle ?? ""} ${item.aiReason ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, query]);

  return (
    <div className="content-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>
            <HardDrive size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
            Smart Downloads
          </h1>
          <span className="pill-muted mono">
            {smartCacheStatus?.readyCount ?? 0} ready · {formatBytes(usedBytes)} /{" "}
            {formatBytes(maxBytes)}
          </span>
        </div>

        <div className="smart-cache-summary-actions">
          <button type="button" className="ghost-toolbar-btn" onClick={onOpenSettings}>
            <Settings size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
            Configure 9router
          </button>
          <button type="button" className="ghost-toolbar-btn" onClick={onRefresh}>
            <RefreshCw size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
            Refresh
          </button>
          <button
            type="button"
            className="primary-btn compact-btn"
            disabled={runningSmartDownload}
            onClick={onRunSmartDownload}
          >
            <Sparkles size={14} className={runningSmartDownload ? "spin" : ""} />
            <span>{runningSmartDownload ? "Selecting…" : "Run AI Smart Download"}</span>
          </button>
          {items.length > 0 && (
            <button
              type="button"
              className="ghost-toolbar-btn settings-danger-btn"
              onClick={onClearCachedVideos}
            >
              <Trash2 size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
              Clear All
            </button>
          )}
        </div>
      </div>

      <div className="smart-cache-panel">
        <div className="smart-cache-summary-card">
          <div className="smart-cache-summary-top">
            <p className="muted-text" style={{ margin: 0 }}>
              {smartCacheStatus?.config.enabled
                ? `AI 9router auto-caching enabled (${smartCacheStatus.config.routerModel} · max ${smartCacheStatus.config.maxCachedVideos} videos · ${smartCacheStatus.config.maxQuality})`
                : "AI 9router auto-caching is off — manual downloads still work anytime."}
              {smartCacheStatus?.ffmpegAvailable
                ? " · ffmpeg ready (720p/1080p muxing)"
                : " · progressive MP4 mode (install ffmpeg for 720p/1080p)"}
              {smartCacheStatus?.ytDlpAvailable
                ? " · yt-dlp fallback ready"
                : ""}
            </p>
            <span className="muted-text mono">{usagePct}% used</span>
          </div>

          <div className="smart-cache-storage-track">
            <div className="smart-cache-storage-fill" style={{ width: `${usagePct}%` }} />
          </div>

          {smartDownloadMessage && (
            <div className="smart-cache-status-msg">{smartDownloadMessage}</div>
          )}
        </div>

        <div className="channel-tabs-row">
          <ScrollableBar ariaLabel="Download filters">
            {(
              [
                ["all", `All (${counts.all})`],
                ["ready", `Ready (${counts.ready})`],
                ["ai", `AI 9router (${counts.ai})`],
                ["downloading", `Downloading (${counts.downloading})`],
                ["failed", `Failed (${counts.failed})`],
              ] as Array<[DownloadFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`chip-button ${filter === id ? "chip-active" : ""}`}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </ScrollableBar>

          <input
            className="filter-input"
            placeholder="Filter downloads..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {filteredItems.length === 0 ? (
          <div className="empty-state-card">
            <h2>
              {items.length === 0
                ? "No cached videos yet"
                : "No downloads match the current filter"}
            </h2>
            <p className="muted-text">
              {items.length === 0 ? (
                <>
                  Click <strong>Configure 9router</strong> to connect your AI endpoint and run{" "}
                  <strong>Run AI Smart Download</strong>, or click{" "}
                  <strong>Download to Local Cache</strong> in any video card&apos;s menu.
                </>
              ) : (
                "Try switching tabs or clearing your filter text."
              )}
            </p>
          </div>
        ) : (
          <div className="cached-video-list">
            {filteredItems.map((item) => {
              const isReady = item.status === "ready";
              const isDownloading = item.status === "downloading" || item.status === "queued";
              const isFailed = item.status === "failed";
              const videoObj = entryToVideoSummary(item);

              return (
                <article key={item.videoId} className="cached-video-row">
                  <div
                    className="cached-video-thumb-wrap"
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectVideo(videoObj)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        onSelectVideo(videoObj);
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
                        {isReady
                          ? "Ready"
                          : item.status === "downloading"
                            ? `Downloading ${item.progressPercent}%`
                            : isFailed
                              ? "Failed"
                              : "Queued"}
                      </span>
                    </div>

                    <div className="cached-video-meta">
                      {item.channelTitle &&
                        (item.channelId ? (
                          <button
                            type="button"
                            className="video-channel-btn"
                            onClick={() => onOpenChannel(item.channelId!)}
                          >
                            {item.channelTitle}
                          </button>
                        ) : (
                          <span>{item.channelTitle}</span>
                        ))}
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

                    {isFailed && item.errorMessage && (
                      <div className="update-error-text">{item.errorMessage}</div>
                    )}
                  </div>

                  <div className="cached-video-actions">
                    <button
                      type="button"
                      className={isReady ? "primary-btn compact-btn" : "ghost-toolbar-btn"}
                      onClick={() => onSelectVideo(videoObj)}
                    >
                      <Play size={13} />
                      <span>{isReady ? "Play Offline" : "Watch Online"}</span>
                    </button>
                    {isFailed && (
                      <button
                        type="button"
                        className="icon-button"
                        title="Retry download"
                        aria-label={`Retry ${item.title}`}
                        onClick={() => onRetryVideo(videoObj)}
                      >
                        <RotateCw size={15} />
                      </button>
                    )}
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
    </div>
  );
}
