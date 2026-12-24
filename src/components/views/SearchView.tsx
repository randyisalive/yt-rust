import type { FeedResponse, VideoSummary } from "../../types/app";
import { VideoCard } from "../feed/VideoCard";

interface SearchViewProps {
  query: string;
  feed: FeedResponse | null;
  loading: boolean;
  onFilter: (params: string | null) => void;
  onSelectVideo: (video: VideoSummary) => void;
  onOpenChannel: (channelId: string) => void;
}

const SEARCH_FILTERS = [
  { label: "All", params: null },
  { label: "Today", params: "EgIIAg%3D%3D" },
  { label: "This week", params: "EgIIAw%3D%3D" },
  { label: "Under 4 min", params: "EgIYAQ%3D%3D" },
  { label: "Over 20 min", params: "EgIYAg%3D%3D" },
];

export function SearchView({
  query,
  feed,
  loading,
  onFilter,
  onSelectVideo,
  onOpenChannel,
}: SearchViewProps) {
  const videos = feed?.videos ?? [];

  return (
    <div className="feed-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>Search: &ldquo;{query}&rdquo;</h1>
          {feed && (
            <span className="pill-muted">{feed.latencyMs.toFixed(0)} ms</span>
          )}
        </div>
      </div>

      <div className="filter-pills-row">
        {SEARCH_FILTERS.map((f) => (
          <button
            key={f.label}
            className="chip-button"
            onClick={() => onFilter(f.params)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading && videos.length === 0 ? (
        <div className="empty-state-card">Searching YouTube...</div>
      ) : videos.length === 0 ? (
        <div className="empty-state-card">No results found for &ldquo;{query}&rdquo;.</div>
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
