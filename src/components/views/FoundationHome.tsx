import { Activity, CheckCircle2, Database, Gauge, RefreshCw, ShieldCheck, Zap } from "lucide-react";
import { isTauriRuntime, ROADMAP_MILESTONES } from "../../lib/ipc";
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

  return (
    <div className="content-container">
      <section className="hero-card">
        <div className="hero-copy">
          <div className="hero-eyebrow">
            <span className="pill-accent">{section.eta}</span>
            <span className="pill-muted">
              {isTauriRuntime() ? "Native Tauri IPC" : "Browser Preview"}
            </span>
          </div>
          <h1>{section.title}</h1>
          <p className="hero-subtitle">{section.subtitle}</p>
        </div>

        <div className="hero-actions">
          <button className="primary-btn" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw size={15} className={refreshing ? "spin" : ""} />
            <span>{refreshing ? "Refreshing..." : "Check Backend"}</span>
          </button>
        </div>
      </section>

      <section className="stats-grid" aria-label="System telemetry">
        <article className="stat-card">
          <div className="stat-header">
            <Gauge size={16} />
            <span>IPC Round-Trip</span>
          </div>
          <div className="stat-value">
            {ipcLatencyMs !== null ? `${ipcLatencyMs.toFixed(1)} ms` : "—"}
          </div>
          <div className="stat-meta">Budget: &lt; 5.0 ms cached read</div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <Database size={16} />
            <span>L2 SQLite Cache</span>
          </div>
          <div className="stat-value">
            {dbHealth ? `${dbHealth.journalMode}` : "—"}
          </div>
          <div className="stat-meta">
            Schema v{dbHealth?.schemaVersion ?? 1} · sync={dbHealth?.synchronousMode ?? "NORMAL"}
          </div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <Zap size={16} />
            <span>L1 Memory (moka)</span>
          </div>
          <div className="stat-value">
            {cacheStats ? `${cacheStats.hitRatePercent}%` : "—"}
          </div>
          <div className="stat-meta">
            {cacheStats
              ? `${cacheStats.feedEntries} feeds · ${cacheStats.playerEntries} players cached`
              : "In-process, zero Redis daemon"}
          </div>
        </article>

        <article className="stat-card">
          <div className="stat-header">
            <ShieldCheck size={16} />
            <span>Build Version</span>
          </div>
          <div className="stat-value mono">{appInfo ? `v${appInfo.version}` : "v0.1.0"}</div>
          <div className="stat-meta mono">
            {appInfo ? `${appInfo.gitSha} · ${appInfo.buildProfile}` : "loading..."}
          </div>
        </article>
      </section>

      <section className="roadmap-card">
        <div className="roadmap-header">
          <div>
            <h2>
              <Activity size={17} /> Roadmap Progress Tracker
            </h2>
            <p className="muted-text">Synced with ROADMAP.md · SemVer milestones v0.1.0 → v1.0.0</p>
          </div>
        </div>

        <div className="milestone-table">
          {ROADMAP_MILESTONES.map((milestone) => (
            <div
              key={milestone.version}
              className={`milestone-row ${
                milestone.status === "in_progress" ? "milestone-row-active" : ""
              }`}
            >
              <span className="mono milestone-ver">{milestone.version}</span>
              <div className="milestone-body">
                <div className="milestone-title">{milestone.title}</div>
                <div className="milestone-focus">{milestone.focus}</div>
              </div>
              <span className={`badge badge-${milestone.status}`}>
                {milestone.status === "done" && <CheckCircle2 size={12} />}
                {milestone.status === "done"
                  ? "Done"
                  : milestone.status === "in_progress"
                    ? "In Progress"
                    : "Planned"}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
