import { memo, useEffect, useRef, useState } from "react";
import {
  Ban,
  Bookmark,
  Check,
  Eye,
  EyeOff,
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
  onRemove,
  hoverPreviewEnabled = true,
  layout = "grid",
}: VideoCardProps) {
  const prefetchTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const hoverTokenRef = useRef(0);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const thumbImgRef = useRef<HTMLImageElement | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [thumbLoaded, setThumbLoaded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const metaParts = [video.viewCountText, video.publishedText].filter(Boolean);
  const isWatched = video.percentWatched >= 85;
  const hasActions = Boolean(
    onToggleWantToWatch || onMuteTopic || onToggleWatched || onReportAi || onRemove,
  );

  // Sync loaded state when thumbnail URL changes, including already-cached/data-URL images.
  useEffect(() => {
    const img = thumbImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setThumbLoaded(true);
    } else {
      setThumbLoaded(false);
    }
  }, [video.thumbnailUrl]);

  // Global single-slot coordinator: only one preview ever plays at once,
  // and scrolling immediately clears it for smooth scrolling.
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

  const channelInitial = (video.channelTitle ?? "Y").slice(0, 1).toUpperCase();

  return (
    <article
      className={`video-card ${layout === "list" ? "video-card-list" : ""} ${
        menuOpen ? "video-card-menu-open" : ""
      }`}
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
      aria-label={[video.title, video.channelTitle, video.durationText].filter(Boolean).join(", ")}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          stopPreview();
          onSelect?.(video);
        }
      }}
    >
      <div className="video-card-media">
        {!thumbLoaded && <div className="video-thumb-skeleton" aria-hidden="true" />}

        {video.thumbnailUrl ? (
          <img
            ref={thumbImgRef}
            className={`video-thumb ${thumbLoaded ? "video-thumb-loaded" : ""}`}
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            decoding="async"
            onLoad={() => setThumbLoaded(true)}
            onError={() => setThumbLoaded(true)}
          />
        ) : (
          <div className="video-thumb video-thumb-placeholder video-thumb-loaded" />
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

        {/* Top-left: white pill with channel avatar + name */}
        {!previewReady && video.channelTitle && (
          <button
            type="button"
            className="video-channel-pill"
            title={video.channelTitle}
            onClick={(e) => {
              if (video.channelId && onOpenChannel) {
                e.stopPropagation();
                onOpenChannel(video.channelId);
              }
            }}
          >
            {video.channelAvatarUrl ? (
              <img
                className="video-channel-pill-avatar"
                src={video.channelAvatarUrl}
                alt=""
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span className="video-channel-pill-avatar video-channel-pill-fallback">
                {channelInitial}
              </span>
            )}
            <span className="video-channel-pill-name">{video.channelTitle}</span>
          </button>
        )}

        {/* Top-right: compact status + translucent duration badge */}
        {!previewReady && (
          <div className="video-top-right">
            {isWatched && (
              <span className="video-mini-status video-mini-watched" title="Watched">
                <Check size={10} strokeWidth={2.8} />
              </span>
            )}
            {isWantToWatch && !isWatched && (
              <span className="video-mini-status video-mini-saved" title="Saved to Watch later">
                <Bookmark size={10} fill="currentColor" />
              </span>
            )}
            {video.isAiGenerated && (
              <span
                className="video-ai-badge-inline"
                title={`AI Generated${video.aiScore ? ` (${video.aiScore}%)` : ""}${
                  video.aiReasons ? ` — ${video.aiReasons}` : ""
                }`}
              >
                AI
              </span>
            )}
            {video.isLive ? (
              <span className="video-duration-pill video-duration-live">
                <Radio size={10} />
                LIVE
              </span>
            ) : (
              video.durationText && <span className="video-duration-pill">{video.durationText}</span>
            )}
          </div>
        )}

        {/* Bottom: frosted dark translucent strip with 1-line title + views & age */}
        <div className={`video-card-scrim ${previewReady ? "video-card-scrim-hidden" : ""}`}>
          <h3 className="video-card-title" title={video.title}>
            {video.title}
          </h3>
          {metaParts.length > 0 && (
            <div className="video-card-meta">{metaParts.join(" · ")}</div>
          )}
        </div>

        {video.percentWatched > 0 && (
          <div className="video-progress-track" title={`${video.percentWatched}% watched`}>
            <div
              className="video-progress-fill"
              style={{ width: `${Math.min(100, video.percentWatched)}%` }}
            />
          </div>
        )}
      </div>

      {/* Action menu trigger lives outside overflow:hidden media container so dropdown never clips */}
      {hasActions && (
        <div
          ref={menuWrapRef}
          className="video-menu-wrap video-card-menu-float"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={`video-menu-trigger video-menu-trigger-overlay ${
              menuOpen ? "video-menu-trigger-open" : ""
            }`}
            aria-label="More actions"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="More actions"
            onClick={() => {
              stopPreview();
              setMenuOpen((v) => !v);
            }}
          >
            <MoreVertical size={15} />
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
    </article>
  );
});
