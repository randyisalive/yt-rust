import BoltIcon from "@mui/icons-material/Bolt";
import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import MonitorHeartIcon from "@mui/icons-material/MonitorHeart";
import RefreshIcon from "@mui/icons-material/Refresh";
import SpeedOutlinedIcon from "@mui/icons-material/SpeedOutlined";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { isTauriRuntime, ROADMAP_MILESTONES } from "../../lib/ipc";
import { FONT_MONO } from "../../theme";
import type { AppInfo, CacheStats, DbHealth, NavSection } from "../../types/app";

interface FoundationHomeProps {
  activeSection: NavSection;
  appInfo: AppInfo | null;
  dbHealth: DbHealth | null;
  cacheStats: CacheStats | null;
  ipcLatencyMs: number | null;
  refreshing: boolean;
  onRefresh: () => void;
}

const SECTION_DESCRIPTIONS: Record<NavSection, { title: string; subtitle: string; eta: string }> = {
  home: {
    title: "yt-rust v1.0.0",
    subtitle: "Blazingly fast desktop YouTube client built with Rust, Tauri v2, and React + TypeScript.",
    eta: "v1.0.0 Released",
  },
  subscriptions: {
    title: "Subscriptions Feed",
    subtitle: "Account FEsubscriptions feed, sidebar channel list, and channel tabs.",
    eta: "Shipped in v0.5.0",
  },
  history: {
    title: "Watch History & Channel Progress",
    subtitle: "Global FEhistory timeline, red watched bars, and two-way Google watchtime sync.",
    eta: "Shipped in v0.6.0",
  },
  library: {
    title: "Library & Playlists",
    subtitle: "Watch Later, Liked Videos, and custom playlists synced with your Google account.",
    eta: "Shipped in v0.7.0",
  },
  downloads: {
    title: "Smart Downloads",
    subtitle: "AI 9router-selected offline video cache with storage limits and local Range playback.",
    eta: "Unreleased (v0.8.16)",
  },
  search: {
    title: "Search",
    subtitle: "Low-latency search and autocomplete powered by Rust.",
    eta: "Shipped in v0.7.0",
  },
  channel: {
    title: "Channel",
    subtitle: "Channel tabs, subscribe toggle, and per-channel watched filters.",
    eta: "Shipped in v0.5.0",
  },
  player: {
    title: "Player",
    subtitle: "Authenticated Premium streams served via localhost Rust range proxy.",
    eta: "Shipped in v0.4.0",
  },
  changelog: {
    title: "Changelog",
    subtitle: "Full release notes embedded directly from CHANGELOG.md.",
    eta: "Shipped in v1.0.3",
  },
  code_stats: {
    title: "Code Stats",
    subtitle: "Live language breakdown and percentage pie chart of the yt-rust repository.",
    eta: "Live Scan",
  },
  user_stats: {
    title: "User Stats",
    subtitle: "Complete YouTube watching and yt-rust usage analytics.",
    eta: "Shipped in v1.3.0",
  },
  settings: {
    title: "Settings",
    subtitle: "Customize preferences, playback defaults, and AI video filtering.",
    eta: "Shipped in v1.3.0",
  },
  system: {
    title: "System Telemetry & Roadmap",
    subtitle: "Live IPC round-trip latency, L1 moka / L2 SQLite WAL cache health, and v1.0.0 milestone progress.",
    eta: "v1.0.0",
  },
};

