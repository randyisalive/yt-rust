import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Check, Eye, EyeOff, Radio, ShieldAlert, Trash2 } from "lucide-react";
import {
  canHoverPreview,
  setActiveHoverPreview,
  subscribeHoverPreview,
} from "../../lib/hoverPreview";
import { getProxyBaseUrl, isTauriRuntime, prefetchVideo } from "../../lib/ipc";
import type { VideoSummary } from "../../types/app";

interface VideoCardProps {
  video: VideoSummary;
  onSelect?: (video: VideoSummary) => void;
  onOpenChannel?: (channelId: string) => void;
  onToggleWatched?: (video: VideoSummary, watched: boolean) => void;
  onReportAi?: (video: VideoSummary, report: -1 | 0 | 1) => void;
  isWantToWatch?: boolean;
  onToggleWantToWatch?: (video: VideoSummary, want: boolean) => void;
  onRemove?: (video: VideoSummary) => void;
  hoverPreviewEnabled?: boolean;
  layout?: "grid" | "list";
}

export function VideoCard({
  video,
  onSelect,
  onOpenChannel,
  onToggleWatched,
  onReportAi,
  isWantToWatch = false,
  onToggleWantToWatch,
  onRemove,
  hoverPreviewEnabled = true,
  layout = "grid",
}: VideoCardProps) {
  const prefetchTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const [previewActive, setPreviewActive] = useState(false);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const [proxyBaseUrl, setProxyBaseUrl] = useState<string | null>(null);

  const metaParts = [video.viewCountText, video.publishedText].filter(Boolean);
  const isWatched = video.percentWatched >= 85;

  // Subscribe to the global single-preview slot so only one preview ever plays at once,
  // and scrolling immediately tears down active previews for buttery 120fps scrolling.
  useEffect(() => {
    return subscribeHoverPreview((activeId) => {
      if (activeId !== video.id) {
        setPreviewActive(false);
        setPreviewLoaded(false);
      }
    });
  }, [video.id]);

  // Clean up pending timers on unmount.
  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current !== null) window.clearTimeout(prefetchTimerRef.current);
      if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
    };
  }, []);

  const previewUrl = useMemo(() => {
    if (!previewActive) return null;
    if (isTauriRuntime()) {
      if (!proxyBaseUrl) return null;
      return `${proxyBaseUrl}/embed/${encodeURIComponent(video.id)}?preview=1`;
    }
    return `https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&mute=1&controls=0&rel=0&playsinline=1&modestbranding=1&iv_load_policy=3&disablekb=1&fs=0&loop=1&playlist=${encodeURIComponent(video.id)}`;
  }, [previewActive, proxyBaseUrl, video.id]);

  const handleMouseEnter = () => {
    // 1. Hover-to-Prefetch: pre-resolve player metadata after 180ms hover.
    prefetchTimerRef.current = window.setTimeout(() => {
      void prefetchVideo(video.id);
    }, 180);

    // 2. Hover Video Preview: start muted inline preview after 550ms deliberate hover.
    if (hoverPreviewEnabled && canHoverPreview()) {
      previewTimerRef.current = window.setTimeout(() => {
        if (isTauriRuntime()) {
          void getProxyBaseUrl().then((url) => {
            if (url) {
              setProxyBaseUrl(url);
              setActiveHoverPreview(video.id);
              setPreviewActive(true);
            }
          });
        } else {
          setActiveHoverPreview(video.id);
          setPreviewActive(true);
        }
      }, 550);
    }
  };

  const handleMouseLeave = () => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (previewActive) {
      setPreviewActive(false);
      setPreviewLoaded(false);
      setActiveHoverPreview(null);
    }
  };

  return (
    <article
      className={`video-card ${layout === "list" ? "video-card-list" : ""}`}
      onClick={() => {
        handleMouseLeave();
        onSelect?.(video);
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleMouseLeave();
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

        {previewUrl && (
          <iframe
            className={`video-hover-preview ${previewLoaded ? "video-hover-preview-ready" : ""}`}
            src={previewUrl}
            title={`Preview: ${video.title}`}
            allow="autoplay; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
            tabIndex={-1}
            aria-hidden="true"
            onLoad={() => {
              // Give the YouTube player a brief beat to paint the first video frame before fading in.
              window.setTimeout(() => setPreviewLoaded(true), 260);
            }}
          />
        )}

        {previewActive && (
          <span className="video-preview-pill">
            <span className="preview-pulse-dot" />
            Preview
          </span>
        )}

        {isWatched && (
          <span className="video-watched-badge" title="Watched">
            <Check size={11} />
            Watched
          </span>
        )}

        {isWantToWatch && !isWatched && (
          <span className="video-saved-badge" title="Tagged Want to Watch">
            <Bookmark size={10} fill="currentColor" />
            Saved
          </span>
        )}

        {video.isAiGenerated && (
          <span
            className="video-ai-badge"
            title={`AI Generated${video.aiScore ? ` (${video.aiScore}%)` : ""}${video.aiReasons ? ` — ${video.aiReasons}` : ""}`}
          >
            AI{video.aiScore && video.aiScore < 100 ? ` ${video.aiScore}%` : ""}
          </span>
        )}

        {video.isLive ? (
          <span className="video-duration video-duration-live">
            <Radio size={11} />
            LIVE
          </span>
        ) : (
          video.durationText && <span className="video-duration">{video.durationText}</span>
        )}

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
          {metaParts.length > 0 && <div className="video-meta">{metaParts.join(" • ")}</div>}
        </div>

        <div className="video-card-actions" onClick={(e) => e.stopPropagation()}>
          {onToggleWantToWatch && (
            <button
              className={`icon-button-xs ${isWantToWatch ? "text-saved" : ""}`}
              title={isWantToWatch ? "Remove from Want to Watch" : "Tag as Want to Watch"}
              onClick={() => onToggleWantToWatch(video, !isWantToWatch)}
            >
              <Bookmark size={13} fill={isWantToWatch ? "currentColor" : "none"} />
            </button>
          )}
          {onToggleWatched && (
            <button
              className="icon-button-xs"
              title={isWatched ? "Mark as unwatched" : "Mark as watched"}
              onClick={() => onToggleWatched(video, !isWatched)}
            >
              {isWatched ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
          )}
          {onReportAi && (
            <button
              className={`icon-button-xs ${video.isAiGenerated ? "text-amber" : ""}`}
              title={video.isAiGenerated ? "Mark as Not AI" : "Report as AI-generated"}
              onClick={() => onReportAi(video, video.isAiGenerated ? -1 : 1)}
            >
              <ShieldAlert size={13} />
            </button>
          )}
          {onRemove && (
            <button
              className="icon-button-xs"
              title="Remove from history"
              onClick={() => onRemove(video)}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
