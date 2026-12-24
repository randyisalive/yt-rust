import { useRef } from "react";
import { Bookmark, Check, Eye, EyeOff, Radio, ShieldAlert, Trash2 } from "lucide-react";
import { prefetchVideo } from "../../lib/ipc";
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
  layout = "grid",
}: VideoCardProps) {
  const hoverTimerRef = useRef<number | null>(null);
  const metaParts = [video.viewCountText, video.publishedText].filter(Boolean);
  const isWatched = video.percentWatched >= 85;

  const handleMouseEnter = () => {
    // v0.8.0 Hover-to-Prefetch: pre-resolve player metadata after 180ms hover.
    hoverTimerRef.current = window.setTimeout(() => {
      void prefetchVideo(video.id);
    }, 180);
  };

  const handleMouseLeave = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  return (
    <article
      className={`video-card ${layout === "list" ? "video-card-list" : ""}`}
      onClick={() => onSelect?.(video)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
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
