import { memo, useEffect, useRef, useState } from "react";
import {
  Ban,
  Bookmark,
  Check,
  Clock,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  MoreVertical,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  canHoverPreview,
  setActiveHoverPreview,
  subscribeHoverPreview,
} from "../../lib/hoverPreview";
import { getPreviewStreamUrl, prefetchVideo } from "../../lib/ipc";
import type { VideoSummary } from "../../types/app";

interface VideoCardProps {
  video: VideoSummary;
  onSelect?: (video: VideoSummary) => void;
  onOpenChannel?: (channelId: string) => void;
  onToggleWatched?: (video: VideoSummary, watched: boolean) => void;
  onReportAi?: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic?: (video: VideoSummary) => void;
  isWantToWatch?: boolean;
  onToggleWantToWatch?: (video: VideoSummary, want: boolean) => void;
  isCached?: boolean;
  isDownloading?: boolean;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
  onRemove?: (video: VideoSummary) => void;
  hoverPreviewEnabled?: boolean;
  layout?: "grid" | "list";
}

export const VideoCard = memo(function VideoCard({
  video,
  onSelect,
  onOpenChannel,
  onToggleWatched,
  onReportAi,
  onMuteTopic,
  isWantToWatch = false,
  onToggleWantToWatch,
  isCached = false,
  isDownloading = false,
  onCacheVideo,
  onDeleteCachedVideo,
  onRemove,
  hoverPreviewEnabled = true,
  layout = "grid",
}: VideoCardProps) {
  const prefetchTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const hoverTokenRef = useRef(0);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const isWatched = video.percentWatched >= 85;
  const hasActions = Boolean(
    onToggleWantToWatch ||
      onCacheVideo ||
      onDeleteCachedVideo ||
      onMuteTopic ||
      onToggleWatched ||
      onReportAi ||
      onRemove,
  );

  // Global single-slot coordinator: only one preview ever plays at once,
  // and scrolling immediately clears it for 120fps scrolling.
  useEffect(() => {
    return subscribeHoverPreview((activeId) => {
      if (activeId !== video.id) {
        hoverTokenRef.current += 1;
        setPreviewSrc(null);
        setPreviewReady(false);
      }
    });
  }, [video.id]);

  // Close the labeled action menu on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // Clean up timers on unmount.
  useEffect(() => {
    return () => {
      hoverTokenRef.current += 1;
      if (prefetchTimerRef.current !== null) window.clearTimeout(prefetchTimerRef.current);
      if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
    };
  }, []);

  const stopPreview = () => {
    hoverTokenRef.current += 1;
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.pause();
    }
    if (previewSrc !== null) {
      setPreviewSrc(null);
      setPreviewReady(false);
      setActiveHoverPreview(null);
    }
  };

  const handleMouseEnter = () => {
    if (menuOpen) return;
    const token = ++hoverTokenRef.current;

    prefetchTimerRef.current = window.setTimeout(() => {
      void prefetchVideo(video.id);
    }, 160);

    if (hoverPreviewEnabled && canHoverPreview()) {
      previewTimerRef.current = window.setTimeout(() => {
        void getPreviewStreamUrl(video.id).then((url) => {
          if (!url || hoverTokenRef.current !== token) return;
          setActiveHoverPreview(video.id);
          setPreviewReady(false);
          setPreviewSrc(url);
        });
      }, 420);
    }
  };

  return (
    <article
      className={`video-card ${layout === "list" ? "video-card-list" : ""} ${menuOpen ? "video-card-menu-open" : ""}`}
      onClick={() => {
        if (menuOpen) {
          setMenuOpen(false);
          return;
        }
        stopPreview();
        onSelect?.(video);
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={stopPreview}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          stopPreview();
          onSelect?.(video);
        }
      }}
    >
      <div className="video-thumb-wrap">
        {video.thumbnailUrl ? (
          <img
            className="video-thumb"
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="video-thumb video-thumb-placeholder" />
        )}

        {previewSrc && (
          <video
            ref={videoPreviewRef}
            className={`video-hover-preview ${previewReady ? "video-hover-preview-ready" : ""}`}
            src={previewSrc}
            muted
            autoPlay
            loop
            playsInline
            controls={false}
            disablePictureInPicture
            preload="auto"
            aria-hidden="true"
            onPlaying={() => setPreviewReady(true)}
            onError={() => {
              setPreviewSrc(null);
              setPreviewReady(false);
            }}
          />
        )}

        {isWatched && !previewReady && (
          <span className="video-watched-badge" title="Watched">
            <Check size={11} />
            Watched
          </span>
        )}

        {isWantToWatch && !isWatched && !previewReady && (
          <span className="video-saved-badge" title="Tagged Want to Watch">
            <Bookmark size={10} fill="currentColor" />
            Saved
          </span>
        )}

        {(isCached || isDownloading) && !previewReady && (
          <span
            className={`video-cached-badge ${isDownloading ? "video-cached-badge-loading" : ""}`}
            title={isDownloading ? "Caching video for offline playback" : "Cached locally for offline playback"}
          >
            <HardDrive size={10} />
            {isDownloading ? "Caching…" : "Cached"}
          </span>
        )}

        {video.isAiGenerated && !previewReady && (
          <span
            className="video-ai-badge"
            title={`AI Generated${video.aiScore ? ` (${video.aiScore}%)` : ""}${video.aiReasons ? ` — ${video.aiReasons}` : ""}`}
          >
            AI{video.aiScore && video.aiScore < 100 ? ` ${video.aiScore}%` : ""}
          </span>
        )}

        {!previewReady &&
          (video.isLive ? (
            <span className="video-duration video-duration-live">
              <Radio size={11} />
              LIVE
            </span>
          ) : (
            video.durationText && <span className="video-duration">{video.durationText}</span>
          ))}

        {video.percentWatched > 0 && (
          <div className="video-progress-track" title={`${video.percentWatched}% watched`}>
            <div
              className="video-progress-fill"
              style={{ width: `${Math.min(100, video.percentWatched)}%` }}
            />
          </div>
        )}
      </div>

      <div className="video-info">
        {layout === "grid" &&
          (video.channelAvatarUrl ? (
            <img
              className="video-avatar"
              src={video.channelAvatarUrl}
              alt={video.channelTitle ?? "Channel"}
              loading="lazy"
              decoding="async"
              onClick={(e) => {
                if (video.channelId && onOpenChannel) {
                  e.stopPropagation();
                  onOpenChannel(video.channelId);
                }
              }}
            />
          ) : (
            <div className="video-avatar video-avatar-fallback">
              {(video.channelTitle ?? "Y").slice(0, 1).toUpperCase()}
            </div>
          ))}

        <div className="video-text">
          <h3 className="video-title" title={video.title}>
            {video.title}
          </h3>
          {video.channelTitle && (
            <button
              className="video-channel-btn"
              onClick={(e) => {
                if (video.channelId && onOpenChannel) {
                  e.stopPropagation();
                  onOpenChannel(video.channelId);
                }
              }}
            >
              {video.channelTitle}
            </button>
          )}
          {(video.viewCountText || video.publishedText) && (
            <div className="video-meta">
              {video.viewCountText && <span className="video-views">{video.viewCountText}</span>}
              {video.viewCountText && video.publishedText && (
                <span className="video-meta-sep" aria-hidden="true">
                  •
                </span>
              )}
              {video.publishedText && (
                <span
                  className="video-uploaded-time"
                  title={`Uploaded ${video.publishedText}`}
                >
                  <Clock size={11} aria-hidden="true" />
                  <span>{video.publishedText}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {hasActions && (
          <div
            ref={menuWrapRef}
            className="video-menu-wrap"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className={`video-menu-trigger ${menuOpen ? "video-menu-trigger-open" : ""}`}
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title="More actions"
              onClick={() => {
                stopPreview();
                setMenuOpen((v) => !v);
              }}
            >
              <MoreVertical size={16} />
            </button>

            {menuOpen && (
              <div className="video-action-menu" role="menu">
                {onToggleWantToWatch && (
                  <button
                    type="button"
                    role="menuitem"
                    className={`video-action-item ${isWantToWatch ? "text-saved" : ""}`}
                    onClick={() => {
                      setMenuOpen(false);
                      onToggleWantToWatch(video, !isWantToWatch);
                    }}
                  >
                    <Bookmark size={14} fill={isWantToWatch ? "currentColor" : "none"} />
                    <span>
                      {isWantToWatch ? "Remove from Want to Watch" : "Save to Want to Watch"}
                    </span>
                  </button>
                )}

                {isCached && onDeleteCachedVideo ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="video-action-item text-green"
                    onClick={() => {
                      setMenuOpen(false);
                      onDeleteCachedVideo(video.id);
                    }}
                  >
                    <HardDrive size={14} />
                    <span>Remove from Local Cache</span>
                  </button>
                ) : (
                  onCacheVideo &&
                  !video.isLive && (
                    <button
                      type="button"
                      role="menuitem"
                      className="video-action-item"
                      disabled={isDownloading}
                      onClick={() => {
                        setMenuOpen(false);
                        onCacheVideo(video);
                      }}
                    >
                      <Download size={14} />
                      <span>
                        {isDownloading ? "Downloading to cache…" : "Download to Local Cache"}
                      </span>
                    </button>
                  )
                )}

                {onToggleWatched && (
                  <button
                    type="button"
                    role="menuitem"
                    className="video-action-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onToggleWatched(video, !isWatched);
                    }}
                  >
                    {isWatched ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{isWatched ? "Mark as unwatched" : "Mark as watched"}</span>
                  </button>
                )}

                {onMuteTopic && (
                  <button
                    type="button"
                    role="menuitem"
                    className="video-action-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onMuteTopic(video);
                    }}
                  >
                    <Ban size={14} />
                    <span>Don&apos;t recommend this topic</span>
                  </button>
                )}

                {onReportAi && (
                  <button
                    type="button"
                    role="menuitem"
                    className={`video-action-item ${video.isAiGenerated ? "text-green" : "text-amber"}`}
                    onClick={() => {
                      setMenuOpen(false);
                      onReportAi(video, video.isAiGenerated ? -1 : 1);
                    }}
                  >
                    {video.isAiGenerated ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
                    <span>
                      {video.isAiGenerated ? "Mark as Not AI" : "Report as AI-generated"}
                    </span>
                  </button>
                )}

                {onRemove && (
                  <button
                    type="button"
                    role="menuitem"
                    className="video-action-item video-action-danger"
                    onClick={() => {
                      setMenuOpen(false);
                      onRemove(video);
                    }}
                  >
                    <Trash2 size={14} />
                    <span>Remove from history</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
});
