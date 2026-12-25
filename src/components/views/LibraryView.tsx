import { Bookmark, Clock, Heart, RefreshCw } from "lucide-react";
import type { FeedResponse, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { ScrollableBar } from "../ui/ScrollableBar";

export type LibraryTab = "WTW" | "WL" | "LL";

interface LibraryViewProps {
  activePlaylist: LibraryTab;
  onChangePlaylist: (id: LibraryTab) => void;
  feed: FeedResponse | null;
  wantToWatchVideos: VideoSummary[];
  wantToWatchIds: Set<string>;
  loading: boolean;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  hoverPreviewEnabled: boolean;
}

export function LibraryView({
  activePlaylist,
  onChangePlaylist,
  feed,
  wantToWatchVideos,
  wantToWatchIds,
  loading,
  onRefresh,
  onSelectVideo,
  onOpenChannel,
  onToggleWantToWatch,
  onReportAi,
  onMuteTopic,
  hoverPreviewEnabled,
}: LibraryViewProps) {
  const videos = activePlaylist === "WTW" ? wantToWatchVideos : (feed?.videos ?? []);

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Library</h1>
        </div>

        <button className="primary-btn compact-btn" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={14} className={loading ? "spin" : ""} />
          <span>Refresh</span>
        </button>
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

      {videos.length === 0 ? (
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
          {videos.map((video) => (
            <VideoCard
              key={video.id}
              video={video}
              isWantToWatch={wantToWatchIds.has(video.id)}
              onToggleWantToWatch={onToggleWantToWatch}
              onSelect={onSelectVideo}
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
