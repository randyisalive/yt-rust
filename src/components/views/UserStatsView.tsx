import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Clock,
  CheckCircle2,
  Database,
  Play,
  RefreshCw,
  ShieldBan,
  TvMinimalPlay,
  Zap,
} from "lucide-react";
import { getCacheStats, getThumbnailCacheStats, getUserStats } from "../../lib/ipc";
import type { CacheStats, ThumbnailCacheStats, UserStats } from "../../types/app";

interface UserStatsViewProps {
  onOpenChannel: (channelId: string) => void;
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0m";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${seconds}s`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UserStatsView({ onOpenChannel }: UserStatsViewProps) {
  const [stats, setStats] = useState<UserStats | null>(null);
  const [cache, setCache] = useState<CacheStats | null>(null);
  const [thumbs, setThumbs] = useState<ThumbnailCacheStats | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [u, c, t] = await Promise.all([
        getUserStats(),
        getCacheStats(),
        getThumbnailCacheStats(),
      ]);
      setStats(u);
      setCache(c);
      setThumbs(t);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const maxDaySeconds = Math.max(
    1,
    ...(stats?.last7Days.map((d) => d.watchedSeconds) ?? [1]),
  );
  const maxChannelSeconds = Math.max(
    1,
    ...(stats?.topChannels.map((c) => c.watchedSeconds) ?? [1]),
  );

  return (
    <div className="content-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>
            <BarChart3 size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
            User Stats
          </h1>
          <span className="pill-muted">YouTube &amp; yt-rust activity</span>
        </div>

        <button className="primary-btn compact-btn" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} className={loading ? "spin" : ""} />
          <span>{loading ? "Refreshing..." : "Refresh"}</span>
        </button>
      </div>

      {/* Primary KPI Grid */}
      <section className="stats-grid">
        <article className="stat-card">
          <div className="stat-header">
            <Clock size={16} />
            <span>Total Watch Time</span>
          </div>
          <div className="stat-value">{formatDuration(stats?.totalWatchedSeconds ?? 0)}</div>
          <div className="stat-meta">Tracked locally &amp; synced</div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <CheckCircle2 size={16} />
            <span>Videos Completed</span>
          </div>
          <div className="stat-value">{stats?.videosCompleted ?? 0}</div>
          <div className="stat-meta">
            {stats?.videosInProgress ?? 0} in progress · {stats?.avgCompletionPercent ?? 0}% avg
          </div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <TvMinimalPlay size={16} />
            <span>Subscriptions</span>
          </div>
          <div className="stat-value">{stats?.subscribedChannels ?? 0}</div>
          <div className="stat-meta">
            {stats?.liveChannels ?? 0} live · {stats?.channelsWithNew ?? 0} with new uploads
          </div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <ShieldBan size={16} />
            <span>AI Videos Flagged</span>
          </div>
          <div className="stat-value">{stats?.aiFlaggedVideos ?? 0}</div>
          <div className="stat-meta">
            Out of {stats?.totalCachedVideos ?? 0} cached videos
          </div>
        </article>
      </section>

      <div className="user-stats-grid">
        {/* 7-Day Activity Chart */}
        <section className="roadmap-card">
          <h2>
            <Play size={16} /> Last 7 Days Activity
          </h2>
          <div className="activity-chart">
            {(stats?.last7Days ?? []).map((day, idx) => {
              const pct = Math.max(
                day.watchedSeconds > 0 ? 8 : 2,
                Math.round((day.watchedSeconds / maxDaySeconds) * 100),
              );
              return (
                <div key={`${day.dateLabel}-${idx}`} className="activity-col">
                  <div className="activity-bar-wrap" title={`${day.videos} videos · ${formatDuration(day.watchedSeconds)}`}>
                    <div
                      className={`activity-bar ${day.watchedSeconds > 0 ? "activity-bar-active" : ""}`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="activity-label">{day.dateLabel}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Top Watched Channels */}
        <section className="roadmap-card">
          <h2>
            <TvMinimalPlay size={16} /> Top Watched Channels
          </h2>
          {(stats?.topChannels ?? []).length === 0 ? (
            <p className="muted-text" style={{ marginTop: 14 }}>
              Watch videos in yt-rust to build your channel leaderboard.
            </p>
          ) : (
            <div className="code-legend-list" style={{ marginTop: 14 }}>
              {stats?.topChannels.map((ch) => {
                const widthPct = Math.round((ch.watchedSeconds / maxChannelSeconds) * 100);
                return (
                  <button
                    key={ch.channelId}
                    type="button"
                    className="top-channel-row"
                    onClick={() => {
                      if (ch.channelId.startsWith("UC")) onOpenChannel(ch.channelId);
                    }}
                  >
                    <div className="code-legend-top">
                      <div className="code-legend-name">
                        {ch.avatarUrl ? (
                          <img src={ch.avatarUrl} alt={ch.title} className="sidebar-ch-avatar" />
                        ) : (
                          <span className="sidebar-ch-avatar video-avatar-fallback">
                            {ch.title.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span>{ch.title}</span>
                      </div>
                      <span className="muted-text mono">
                        {formatDuration(ch.watchedSeconds)} · {ch.videosWatched} vid
                        {ch.videosWatched === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="code-bar-track">
                      <div
                        className="code-bar-fill"
                        style={{ width: `${Math.max(4, widthPct)}%`, backgroundColor: "#ff0033" }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* App Usage & Storage Stats */}
      <section className="stats-grid">
        <article className="stat-card">
          <div className="stat-header">
            <Zap size={16} />
            <span>App Launches</span>
          </div>
          <div className="stat-value">{stats?.appLaunches ?? 1}</div>
          <div className="stat-meta">{stats?.videosOpened ?? 0} videos opened in yt-rust</div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <Zap size={16} />
            <span>L1 Cache Hit Rate</span>
          </div>
          <div className="stat-value">{cache?.hitRatePercent ?? 0}%</div>
          <div className="stat-meta">
            {cache?.hits ?? 0} hits / {cache?.misses ?? 0} misses
          </div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <Database size={16} />
            <span>SQLite WAL Size</span>
          </div>
          <div className="stat-value">{formatBytes(stats?.dbSizeBytes ?? 0)}</div>
          <div className="stat-meta">{stats?.totalCachedVideos ?? 0} videos indexed locally</div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <Database size={16} />
            <span>Thumbnail Cache</span>
          </div>
          <div className="stat-value">{formatBytes(thumbs?.totalBytes ?? 0)}</div>
          <div className="stat-meta">{thumbs?.fileCount ?? 0} cached files on disk</div>
        </article>
      </section>
    </div>
  );
}