export function FoundationHome({
  activeSection,
  appInfo,
  dbHealth,
  cacheStats,
  ipcLatencyMs,
  refreshing,
  onRefresh,
}: FoundationHomeProps) {
  const section = SECTION_DESCRIPTIONS[activeSection];

  const stats = [
    {
      label: "IPC Round-Trip",
      icon: SpeedOutlinedIcon,
      value: ipcLatencyMs !== null ? `${ipcLatencyMs.toFixed(1)} ms` : "—",
      meta: "Budget: < 5.0 ms cached read",
      mono: false,
    },
    {
      label: "L2 SQLite Cache",
      icon: StorageOutlinedIcon,
      value: dbHealth ? `${dbHealth.journalMode}` : "—",
      meta: `Schema v${dbHealth?.schemaVersion ?? 1} · sync=${dbHealth?.synchronousMode ?? "NORMAL"}`,
      mono: false,
    },
    {
      label: "L1 Memory (moka)",
      icon: BoltIcon,
      value: cacheStats ? `${cacheStats.hitRatePercent}%` : "—",
      meta: cacheStats
        ? `${cacheStats.feedEntries} feeds · ${cacheStats.playerEntries} players cached`
        : "In-process, zero Redis daemon",
      mono: false,
    },
    {
      label: "Build Version",
      icon: VerifiedUserOutlinedIcon,
      value: appInfo ? `v${appInfo.version}` : "v0.9.1",
      meta: appInfo ? `${appInfo.gitSha} · ${appInfo.buildProfile}` : "loading...",
      mono: true,
    },
  ];

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 1120, mx: "auto", width: "100%" }}>
      <Paper
        variant="outlined"
        sx={{
          p: { xs: 2.5, sm: 3 },
          bgcolor: "background.card",
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          alignItems: { xs: "flex-start", sm: "center" },
          justifyContent: "space-between",
          gap: 2,
        }}
      >
        <Box>
          <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: "wrap" }}>
            <Chip size="small" color="primary" label={section.eta} sx={{ height: 22 }} />
            <Chip
              size="small"
              variant="outlined"
              label={isTauriRuntime() ? "Native Tauri IPC" : "Browser Preview"}
              sx={{ height: 22 }}
            />
          </Stack>
          <Typography variant="h4" component="h1" sx={{ fontWeight: 700, mb: 0.5 }}>
            {section.title}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {section.subtitle}
          </Typography>
        </Box>

        <Button
          variant="contained"
          color="primary"
          onClick={onRefresh}
          disabled={refreshing}
          startIcon={
            refreshing ? <CircularProgress size={15} color="inherit" /> : <RefreshIcon fontSize="small" />
          }
          sx={{ flexShrink: 0 }}
        >
          {refreshing ? "Refreshing..." : "Check Backend"}
        </Button>
      </Paper>

      <Box
        component="section"
        aria-label="System telemetry"
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 2,
        }}
      >
        {stats.map(({ label, icon: Icon, value, meta, mono }) => (
          <Paper key={label} variant="outlined" sx={{ p: 2, bgcolor: "background.card" }}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "text.secondary", mb: 1 }}>
              <Icon sx={{ fontSize: 17 }} />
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
        ))}
      </Box>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, bgcolor: "background.card" }}>
        <Stack spacing={0.5} sx={{ mb: 2 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <MonitorHeartIcon fontSize="small" color="primary" />
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
              Roadmap Progress Tracker
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            Synced with ROADMAP.md · SemVer milestones v0.1.0 → v1.0.0
          </Typography>
        </Stack>

        <Stack spacing={1}>
          {ROADMAP_MILESTONES.map((milestone) => (
            <Paper
              key={milestone.version}
              variant="outlined"
              sx={{
                p: 1.5,
                display: "flex",
                alignItems: "center",
                gap: 1.5,
                bgcolor: "background.default",
                borderColor: milestone.status === "in_progress" ? "warning.main" : "divider",
              }}
            >
              <Chip
                size="small"
                label={milestone.version}
                sx={{ height: 22, fontFamily: FONT_MONO, fontSize: 11, flexShrink: 0 }}
              />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {milestone.title}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {milestone.focus}
                </Typography>
              </Box>
              <Chip
                size="small"
                variant="outlined"
                color={
                  milestone.status === "done"
                    ? "success"
                    : milestone.status === "in_progress"
                      ? "warning"
                      : "default"
                }
                icon={milestone.status === "done" ? <CheckCircleOutlinedIcon sx={{ fontSize: 13 }} /> : undefined}
                label={
                  milestone.status === "done"
                    ? "Done"
                    : milestone.status === "in_progress"
                      ? "In Progress"
                      : "Planned"
                }
                sx={{ height: 22, flexShrink: 0 }}
              />
            </Paper>
          ))}
        </Stack>
      </Paper>
    </Stack>
  );
}
