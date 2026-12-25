import { Bookmark, Clock, Heart } from "lucide-react";
import type { FeedResponse, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { RefreshButton } from "../ui/RefreshButton";
import { ScrollableBar } from "../ui/ScrollableBar";
import { StateCard } from "../ui/StateCard";
import { VideoGridSkeleton } from "../ui/VideoGridSkeleton";

export type LibraryTab = "WTW" | "WL" | "LL";

interface LibraryViewProps {
  activePlaylist: LibraryTab;
  onChangePlaylist: (id: LibraryTab) => void;
  feed: FeedResponse | null;
  wantToWatchVideos: VideoSummary[];
  wantToWatchIds: Set<string>;
  loading: boolean;
  error: string | null;
  isAuthenticated: boolean;
  onRefresh: () => void;
  onSignIn: () => void;
  onBrowseHome: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onToggleWantToWatch: (video: VideoSummary, want: boolean) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  hoverPreviewEnabled: boolean;
}

const TAB_LABELS: Record<LibraryTab, string> = {
  WTW: "Want to Watch",
  WL: "Watch Later",
  LL: "Liked Videos",
};

export function LibraryView({
  activePlaylist,
  onChangePlaylist,
  feed,
  wantToWatchVideos,
  wantToWatchIds,
  loading,
  error,
  isAuthenticated,
  onRefresh,
  onSignIn,
  onBrowseHome,
  onSelectVideo,
  onOpenChannel,
  onToggleWantToWatch,
  onReportAi,
  onMuteTopic,
  hoverPreviewEnabled,
}: LibraryViewProps) {
  const videos = activePlaylist === "WTW" ? wantToWatchVideos : (feed?.videos ?? []);
  const needsSignIn = activePlaylist !== "WTW" && !isAuthenticated;

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Library</h1>
        </div>
        <RefreshButton onClick={onRefresh} busy={loading} label="Refresh playlist" />
      </div>

      <ScrollableBar ariaLabel="Library playlists">
        <button
          type="button"
          aria-pressed={activePlaylist === "WTW"}
          className={`chip-button ${activePlaylist === "WTW" ? "chip-active" : ""}`}
          onClick={() => onChangePlaylist("WTW")}
        >
          <Bookmark size={14} fill={activePlaylist === "WTW" ? "currentColor" : "none"} />
          <span>Want to Watch ({wantToWatchVideos.length})</span>
        </button>
        <button
          type="button"
          aria-pressed={activePlaylist === "WL"}
          className={`chip-button ${activePlaylist === "WL" ? "chip-active" : ""}`}
          onClick={() => onChangePlaylist("WL")}
        >
          <Clock size={14} />
          <span>Watch Later</span>
        </button>
        <button
          type="button"
          aria-pressed={activePlaylist === "LL"}
          className={`chip-button ${activePlaylist === "LL" ? "chip-active" : ""}`}
          onClick={() => onChangePlaylist("LL")}
        >
          <Heart size={14} />
          <span>Liked Videos</span>
        </button>
      </ScrollableBar>

      {error && videos.length === 0 ? (
        <StateCard
          tone="error"
          title={`Couldn't load ${TAB_LABELS[activePlaylist]}`}
          message={error}
          actions={[{ label: "Retry", onClick: onRefresh }]}
        />
      ) : loading && videos.length === 0 ? (
        <VideoGridSkeleton count={8} />
      ) : videos.length === 0 ? (
        needsSignIn ? (
          <StateCard
            title={`Sign in to see ${TAB_LABELS[activePlaylist]}`}
            message="This playlist lives in your YouTube account."
            actions={[{ label: "Sign in", onClick: onSignIn }]}
          />
        ) : activePlaylist === "WTW" ? (
          <StateCard
            title="No saved videos yet"
            message={
              <>
                Open the <strong>⋮</strong> menu on any video and choose “Save to Want to Watch”, or
                use the <strong>Want to Watch</strong> button on the watch page.
              </>
            }
            actions={[{ label: "Browse Home", onClick: onBrowseHome }]}
          />
        ) : (
          <StateCard
            title={`${TAB_LABELS[activePlaylist]} is empty`}
            message="Videos you add on YouTube appear here."
            actions={[{ label: "Refresh", onClick: onRefresh, variant: "ghost" }]}
          />
        )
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
