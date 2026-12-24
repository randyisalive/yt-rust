import { Clock, Heart, RefreshCw } from "lucide-react";
import type { FeedResponse, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";

interface LibraryViewProps {
  activePlaylist: "WL" | "LL";
  onChangePlaylist: (id: "WL" | "LL") => void;
  feed: FeedResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
}

export function LibraryView({
  activePlaylist,
  onChangePlaylist,
  feed,
  loading,
  onRefresh,
  onSelectVideo,
  onOpenChannel,
}: LibraryViewProps) {
  const videos = feed?.videos ?? [];

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Library</h1>
          <div className="filter-pills-row">
            <button
              className={`chip-button ${activePlaylist === "WL" ? "chip-active" : ""}`}
              onClick={() => onChangePlaylist("WL")}
            >
              <Clock size={14} />
              <span>Watch Later</span>
            </button>
            <button
              className={`chip-button ${activePlaylist === "LL" ? "chip-active" : ""}`}
              onClick={() => onChangePlaylist("LL")}
            >
              <Heart size={14} />
              <span>Liked Videos</span>
            </button>
          </div>
        </div>

        <button className="primary-btn compact-btn" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={14} className={loading ? "spin" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      {videos.length === 0 ? (
        <div className="empty-state-card">
          <h2>{loading ? "Loading playlist..." : "No videos in this playlist yet"}</h2>
        </div>
      ) : (
        <div className="video-grid">
          {videos.map((video) => (
            <VideoCard
              key={video.id}
              video={video}
              onSelect={onSelectVideo}
              onOpenChannel={onOpenChannel}
            />
          ))}
        </div>
      )}
    </div>
  );
}
