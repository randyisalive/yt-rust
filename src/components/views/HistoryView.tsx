import { useMemo, useState } from "react";
import type { HistoryGroup, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";
import { RefreshButton } from "../ui/RefreshButton";
import { StateCard } from "../ui/StateCard";
import { VideoGridSkeleton } from "../ui/VideoGridSkeleton";

interface HistoryViewProps {
  groups: HistoryGroup[];
  loading: boolean;
  error: string | null;
  isAuthenticated: boolean;
  onRefresh: () => void;
  onSignIn: () => void;
  onBrowseHome: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onRemoveItem: (video: VideoSummary) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  hoverPreviewEnabled: boolean;
}

export function HistoryView({
  groups,
  loading,
  error,
  isAuthenticated,
  onRefresh,
  onSignIn,
  onBrowseHome,
  onSelectVideo,
  onOpenChannel,
  onRemoveItem,
  onReportAi,
  onMuteTopic,
  hoverPreviewEnabled,
}: HistoryViewProps) {
  const [search, setSearch] = useState("");

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        videos: g.videos.filter(
          (v) =>
            v.title.toLowerCase().includes(q) ||
            (v.channelTitle ?? "").toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.videos.length > 0);
  }, [groups, search]);

  const hasHistory = groups.length > 0;

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Watch history</h1>
        </div>
        <div className="feed-toolbar-right">
          <input
            className="filter-input"
            type="search"
            placeholder="Search watch history…"
            aria-label="Search watch history"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <RefreshButton onClick={onRefresh} busy={loading} label="Refresh watch history" />
        </div>
      </div>

      {error && !hasHistory ? (
        <StateCard
          tone="error"
          title="Couldn't load your watch history"
          message={error}
          actions={[{ label: "Retry", onClick: onRefresh }]}
        />
      ) : loading && !hasHistory ? (
        <VideoGridSkeleton count={8} className="video-list" />
      ) : !hasHistory && !isAuthenticated ? (
        <StateCard
          title="Sign in to see your watch history"
          message="Videos you watch in yt-rust or on YouTube sync here."
          actions={[{ label: "Sign in", onClick: onSignIn }]}
        />
      ) : filteredGroups.length === 0 ? (
        hasHistory ? (
          <StateCard
            title={`No history matches “${search.trim()}”`}
            message="Try a different title or channel name."
            actions={[{ label: "Clear search", onClick: () => setSearch("") }]}
          />
        ) : (
          <StateCard
            title="Nothing watched yet"
            message="Videos you watch in yt-rust or on YouTube will appear here."
            actions={[{ label: "Browse Home", onClick: onBrowseHome }]}
          />
        )
      ) : (
        <>
          {error && (
            <div className="feed-banner feed-banner-error feed-banner-row">
              <span>Couldn't refresh: {error}</span>
              <button type="button" className="ghost-toolbar-btn" onClick={onRefresh}>
                Retry
              </button>
            </div>
          )}
          {filteredGroups.map((group) => (
            <section key={group.label} className="history-group">
              <h2 className="history-group-title">{group.label}</h2>
              <div className="video-list">
                {group.videos.map((video) => (
                  <VideoCard
                    key={`${group.label}-${video.id}`}
                    video={video}
                    layout="list"
                    onSelect={onSelectVideo}
                    onOpenChannel={onOpenChannel}
                    onRemove={onRemoveItem}
                    onReportAi={onReportAi}
                    onMuteTopic={onMuteTopic}
                    hoverPreviewEnabled={hoverPreviewEnabled}
                  />
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
