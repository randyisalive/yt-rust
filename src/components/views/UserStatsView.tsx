import { useCallback, useEffect, useState } from "react";
import AccessTimeOutlinedIcon from "@mui/icons-material/AccessTimeOutlined";
import BarChartIcon from "@mui/icons-material/BarChart";
import BlockIcon from "@mui/icons-material/Block";
import BoltIcon from "@mui/icons-material/Bolt";
import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import MonitorHeartIcon from "@mui/icons-material/MonitorHeart";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RefreshIcon from "@mui/icons-material/Refresh";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import SubscriptionsOutlinedIcon from "@mui/icons-material/SubscriptionsOutlined";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import {
  getBandwidthStats,
  getCacheStats,
  getThumbnailCacheStats,
  getUserStats,
  resetBandwidthStats,
} from "../../lib/ipc";
import { FONT_MONO } from "../../theme";
import type {
  BandwidthStats,
  CacheStats,
  ThumbnailCacheStats,
  UserStats,
} from "../../types/app";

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
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatRate(bps: number): string {
  return `${formatBytes(bps)}/s`;
}

function KpiCard({
  label,
  value,
  meta,
  icon: Icon,
  mono = false,
}: {
  label: string;
  value: string | number;
  meta: string;
  icon?: React.ElementType;
  mono?: boolean;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2, bgcolor: "background.card" }}>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.secondary", mb: 1 }}>
        {Icon && <Icon sx={{ fontSize: 16 }} />}
        <Typography variant="caption" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
      </Stack>
      <Typography variant="h5" sx={{ fontWeight: 700, fontFamily: mono ? FONT_MONO : undefined }}>
        {value}
      </Typography>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: "block", mt: 0.5, fontFamily: mono ? FONT_MONO : undefined }}
      >
        {meta}
      </Typography>
    </Paper>
  );
}

