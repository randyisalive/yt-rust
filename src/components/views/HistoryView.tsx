import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { HistoryGroup, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";

interface HistoryViewProps {
  groups: HistoryGroup[];
  loading: boolean;
  onRefresh: () => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
  onRemoveItem: (video: VideoSummary) => void;
  onReportAi: (video: VideoSummary, report: -1 | 0 | 1) => void;
  onMuteTopic: (video: VideoSummary) => void;
  cachedVideoIds?: Set<string>;
  downloadingVideoIds?: Set<string>;
  onCacheVideo?: (video: VideoSummary) => void;
  onDeleteCachedVideo?: (videoId: string) => void;
  hoverPreviewEnabled: boolean;
}

export function HistoryView({
  groups,
  loading,
  onRefresh,
  onSelectVideo,
  onOpenChannel,
  onRemoveItem,
  onReportAi,
  onMuteTopic,
  cachedVideoIds,
  downloadingVideoIds,
  onCacheVideo,
  onDeleteCachedVideo,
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

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Watch History</h1>
        </div>
        <div className="feed-toolbar-right">
          <input
            className="filter-input"
            placeholder="Search watch history..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="primary-btn compact-btn" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {filteredGroups.length === 0 ? (
        <div className="empty-state-card">
          <h2>{loading ? "Loading watch history..." : "No watch history found"}</h2>
          <p className="muted-text">
            Videos you watch in yt-rust or on YouTube sync here automatically.
          </p>
        </div>
      ) : (
        filteredGroups.map((group) => (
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
                  isCached={cachedVideoIds?.has(video.id)}
                  isDownloading={downloadingVideoIds?.has(video.id)}
                  onCacheVideo={onCacheVideo}
                  onDeleteCachedVideo={onDeleteCachedVideo}
                  hoverPreviewEnabled={hoverPreviewEnabled}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
