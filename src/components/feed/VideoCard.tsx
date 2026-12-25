import { memo, useEffect, useRef, useState } from "react";
import { Ban, Bookmark, Check, Eye, EyeOff, Radio, ShieldAlert, Trash2 } from "lucide-react";
import {
  canHoverPreview,
  setActiveHoverPreview,
  subscribeHoverPreview,
} from "../../lib/hoverPreview";
import { getPreviewStreamUrl, isTauriRuntime, prefetchVideo } from "../../lib/ipc";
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
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewReady, setPreviewReady] = useState(false);

  const metaParts = [video.viewCountText, video.publishedText].filter(Boolean);
  const isWatched = video.percentWatched >= 85;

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
    const token = ++hoverTokenRef.current;

    // 1. Hover-to-Prefetch: pre-resolve player metadata after 160ms hover.
    prefetchTimerRef.current = window.setTimeout(() => {
      void prefetchVideo(video.id);
    }, 160);

    // 2. Spotless Control-Free Hover Video Preview: native muted <video> served from Rust proxy.
    if (hoverPreviewEnabled && canHoverPreview() && isTauriRuntime()) {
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
      className={`video-card ${layout === "list" ? "video-card-list" : ""}`}
      onClick={() => {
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
          {onMuteTopic && (
            <button
              className="icon-button-xs"
              title="Don't recommend this video topic"
              onClick={() => onMuteTopic(video)}
            >
              <Ban size={13} />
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
});