export function UserStatsView({ onOpenChannel }: UserStatsViewProps) {
  const [stats, setStats] = useState<UserStats | null>(null);
  const [cache, setCache] = useState<CacheStats | null>(null);
  const [thumbs, setThumbs] = useState<ThumbnailCacheStats | null>(null);
  const [bandwidth, setBandwidth] = useState<BandwidthStats | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [u, c, t, b] = await Promise.all([
        getUserStats(),
        getCacheStats(),
        getThumbnailCacheStats(),
        getBandwidthStats(),
      ]);
      setStats(u);
      setCache(c);
      setThumbs(t);
      setBandwidth(b);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void getBandwidthStats().then((b) => {
        if (b) setBandwidth(b);
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  const maxDaySeconds = Math.max(1, ...(stats?.last7Days.map((d) => d.watchedSeconds) ?? [1]));
  const maxChannelSeconds = Math.max(1, ...(stats?.topChannels.map((c) => c.watchedSeconds) ?? [1]));
  const maxHourBytes = Math.max(
    1,
    ...(bandwidth?.last24Hours.map((h) => h.egressBytes + h.upstreamRxBytes) ?? [1]),
  );
  const totalBreakdown = Math.max(
    1,
    (bandwidth?.apiBytes ?? 0) +
      (bandwidth?.mediaBytes ?? 0) +
      (bandwidth?.embedBytes ?? 0) +
      (bandwidth?.staticBytes ?? 0),
  );

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 1200, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Box>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <BarChartIcon color="primary" />
            <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
              User &amp; Server Stats
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            YouTube activity, cache &amp; bandwidth monitor
          </Typography>
        </Box>

        <Button
          size="small"
          variant="contained"
          color="primary"
          onClick={() => void load()}
          disabled={loading}
          startIcon={
            loading ? <CircularProgress size={14} color="inherit" /> : <RefreshIcon fontSize="small" />
          }
        >
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </Stack>

      {/* Primary KPI Grid */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 2,
        }}
      >
        <KpiCard
          label="Total Watch Time"
          icon={AccessTimeOutlinedIcon}
          value={formatDuration(stats?.totalWatchedSeconds ?? 0)}
          meta="Tracked locally & synced"
        />
        <KpiCard
          label="Videos Completed"
          icon={CheckCircleOutlinedIcon}
          value={stats?.videosCompleted ?? 0}
          meta={`${stats?.videosInProgress ?? 0} in progress · ${stats?.avgCompletionPercent ?? 0}% avg`}
        />
        <KpiCard
          label="Subscriptions"
          icon={SubscriptionsOutlinedIcon}
          value={stats?.subscribedChannels ?? 0}
          meta={`${stats?.liveChannels ?? 0} live · ${stats?.channelsWithNew ?? 0} with new uploads`}
        />
        <KpiCard
          label="AI Videos Flagged"
          icon={BlockIcon}
          value={stats?.aiFlaggedVideos ?? 0}
          meta={`Out of ${stats?.totalCachedVideos ?? 0} cached videos`}
        />
      </Box>

      {/* Bandwidth monitor */}
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, bgcolor: "background.card" }}>
        <Stack
          direction="row"
          sx={{ alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5, mb: 2 }}
        >
          <Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <MonitorHeartIcon fontSize="small" color="primary" />
              <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                Server &amp; Network Bandwidth
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              Live egress, upstream YouTube traffic &amp; 24-hour rollup (auto-logged to{" "}
              <code>bandwidth.log</code>)
            </Typography>
          </Box>
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RestartAltIcon fontSize="small" />}
            onClick={() => {
              void resetBandwidthStats().then((b) => {
                if (b) setBandwidth(b);
              });
            }}
          >
            Reset Bandwidth
          </Button>
        </Stack>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: 1.5,
            mb: 2,
          }}
        >
          <KpiCard
            label="Live Throughput"
            mono
            value={formatRate(bandwidth?.currentEgressBps ?? 0)}
            meta={`Up: ${formatRate(bandwidth?.currentUpstreamBps ?? 0)} · Peak: ${formatRate(bandwidth?.peakEgressBps ?? 0)}`}
          />
          <KpiCard
            label="Session Transfer"
            mono
            value={formatBytes(bandwidth?.sessionEgressBytes ?? 0)}
            meta={`Upstream rx: ${formatBytes(bandwidth?.sessionUpstreamRxBytes ?? 0)} · ${bandwidth?.requestsServed ?? 0} req`}
          />
          <KpiCard
            label="Today (UTC)"
            mono
            value={formatBytes(bandwidth?.todayEgressBytes ?? 0)}
            meta={`Upstream rx: ${formatBytes(bandwidth?.todayUpstreamRxBytes ?? 0)}`}
          />
          <KpiCard
            label="All-Time Total"
            mono
            value={formatBytes(bandwidth?.allTimeEgressBytes ?? 0)}
            meta={`Upstream rx: ${formatBytes(bandwidth?.allTimeUpstreamRxBytes ?? 0)}`}
          />
        </Box>

        {/* Breakdown bar */}
        <Box sx={{ mb: 2 }}>
          <Box
            aria-label="Bandwidth category breakdown"
            sx={{
              display: "flex",
              height: 10,
              borderRadius: 99,
              overflow: "hidden",
              bgcolor: "action.hover",
              mb: 1,
            }}
          >
            <Box
              title={`Media previews: ${formatBytes(bandwidth?.mediaBytes ?? 0)}`}
              sx={{ width: `${((bandwidth?.mediaBytes ?? 0) / totalBreakdown) * 100}%`, bgcolor: "#3b82f6" }}
            />
            <Box
              title={`API: ${formatBytes(bandwidth?.apiBytes ?? 0)}`}
              sx={{ width: `${((bandwidth?.apiBytes ?? 0) / totalBreakdown) * 100}%`, bgcolor: "#22c55e" }}
            />
            <Box
              title={`Embeds: ${formatBytes(bandwidth?.embedBytes ?? 0)}`}
              sx={{ width: `${((bandwidth?.embedBytes ?? 0) / totalBreakdown) * 100}%`, bgcolor: "#f59e0b" }}
            />
            <Box
              title={`Static assets: ${formatBytes(bandwidth?.staticBytes ?? 0)}`}
              sx={{ width: `${((bandwidth?.staticBytes ?? 0) / totalBreakdown) * 100}%`, bgcolor: "#a855f7" }}
            />
          </Box>
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", fontFamily: FONT_MONO, fontSize: 12 }}>
            {[
              { label: "Media", color: "#3b82f6", value: formatBytes(bandwidth?.mediaBytes ?? 0) },
              { label: "API", color: "#22c55e", value: formatBytes(bandwidth?.apiBytes ?? 0) },
              { label: "Embed", color: "#f59e0b", value: formatBytes(bandwidth?.embedBytes ?? 0) },
              { label: "Static", color: "#a855f7", value: formatBytes(bandwidth?.staticBytes ?? 0) },
            ].map((item) => (
              <Stack key={item.label} direction="row" spacing={0.6} sx={{ alignItems: "center" }}>
                <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: item.color }} />
                <Typography variant="caption" sx={{ fontFamily: FONT_MONO }}>
                  {item.label} {item.value}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Box>

        {/* 24-hour chart */}
        <Box
          aria-label="24-hour bandwidth usage"
          sx={{
            display: "grid",
            gridTemplateColumns: `repeat(${Math.max(1, bandwidth?.last24Hours.length ?? 24)}, 1fr)`,
            gap: 0.5,
            height: 92,
            alignItems: "end",
          }}
        >
          {(bandwidth?.last24Hours ?? []).map((h, idx) => {
            const total = h.egressBytes + h.upstreamRxBytes;
            const pct = Math.max(total > 0 ? 8 : 3, Math.round((total / maxHourBytes) * 100));
            return (
              <Tooltip
                key={`${h.hourBucket}-${idx}`}
                title={`${h.hourLabel} UTC — Out: ${formatBytes(h.egressBytes)}, Up: ${formatBytes(h.upstreamRxBytes)}, Req: ${h.requests}`}
              >
                <Stack sx={{ height: "100%", alignItems: "center", justifyContent: "flex-end" }}>
                  <Box
                    sx={{
                      width: "100%",
                      height: `${pct}%`,
                      borderRadius: "4px 4px 0 0",
                      bgcolor: total > 0 ? "primary.main" : "action.hover",
                    }}
                  />
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{
                      fontSize: 9.5,
                      fontFamily: FONT_MONO,
                      visibility: idx % 4 === 0 ? "visible" : "hidden",
                      mt: 0.5,
                    }}
                  >
                    {h.hourLabel}
                  </Typography>
                </Stack>
              </Tooltip>
            );
          })}
        </Box>

        {bandwidth?.logFilePath && (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5, fontFamily: FONT_MONO }}>
            Log file: {bandwidth.logFilePath}
          </Typography>
        )}
      </Paper>

      {/* Activity + Top Channels */}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 2 }}>
        <Paper variant="outlined" sx={{ p: 2.5, bgcolor: "background.card" }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2 }}>
            <PlayArrowIcon fontSize="small" color="primary" />
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
              Last 7 Days Activity
            </Typography>
          </Stack>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              gap: 1,
              height: 150,
              alignItems: "end",
            }}
          >
            {(stats?.last7Days ?? []).map((day, idx) => {
              const pct = Math.max(
                day.watchedSeconds > 0 ? 8 : 3,
                Math.round((day.watchedSeconds / maxDaySeconds) * 100),
              );
              return (
                <Tooltip
                  key={`${day.dateLabel}-${idx}`}
                  title={`${day.videos} videos · ${formatDuration(day.watchedSeconds)}`}
                >
                  <Stack sx={{ height: "100%", alignItems: "center", justifyContent: "flex-end" }}>
                    <Box
                      sx={{
                        width: "70%",
                        height: `${pct}%`,
                        borderRadius: "6px 6px 0 0",
                        bgcolor: day.watchedSeconds > 0 ? "primary.main" : "action.hover",
                      }}
                    />
                    <Typography variant="caption" color="text.secondary" sx={{ mt: 0.75, fontSize: 11 }}>
                      {day.dateLabel}
                    </Typography>
                  </Stack>
                </Tooltip>
              );
            })}
          </Box>
        </Paper>

        <Paper variant="outlined" sx={{ p: 2.5, bgcolor: "background.card" }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2 }}>
            <SubscriptionsOutlinedIcon fontSize="small" color="primary" />
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
              Top Watched Channels
            </Typography>
          </Stack>
          {(stats?.topChannels ?? []).length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Watch videos in yt-rust to build your channel leaderboard.
            </Typography>
          ) : (
            <Stack spacing={1.25}>
              {stats?.topChannels.map((ch) => {
                const widthPct = Math.round((ch.watchedSeconds / maxChannelSeconds) * 100);
                return (
                  <Box
                    key={ch.channelId}
                    component="button"
                    type="button"
                    onClick={() => {
                      if (ch.channelId.startsWith("UC")) onOpenChannel(ch.channelId);
                    }}
                    sx={{
                      width: "100%",
                      p: 1,
                      border: 0,
                      borderRadius: 2,
                      bgcolor: "transparent",
                      textAlign: "left",
                      cursor: "pointer",
                      color: "inherit",
                      "&:hover": { bgcolor: "action.hover" },
                    }}
                  >
                    <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 0.75, gap: 1 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
                        <Avatar
                          src={ch.avatarUrl ?? undefined}
                          alt={ch.title}
                          sx={{ width: 24, height: 24, fontSize: 11 }}
                        >
                          {ch.title.slice(0, 1).toUpperCase()}
                        </Avatar>
                        <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                          {ch.title}
                        </Typography>
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: FONT_MONO, flexShrink: 0 }}>
                        {formatDuration(ch.watchedSeconds)} · {ch.videosWatched} vid
                        {ch.videosWatched === 1 ? "" : "s"}
                      </Typography>
                    </Stack>
                    <LinearProgress
                      variant="determinate"
                      value={Math.max(4, widthPct)}
                      sx={{ height: 6, borderRadius: 99 }}
                    />
                  </Box>
                );
              })}
            </Stack>
          )}
        </Paper>
      </Box>

      {/* Secondary Storage KPIs */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 2,
        }}
      >
        <KpiCard
          label="App Launches"
          icon={BoltIcon}
          value={stats?.appLaunches ?? 1}
          meta={`${stats?.videosOpened ?? 0} videos opened in yt-rust`}
        />
        <KpiCard
          label="L1 Cache Hit Rate"
          icon={BoltIcon}
          value={`${cache?.hitRatePercent ?? 0}%`}
          meta={`${cache?.hits ?? 0} hits / ${cache?.misses ?? 0} misses`}
        />
        <KpiCard
          label="SQLite WAL Size"
          icon={StorageOutlinedIcon}
          value={formatBytes(stats?.dbSizeBytes ?? 0)}
          meta={`${stats?.totalCachedVideos ?? 0} videos indexed locally`}
        />
        <KpiCard
          label="Thumbnail Cache"
          icon={StorageOutlinedIcon}
          value={formatBytes(thumbs?.totalBytes ?? 0)}
          meta={`${thumbs?.fileCount ?? 0} cached files on disk`}
        />
      </Box>
    </Stack>
  );
}
