import { Radio } from "lucide-react";
import type { VideoSummary } from "../../types/app";

interface VideoCardProps {
  video: VideoSummary;
  onSelect?: (video: VideoSummary) => void;
}

export function VideoCard({ video, onSelect }: VideoCardProps) {
  const metaParts = [video.viewCountText, video.publishedText].filter(Boolean);

  return (
    <article
      className="video-card"
      onClick={() => onSelect?.(video)}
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
        {video.channelAvatarUrl ? (
          <img
            className="video-avatar"
            src={video.channelAvatarUrl}
            alt={video.channelTitle ?? "Channel"}
            loading="lazy"
          />
        ) : (
          <div className="video-avatar video-avatar-fallback">
            {(video.channelTitle ?? "Y").slice(0, 1).toUpperCase()}
          </div>
        )}

        <div className="video-text">
          <h3 className="video-title" title={video.title}>
            {video.title}
          </h3>
          {video.channelTitle && <div className="video-channel">{video.channelTitle}</div>}
          {metaParts.length > 0 && <div className="video-meta">{metaParts.join(" • ")}</div>}
        </div>
      </div>
    </article>
  );
}
