import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowDownCircle,
  Ban,
  Check,
  Code2,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Lock,
  LogOut,
  PlayCircle,
  RotateCcw,
  Settings,
  ShieldBan,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  configureAccessLock,
  disableAccessLock,
  exportSubscriptionsCsv,
  exportYoutubeData,
  flagChannelAi,
  importYoutubeData,
  listFlaggedAiChannels,
  logResourceStats,
  resetLocalAccountData,
  saveSmartCacheConfig,
  test9RouterConnection,
} from "../../lib/ipc";
import type {
  AccessLockStatus,
  DataImportSummary,
  DataResetSummary,
  FlaggedAiChannel,
  HomeFeedMode,
  MutedTopic,
  NavSection,
  ResourceSnapshot,
  RouterTestResult,
  SmartCacheConfig,
  SmartCacheStatus,
  UserPreferences,
} from "../../types/app";
import { DEV_NAV_ITEMS, USER_NAV_ITEMS } from "../layout/Sidebar";
import { ScrollableBar } from "../ui/ScrollableBar";
import { UpdaterStatusPanel } from "../ui/UpdaterStatusPanel";

type SettingsTab =
  | "feeds"
  | "playback"
  | "interface"
  | "smart_cache"
  | "security"
  | "updates";

const STORAGE_SETTINGS_TAB = "yt-rust:settings-tab";

const VALID_SETTINGS_TABS: SettingsTab[] = [
  "feeds",
  "playback",
  "interface",
  "smart_cache",
  "security",
  "updates",
];

function readInitialSettingsTab(): SettingsTab {
  try {
    const raw = window.localStorage.getItem(STORAGE_SETTINGS_TAB);
    if (raw && VALID_SETTINGS_TABS.includes(raw as SettingsTab)) {
      return raw as SettingsTab;
    }
  } catch {
    // ignore storage errors
  }
  return "feeds";
}

interface SettingsViewProps {
  prefs: UserPreferences;
  mutedTopics: MutedTopic[];
  onAddMutedTopic: (topic: string) => void;
  onRemoveMutedTopic: (topic: string) => void;
  onUpdate: (patch: Partial<UserPreferences>) => void;
  onReset: () => void;
  onClearCache: () => Promise<void>;
  isAuthenticated: boolean;
  onSignOut: () => void;
  smartCacheStatus: SmartCacheStatus | null;
  runningSmartDownload: boolean;
  smartDownloadMessage: string | null;
  onRefreshSmartCache: () => Promise<void>;
  onRunSmartDownload: () => Promise<void>;
  onClearSmartCache: () => Promise<void>;
  lockStatus: AccessLockStatus;
  onLockStatusChange: (next: AccessLockStatus) => void;
  onLockNow: () => void;
  onDataImported?: (summary: DataImportSummary) => Promise<void>;
  onAccountDataReset?: (summary: DataResetSummary) => Promise<void>;
}

const DEFAULT_SMART_CACHE_CONFIG: SmartCacheConfig = {
  enabled: false,
  routerBaseUrl: "http://localhost:20128/v1",
  routerApiKey: "",
  routerModel: "auto",
  customPrompt: "",
  maxCachedVideos: 5,
  maxStorageMb: 2048,
  maxQuality: "720p",
  maxDurationMinutes: 45,
  sourceFeed: "all",
  autoDownloadOnLaunch: false,
  autoIntervalHours: 6,
  autoEvictWatched: true,
};

function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SettingsView({
  prefs,
  mutedTopics,
  onAddMutedTopic,
  onRemoveMutedTopic,
  onUpdate,
  onReset,
  onClearCache,
  isAuthenticated,
  onSignOut,
  smartCacheStatus,
  runningSmartDownload,
  smartDownloadMessage,
  onRefreshSmartCache,
  onRunSmartDownload,
  onClearSmartCache,
  lockStatus,
  onLockStatusChange,
  onLockNow,
  onDataImported,
  onAccountDataReset,
}: SettingsViewProps) {
  const [clearing, setClearing] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTab>(readInitialSettingsTab);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [flaggedChannels, setFlaggedChannels] = useState<FlaggedAiChannel[]>([]);
  const [newTopic, setNewTopic] = useState("");
  const [resourceSnap, setResourceSnap] = useState<ResourceSnapshot | null>(null);
  const [loggingStats, setLoggingStats] = useState(false);

  // Smart Video Cache (AI 9router) draft config state
  const [scDraft, setScDraft] = useState<SmartCacheConfig>(
    smartCacheStatus?.config ?? DEFAULT_SMART_CACHE_CONFIG,
  );
  const [showRouterKey, setShowRouterKey] = useState(false);
  const [scSaving, setScSaving] = useState(false);
  const [scSaveMsg, setScSaveMsg] = useState<string | null>(null);
  const [scTesting, setScTesting] = useState(false);
  const [scTestResult, setScTestResult] = useState<RouterTestResult | null>(null);

  // Access Lock (PIN / Password) form state
  const [lockMode, setLockMode] = useState<"pin" | "password">(
    lockStatus.mode === "password" ? "password" : "pin",
  );
  const [lockAutoMinutes, setLockAutoMinutes] = useState(lockStatus.autoLockMinutes);
  const [lockCurrent, setLockCurrent] = useState("");
  const [lockNew, setLockNew] = useState("");
  const [lockConfirm, setLockConfirm] = useState("");
  const [lockBusy, setLockBusy] = useState(false);
  const [lockMsg, setLockMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Import / Export YouTube Data state
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferMsg, setTransferMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Reset local account data state
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const handleResetLocalAccountData = async () => {
    setResetBusy(true);
    setResetMsg(null);
    try {
      const summary = await resetLocalAccountData();
      for (const key of [
        "yt-rust:home-mode",
        "yt-rust:selected-home-channels",
        "yt-rust:search-history",
      ] as const) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // ignore storage errors
        }
      }
      setFlaggedChannels([]);
      setResetConfirmOpen(false);
      await onAccountDataReset?.(summary);
      setResetMsg({ kind: "ok", text: summary.message });
    } catch (err) {
      setResetMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setResetBusy(false);
    }
  };

  const triggerDownloadFile = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const todayStamp = () => new Date().toISOString().slice(0, 10);

  const handleExportJson = async () => {
    setTransferBusy(true);
    setTransferMsg(null);
    try {
      const uiBundle: Record<string, unknown> = { preferences: prefs };
      for (const [field, key] of [
        ["homeMode", "yt-rust:home-mode"],
        ["selectedChannelIds", "yt-rust:selected-home-channels"],
        ["searchHistory", "yt-rust:search-history"],
      ] as const) {
        try {
          const raw = window.localStorage.getItem(key);
          if (raw) uiBundle[field] = JSON.parse(raw);
        } catch {
          // ignore malformed localStorage keys
        }
      }
      const data = await exportYoutubeData(uiBundle);
      triggerDownloadFile(
        `yt-rust-backup-${todayStamp()}.json`,
        JSON.stringify(data, null, 2),
        "application/json",
      );
      setTransferMsg({
        kind: "ok",
        text: `Exported ${data.subscriptions.length} subscriptions, ${data.watchHistory.length} history items, ${data.wantToWatch.length} Want to Watch, and ${data.ratings.length} ratings.`,
      });
    } catch (err) {
      setTransferMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTransferBusy(false);
    }
  };

  const handleExportCsv = async () => {
    setTransferBusy(true);
    setTransferMsg(null);
    try {
      const csv = await exportSubscriptionsCsv();
      triggerDownloadFile(
        `yt-rust-subscriptions-${todayStamp()}.csv`,
        csv,
        "text/csv;charset=utf-8",
      );
      setTransferMsg({ kind: "ok", text: "Exported subscriptions CSV successfully." });
    } catch (err) {
      setTransferMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTransferBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    setTransferBusy(true);
    setTransferMsg(null);
    try {
      const content = await file.text();
      const summary = await importYoutubeData(content, importMode);
      if (summary.preferences && typeof summary.preferences === "object") {
        const bundle = summary.preferences as Record<string, unknown>;
        if (bundle.preferences && typeof bundle.preferences === "object") {
          onUpdate(bundle.preferences as Partial<UserPreferences>);
        }
        for (const [field, key] of [
          ["homeMode", "yt-rust:home-mode"],
          ["selectedChannelIds", "yt-rust:selected-home-channels"],
          ["searchHistory", "yt-rust:search-history"],
        ] as const) {
          if (bundle[field] !== undefined) {
            try {
              window.localStorage.setItem(key, JSON.stringify(bundle[field]));
            } catch {
              // ignore quota errors
            }
          }
        }
      }
      await onDataImported?.(summary);
      setTransferMsg({ kind: "ok", text: summary.message });
    } catch (err) {
      setTransferMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTransferBusy(false);
      if (importInputRef.current) importInputRef.current.value = "";
    }
  };

  useEffect(() => {
    if (smartCacheStatus?.config) {
      setScDraft(smartCacheStatus.config);
    }
  }, [smartCacheStatus?.config]);

  useEffect(() => {
    setLockMode(lockStatus.mode === "password" ? "password" : "pin");
    setLockAutoMinutes(lockStatus.autoLockMinutes);
  }, [lockStatus.mode, lockStatus.autoLockMinutes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SETTINGS_TAB, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  useEffect(() => {
    void listFlaggedAiChannels().then(setFlaggedChannels);
    void logResourceStats("settings_open").then(setResourceSnap);
  }, []);

  const handleSaveSmartCache = async () => {
    setScSaving(true);
    setScSaveMsg(null);
    try {
      const saved = await saveSmartCacheConfig(scDraft);
      setScDraft(saved);
      await onRefreshSmartCache();
      setScSaveMsg("Smart cache settings saved.");
    } catch (err) {
      setScSaveMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setScSaving(false);
    }
  };

  const handleTestRouter = async () => {
    setScTesting(true);
    setScTestResult(null);
    try {
      const res = await test9RouterConnection(scDraft);
      setScTestResult(res);
    } catch (err) {
      setScTestResult({
        ok: false,
        latencyMs: 0,
        endpoint: scDraft.routerBaseUrl,
        modelCount: 0,
        sampleModels: [],
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setScTesting(false);
    }
  };

  const handleConfigureLock = async () => {
    setLockMsg(null);
    if (lockNew !== lockConfirm) {
      setLockMsg({ kind: "err", text: "New PIN/Password and confirmation do not match." });
      return;
    }
    setLockBusy(true);
    try {
      const next = await configureAccessLock({
        currentSecret: lockStatus.enabled ? lockCurrent : null,
        newSecret: lockNew,
        mode: lockMode,
        autoLockMinutes: lockAutoMinutes,
      });
      onLockStatusChange(next);
      setLockCurrent("");
      setLockNew("");
      setLockConfirm("");
      setLockMsg({
        kind: "ok",
        text: lockStatus.enabled
          ? "Access lock updated successfully."
          : `Access lock enabled (${lockMode === "pin" ? "PIN" : "Password"}).`,
      });
    } catch (err) {
      setLockMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLockBusy(false);
    }
  };

  const handleDisableLock = async () => {
    setLockMsg(null);
    setLockBusy(true);
    try {
      const next = await disableAccessLock(lockCurrent);
      onLockStatusChange(next);
      setLockCurrent("");
      setLockNew("");
      setLockConfirm("");
      setLockMsg({ kind: "ok", text: "Access lock disabled." });
    } catch (err) {
      setLockMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLockBusy(false);
    }
  };

  const handleClear = async () => {
    setClearing(true);
    setCacheMessage(null);
    try {
      await onClearCache();
      setCacheMessage("Feed & memory cache cleared.");
    } finally {
      setClearing(false);
    }
  };

  const mutedAndFlaggedCount = mutedTopics.length + flaggedChannels.length;
  const settingsTabs: Array<{
    id: SettingsTab;
    label: string;
    icon: typeof ShieldBan;
    badge?: string | null;
    badgeOn?: boolean;
  }> = [
    {
      id: "feeds",
      label: "Feeds & AI",
      icon: ShieldBan,
      badge: mutedAndFlaggedCount > 0 ? String(mutedAndFlaggedCount) : null,
    },
    { id: "playback", label: "Playback", icon: PlayCircle },
    { id: "interface", label: "Interface & Storage", icon: Sliders },
    {
      id: "smart_cache",
      label: "Smart Cache",
      icon: HardDrive,
      badge:
        smartCacheStatus && smartCacheStatus.readyCount > 0
          ? String(smartCacheStatus.readyCount)
          : scDraft.enabled
            ? "ON"
            : null,
      badgeOn: scDraft.enabled,
    },
    {
      id: "security",
      label: "Security & Lock",
      icon: Lock,
      badge: lockStatus.enabled ? "ON" : null,
      badgeOn: lockStatus.enabled,
    },
    { id: "updates", label: "Updates", icon: ArrowDownCircle },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % settingsTabs.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (idx - 1 + settingsTabs.length) % settingsTabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = settingsTabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = settingsTabs[nextIdx];
      setActiveTab(target.id);
      document.getElementById(`settings-tab-${target.id}`)?.focus();
    }
  };

  return (
    <div className="content-container settings-page">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>
            <Settings size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
            Settings
          </h1>
          <span className="pill-muted">Preferences saved locally</span>
        </div>

        <button className="ghost-toolbar-btn" onClick={onReset}>
          <RotateCcw size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
          Reset defaults
        </button>
      </div>

      <div className="settings-tabs-shell">
        <ScrollableBar className="settings-tabs-bar" ariaLabel="Settings sections">
          <div className="settings-tabs-list" role="tablist" aria-label="Settings categories">
            {settingsTabs.map((tab, idx) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`settings-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`settings-panel-${tab.id}`}
                  tabIndex={isActive ? 0 : -1}
                  className={`settings-tab-btn ${isActive ? "settings-tab-btn-active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`settings-tab-badge ${tab.badgeOn ? "settings-tab-badge-on" : ""}`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </ScrollableBar>
      </div>

      {/* AI Video Filter & Feed */}
      {activeTab === "feeds" && (
      <div
        id="settings-panel-feeds"
        role="tabpanel"
        aria-labelledby="settings-tab-feeds"
        className="settings-panel"
      >
      <section className="settings-card">
        <div className="settings-card-header">
          <ShieldBan size={16} />
          <h2>AI Video Filter &amp; Feeds</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Hide AI-generated videos</div>
            <div className="settings-desc">
              Automatically removes videos flagged with YouTube&apos;s &ldquo;Altered or synthetic
              content&rdquo; disclosure from Home, Subscriptions, Channels, and Search.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.hideAiVideos}
              onChange={(e) => onUpdate({ hideAiVideos: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Strict AI title keyword filter</div>
            <div className="settings-desc">
              Also hides videos containing explicit tags like <code>[AI]</code>,{" "}
              <code>AI generated</code>, <code>AI cover</code>, <code>Sora</code>, or{" "}
              <code>Midjourney</code> in the title.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.strictAiKeywords}
              disabled={!prefs.hideAiVideos}
              onChange={(e) => onUpdate({ strictAiKeywords: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Hide Shorts by default</div>
            <div className="settings-desc">
              Start Home and Subscriptions with YouTube Shorts hidden.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.hideShortsDefault}
              onChange={(e) => onUpdate({ hideShortsDefault: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Video preview on mouse hover</div>
            <div className="settings-desc">
              Plays a muted inline preview after hovering over a video card briefly (pauses
              automatically while scrolling for smooth performance).
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.hoverVideoPreview}
              onChange={(e) => onUpdate({ hoverVideoPreview: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Default Homepage mode</div>
            <div className="settings-desc">
              Choose which feed loads when you open yt-rust.
            </div>
          </div>
          <select
            className="settings-select"
            value={prefs.defaultHomeMode}
            onChange={(e) => onUpdate({ defaultHomeMode: e.target.value as HomeFeedMode })}
          >
            <option value="for_you">For You</option>
            <option value="subscriptions">Subscriptions</option>
            <option value="selected_channels">Selected Channels</option>
          </select>
        </div>

        {flaggedChannels.length > 0 && (
          <div className="settings-row settings-row-col">
            <div className="settings-label">
              Flagged AI Channels ({flaggedChannels.length})
            </div>
            <div className="flagged-channels-list">
              {flaggedChannels.map((ch) => (
                <div key={ch.channelId} className="flagged-channel-item">
                  <span>{ch.title}</span>
                  <button
                    type="button"
                    className="ghost-toolbar-btn compact-clear-btn"
                    onClick={() => {
                      void flagChannelAi(ch.channelId, ch.title, false).then(setFlaggedChannels);
                    }}
                  >
                    Unflag
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="settings-row settings-row-col">
          <div className="settings-label">
            <Ban size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
            Muted Topics ({mutedTopics.length})
          </div>
          <div className="settings-desc">
            Videos matching any muted topic phrase are hidden across Home, Subscriptions,
            Channels, Search, and Watch recommendations.
          </div>
          <div className="topic-custom-row">
            <input
              className="filter-input topic-custom-input"
              placeholder="Add a topic to hide (e.g. drama, politics)..."
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newTopic.trim()) {
                  onAddMutedTopic(newTopic.trim());
                  setNewTopic("");
                }
              }}
            />
            <button
              type="button"
              className="ghost-toolbar-btn"
              disabled={!newTopic.trim()}
              onClick={() => {
                onAddMutedTopic(newTopic.trim());
                setNewTopic("");
              }}
            >
              Add Topic
            </button>
          </div>
          {mutedTopics.length > 0 && (
            <div className="flagged-channels-list">
              {mutedTopics.map((item) => (
                <div key={item.topic} className="flagged-channel-item">
                  <span>{item.topic}</span>
                  <button
                    type="button"
                    className="ghost-toolbar-btn compact-clear-btn"
                    onClick={() => onRemoveMutedTopic(item.topic)}
                  >
                    Unmute
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
      </div>
      )}

      {/* Playback */}
      {activeTab === "playback" && (
      <div
        id="settings-panel-playback"
        role="tabpanel"
        aria-labelledby="settings-tab-playback"
        className="settings-panel"
      >
      <section className="settings-card">
        <div className="settings-card-header">
          <PlayCircle size={16} />
          <h2>Playback</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Auto-resume watched videos</div>
            <div className="settings-desc">
              Continue playing from your last saved timestamp automatically.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.autoResume}
              onChange={(e) => onUpdate({ autoResume: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Confirm before switching videos</div>
            <div className="settings-desc">
              Shows a popup when you click a new video while another video is already playing,
              preventing accidental clicks while browsing Home.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.confirmBeforeSwitchVideo}
              onChange={(e) => onUpdate({ confirmBeforeSwitchVideo: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Minimize to Mini-Player on navigation</div>
            <div className="settings-desc">
              Keep playback running in a floating corner player when browsing other pages.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.minimizeOnNavigate}
              onChange={(e) => onUpdate({ minimizeOnNavigate: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>
      </section>
      </div>
      )}

      {/* Interface & Data */}
      {activeTab === "interface" && (
      <div
        id="settings-panel-interface"
        role="tabpanel"
        aria-labelledby="settings-tab-interface"
        className="settings-panel"
      >
      <section className="settings-card">
        <div className="settings-card-header">
          <Sliders size={16} />
          <h2>Interface &amp; Storage</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Start with sidebar collapsed</div>
            <div className="settings-desc">Maximize screen space on launch.</div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.startCollapsed}
              onChange={(e) => onUpdate({ startCollapsed: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">
              <Code2 size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              Developer mode
            </div>
            <div className="settings-desc">
              Show developer-only sidebar items (<code>Changelog</code>, <code>Code Stats</code>,{" "}
              <code>Roadmap &amp; Status</code>) and Home toolbar shortcuts. Disabled by default
              for a cleaner viewer experience.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.developerMode}
              onChange={(e) => onUpdate({ developerMode: e.target.checked })}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row settings-row-col">
          <div>
            <div className="settings-label">Sidebar menu items</div>
            <div className="settings-desc">
              Toggle optional navigation items on or off. <code>Home</code> and{" "}
              <code>Settings</code> stay pinned.
            </div>
          </div>
          <div className="sidebar-toggle-grid">
            {[
              ...USER_NAV_ITEMS.filter((i) => !i.pinned),
              ...(prefs.developerMode ? DEV_NAV_ITEMS : []),
            ].map((item) => {
              const hidden = prefs.hiddenNavItems.includes(item.id);
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`chip-button sidebar-toggle-chip ${!hidden ? "chip-active" : ""}`}
                  onClick={() => {
                    const next = hidden
                      ? prefs.hiddenNavItems.filter((id: NavSection) => id !== item.id)
                      : [...prefs.hiddenNavItems, item.id];
                    onUpdate({ hiddenNavItems: next });
                  }}
                >
                  {!hidden ? <Check size={12} /> : <Icon size={12} />}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Stats for nerds</div>
            <div className="settings-desc">
              Show technical latency &amp; cache badges (e.g.{" "}
              <code>Live InnerTube · 385.8 ms</code>) on Home and Search. Disabled by default.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={prefs.statsForNerds}
              onChange={(e) =>
                onUpdate({ statsForNerds: e.target.checked, showLatencyPill: e.target.checked })
              }
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Clear feed &amp; memory cache</div>
            <div className="settings-desc">
              Frees L1 moka and cached feed lists while keeping your login and watch history.
              {cacheMessage && <span className="text-green"> · {cacheMessage}</span>}
            </div>
          </div>
          <button
            className="ghost-toolbar-btn"
            onClick={() => void handleClear()}
            disabled={clearing}
          >
            <Trash2 size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
            {clearing ? "Clearing..." : "Clear Cache"}
          </button>
        </div>

        <div className="settings-row settings-row-col">
          <div className="resource-log-header">
            <div>
              <div className="settings-label">
                <Activity size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                Resource Usage &amp; Savings Log
              </div>
              <div className="settings-desc">
                Zero-runtime CSS + memoized <code>React.memo</code> cards + Rust WAL cache.
                Snapshots auto-append to <code>resources.log</code> on startup and every 5 minutes.
              </div>
            </div>
            <button
              type="button"
              className="ghost-toolbar-btn"
              disabled={loggingStats}
              onClick={() => {
                setLoggingStats(true);
                void logResourceStats("manual")
                  .then((snap) => {
                    if (snap) setResourceSnap(snap);
                  })
                  .finally(() => setLoggingStats(false));
              }}
            >
              {loggingStats ? "Logging..." : "Log Snapshot"}
            </button>
          </div>
          {resourceSnap && (
            <div className="resource-stats-box mono">
              <div className="resource-stats-grid">
                <div><span>Process RSS</span><strong>{resourceSnap.rssMb.toFixed(1)} MB</strong></div>
                <div><span>Network Saved</span><strong className="text-green">{resourceSnap.estimatedSavedMb.toFixed(2)} MB</strong></div>
                <div><span>L1 Cache Hit</span><strong>{resourceSnap.l1HitRatePercent.toFixed(1)}%</strong></div>
                <div><span>Proxy RAM</span><strong>{resourceSnap.proxyCachedMb.toFixed(2)} MB</strong></div>
                <div><span>Disk Thumbs</span><strong>{resourceSnap.thumbnailCacheMb.toFixed(2)} MB</strong></div>
                <div><span>SQLite WAL</span><strong>{resourceSnap.sqliteDbMb.toFixed(2)} MB</strong></div>
              </div>
              <div className="resource-log-path">Log file: {resourceSnap.logFilePath}</div>
            </div>
          )}
        </div>

        <div className="settings-row settings-row-col">
          <div className="settings-label">
            <Download size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
            Import / Export YouTube Data
          </div>
          <div className="settings-desc">
            Export a full <code>yt-rust</code> backup (<code>.json</code>: subscriptions, history,
            Want to Watch, likes, muted topics, AI flags &amp; preferences) or portable{" "}
            <code>subscriptions.csv</code>. Import accepts a <code>yt-rust</code> backup or Google
            Takeout (<code>subscriptions.csv</code> / <code>watch-history.json</code>).
          </div>

          <div className="settings-inline-actions">
            <button
              type="button"
              className="primary-btn compact-btn"
              disabled={transferBusy}
              onClick={() => void handleExportJson()}
            >
              <Download size={13} />
              <span>Export Backup (.json)</span>
            </button>
            <button
              type="button"
              className="chip-button"
              disabled={transferBusy}
              onClick={() => void handleExportCsv()}
            >
              <Download size={13} />
              <span>Export Subscriptions (.csv)</span>
            </button>
          </div>

          <div className="settings-inline-actions">
            <select
              className="settings-select"
              value={importMode}
              aria-label="Import mode"
              onChange={(e) => setImportMode(e.target.value as "merge" | "replace")}
            >
              <option value="merge">Merge with existing data</option>
              <option value="replace">Replace existing data</option>
            </select>

            <input
              ref={importInputRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportFile(file);
              }}
            />
            <button
              type="button"
              className="chip-button"
              disabled={transferBusy}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={13} />
              <span>{transferBusy ? "Processing…" : "Import File (.json / .csv)"}</span>
            </button>
          </div>

          {transferMsg && (
            <div
              className={`updater-overall ${transferMsg.kind === "ok" ? "updater-overall-ok" : "updater-overall-error"}`}
            >
              <span className="updater-overall-text">{transferMsg.text}</span>
            </div>
          )}
        </div>

        <div className="settings-row settings-row-col">
          <div className="settings-label">
            <RotateCcw size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
            Reset local account data
          </div>
          <div className="settings-desc">
            Wipes the active account&apos;s local subscriptions, watch history, Want to Watch,
            ratings, muted topics, AI flags &amp; overrides, AI channel playlists, cached feeds,
            and local home/search filters. Keeps your login, PIN/password lock, 9router config,
            and downloaded videos intact.
          </div>

          {!resetConfirmOpen ? (
            <div className="settings-inline-actions">
              <button
                type="button"
                className="ghost-toolbar-btn settings-danger-btn"
                disabled={resetBusy}
                onClick={() => {
                  setResetMsg(null);
                  setResetConfirmOpen(true);
                }}
              >
                <Trash2 size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
                Reset Local Data
              </button>
            </div>
          ) : (
            <div className="settings-inline-actions">
              <button
                type="button"
                className="ghost-toolbar-btn settings-danger-btn"
                disabled={resetBusy}
                onClick={() => void handleResetLocalAccountData()}
              >
                <Trash2 size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
                {resetBusy ? "Resetting…" : "Confirm Reset"}
              </button>
              <button
                type="button"
                className="chip-button"
                disabled={resetBusy}
                onClick={() => setResetConfirmOpen(false)}
              >
                Cancel
              </button>
            </div>
          )}

          {resetMsg && (
            <div
              className={`updater-overall ${resetMsg.kind === "ok" ? "updater-overall-ok" : "updater-overall-error"}`}
            >
              <span className="updater-overall-text">{resetMsg.text}</span>
            </div>
          )}
        </div>

        {isAuthenticated && (
          <div className="settings-row">
            <div>
              <div className="settings-label">Sign out of Google account</div>
              <div className="settings-desc">
                Removes local session file and wipes user tables in SQLite.
              </div>
            </div>
            <button className="ghost-toolbar-btn settings-danger-btn" onClick={onSignOut}>
              <LogOut size={13} style={{ marginRight: 6, verticalAlign: "-2px" }} />
              Sign Out
            </button>
          </div>
        )}
      </section>
      </div>
      )}

      {/* Smart Video Cache (AI 9router) */}
      {activeTab === "smart_cache" && (
      <div
        id="settings-panel-smart_cache"
        role="tabpanel"
        aria-labelledby="settings-tab-smart_cache"
        className="settings-panel"
      >
      <section className="settings-card">
        <div className="settings-card-header">
          <HardDrive size={16} />
          <h2>Smart Video Cache (AI 9router)</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Enable AI Smart Downloads</div>
            <div className="settings-desc">
              Use your OpenAI-compatible <strong>9router</strong> endpoint to automatically select
              and cache unwatched videos locally for instant offline playback.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={scDraft.enabled}
              onChange={(e) => setScDraft((d) => ({ ...d, enabled: e.target.checked }))}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row settings-row-col">
          <div className="settings-form-grid">
            <label className="settings-field">
              <span>9router Base URL</span>
              <input
                type="url"
                className="settings-input mono"
                value={scDraft.routerBaseUrl}
                placeholder="http://localhost:20128/v1"
                onChange={(e) => setScDraft((d) => ({ ...d, routerBaseUrl: e.target.value }))}
              />
            </label>

            <label className="settings-field">
              <span>9router Model / Combo</span>
              <input
                type="text"
                className="settings-input mono"
                value={scDraft.routerModel}
                placeholder="auto"
                onChange={(e) => setScDraft((d) => ({ ...d, routerModel: e.target.value }))}
              />
            </label>

            <label className="settings-field settings-field-wide">
              <span>API Key (optional)</span>
              <div className="settings-secret-wrap">
                <input
                  type={showRouterKey ? "text" : "password"}
                  className="settings-input mono"
                  value={scDraft.routerApiKey}
                  placeholder="sk-..."
                  onChange={(e) => setScDraft((d) => ({ ...d, routerApiKey: e.target.value }))}
                />
                <button
                  type="button"
                  className="icon-button-xs"
                  onClick={() => setShowRouterKey((v) => !v)}
                  aria-label={showRouterKey ? "Hide API key" : "Show API key"}
                >
                  {showRouterKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </label>
          </div>

          <div className="settings-inline-actions">
            <button
              type="button"
              className="chip-button"
              disabled={scTesting}
              onClick={() => void handleTestRouter()}
            >
              <Sparkles size={13} className={scTesting ? "spin" : ""} />
              <span>{scTesting ? "Testing…" : "Test 9router"}</span>
            </button>
            <span className="updater-meta-badge">
              {smartCacheStatus?.ffmpegAvailable
                ? "ffmpeg detected (720p/1080p)"
                : "ffmpeg missing (360p MP4 fallback)"}
            </span>
          </div>

          {scTestResult && (
            <div
              className={`updater-overall ${scTestResult.ok ? "updater-overall-ok" : "updater-overall-error"}`}
            >
              <span className="updater-overall-text">
                {scTestResult.message}
                {scTestResult.latencyMs > 0 ? ` (${scTestResult.latencyMs} ms)` : ""}
              </span>
            </div>
          )}
          {scTestResult?.sampleModels && scTestResult.sampleModels.length > 0 && (
            <div className="router-models-strip mono">
              {scTestResult.sampleModels.map((m) => (
                <button
                  key={m}
                  type="button"
                  className="chip-button router-model-chip"
                  onClick={() => setScDraft((d) => ({ ...d, routerModel: m }))}
                  title="Use this model"
                >
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="settings-row settings-row-col">
          <label className="settings-field settings-field-full">
            <span>Custom AI Selection Prompt (optional)</span>
            <textarea
              className="settings-textarea"
              rows={2}
              placeholder="e.g. Prioritize deep-dive engineering talks, Rust tutorials, and science documentaries under 30 minutes."
              value={scDraft.customPrompt}
              onChange={(e) => setScDraft((d) => ({ ...d, customPrompt: e.target.value }))}
            />
          </label>
        </div>

        <div className="settings-row settings-row-col">
          <div className="settings-form-grid">
            <label className="settings-field">
              <span>Max Cached Videos</span>
              <input
                type="number"
                min={1}
                max={50}
                className="settings-input"
                value={scDraft.maxCachedVideos}
                onChange={(e) =>
                  setScDraft((d) => ({
                    ...d,
                    maxCachedVideos: Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                  }))
                }
              />
            </label>

            <label className="settings-field">
              <span>Max Storage (MB)</span>
              <input
                type="number"
                min={100}
                max={51200}
                step={100}
                className="settings-input"
                value={scDraft.maxStorageMb}
                onChange={(e) =>
                  setScDraft((d) => ({
                    ...d,
                    maxStorageMb: Math.max(100, Math.min(51200, Number(e.target.value) || 100)),
                  }))
                }
              />
            </label>

            <label className="settings-field">
              <span>Max Quality</span>
              <select
                className="settings-select"
                value={scDraft.maxQuality}
                onChange={(e) => setScDraft((d) => ({ ...d, maxQuality: e.target.value }))}
              >
                <option value="360p">360p (Progressive MP4)</option>
                <option value="720p">720p (ffmpeg mux if installed)</option>
                <option value="1080p">1080p (ffmpeg mux if installed)</option>
              </select>
            </label>

            <label className="settings-field">
              <span>Max Video Duration (min, 0 = any)</span>
              <input
                type="number"
                min={0}
                max={600}
                className="settings-input"
                value={scDraft.maxDurationMinutes}
                onChange={(e) =>
                  setScDraft((d) => ({
                    ...d,
                    maxDurationMinutes: Math.max(0, Math.min(600, Number(e.target.value) || 0)),
                  }))
                }
              />
            </label>

            <label className="settings-field">
              <span>Candidate Source Feed</span>
              <select
                className="settings-select"
                value={scDraft.sourceFeed}
                onChange={(e) => setScDraft((d) => ({ ...d, sourceFeed: e.target.value }))}
              >
                <option value="all">All (Want to Watch + Subs + Home)</option>
                <option value="want_to_watch">Want to Watch</option>
                <option value="subscriptions">Subscriptions</option>
                <option value="home">Home Feed</option>
              </select>
            </label>

            <label className="settings-field">
              <span>Auto-Run Interval</span>
              <select
                className="settings-select"
                value={scDraft.autoIntervalHours}
                onChange={(e) =>
                  setScDraft((d) => ({ ...d, autoIntervalHours: Number(e.target.value) }))
                }
              >
                <option value={0}>Manual only</option>
                <option value={1}>Every 1 hour</option>
                <option value={3}>Every 3 hours</option>
                <option value={6}>Every 6 hours</option>
                <option value={12}>Every 12 hours</option>
                <option value={24}>Daily (24 hours)</option>
              </select>
            </label>
          </div>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Auto-run on launch</div>
            <div className="settings-desc">Check and cache AI-picked videos ~20s after startup.</div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={scDraft.autoDownloadOnLaunch}
              onChange={(e) =>
                setScDraft((d) => ({ ...d, autoDownloadOnLaunch: e.target.checked }))
              }
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">Auto-evict watched videos</div>
            <div className="settings-desc">
              Remove cached files marked ≥85% watched first when reaching count or storage limits.
            </div>
          </div>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={scDraft.autoEvictWatched}
              onChange={(e) => setScDraft((d) => ({ ...d, autoEvictWatched: e.target.checked }))}
            />
            <span className="toggle-slider" />
          </label>
        </div>

        <div className="settings-row settings-row-col">
          <div className="smart-cache-storage-summary">
            <span className="muted-text mono">
              Cached: {smartCacheStatus?.readyCount ?? 0} ready ·{" "}
              {smartCacheStatus?.downloadingCount ?? 0} active ·{" "}
              {formatBytesMb(smartCacheStatus?.totalBytes ?? 0)} /{" "}
              {formatBytesMb(smartCacheStatus?.maxBytes ?? scDraft.maxStorageMb * 1024 * 1024)}
            </span>
            <div className="smart-cache-storage-track">
              <div
                className="smart-cache-storage-fill"
                style={{
                  width: `${
                    smartCacheStatus && smartCacheStatus.maxBytes > 0
                      ? Math.min(
                          100,
                          Math.round((smartCacheStatus.totalBytes / smartCacheStatus.maxBytes) * 100),
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          <div className="settings-inline-actions">
            <button
              type="button"
              className="primary-btn compact-btn"
              disabled={scSaving}
              onClick={() => void handleSaveSmartCache()}
            >
              {scSaving ? "Saving…" : "Save Smart Cache Settings"}
            </button>
            <button
              type="button"
              className="chip-button"
              disabled={runningSmartDownload}
              onClick={() => void onRunSmartDownload()}
            >
              <Sparkles size={13} className={runningSmartDownload ? "spin" : ""} />
              <span>{runningSmartDownload ? "Running AI…" : "Run AI Smart Download Now"}</span>
            </button>
            <button
              type="button"
              className="ghost-toolbar-btn settings-danger-btn"
              onClick={() => void onClearSmartCache()}
            >
              <Trash2 size={13} />
              <span>Clear Video Cache</span>
            </button>
          </div>
          {scSaveMsg && <div className="settings-desc text-green">{scSaveMsg}</div>}
          {smartDownloadMessage && <div className="settings-desc">{smartDownloadMessage}</div>}
        </div>
      </section>
      </div>
      )}

      {/* Security & Access Lock (PIN / Password) */}
      {activeTab === "security" && (
      <div
        id="settings-panel-security"
        role="tabpanel"
        aria-labelledby="settings-tab-security"
        className="settings-panel"
      >
      <section className="settings-card">
        <div className="settings-card-header">
          <Lock size={16} />
          <h2>Security &amp; Access Lock (PIN / Password)</h2>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-label">
              Status:{" "}
              <span className={lockStatus.enabled ? "text-green" : "muted-text"}>
                {lockStatus.enabled
                  ? `Enabled (${lockStatus.mode === "pin" ? "PIN" : "Password"})`
                  : "Disabled"}
              </span>
            </div>
            <div className="settings-desc">
              {lockStatus.envManaged
                ? "Managed via YT_ACCESS_PIN / YT_ACCESS_PASSWORD environment variable on this server."
                : "Require a PIN (4–8 digits) or Password to access yt-rust on launch or over the web."}
            </div>
          </div>
          {lockStatus.enabled && (
            <button type="button" className="chip-button" onClick={onLockNow}>
              <Lock size={13} />
              <span>Lock Now</span>
            </button>
          )}
        </div>

        {!lockStatus.envManaged && (
          <div className="settings-row settings-row-col">
            <div className="settings-form-grid">
              <label className="settings-field">
                <span>Lock Mode</span>
                <select
                  className="settings-select"
                  value={lockMode}
                  onChange={(e) => setLockMode(e.target.value as "pin" | "password")}
                >
                  <option value="pin">PIN (4–8 digits)</option>
                  <option value="password">Password (4+ characters)</option>
                </select>
              </label>

              <label className="settings-field">
                <span>Auto-Lock After Inactivity</span>
                <select
                  className="settings-select"
                  value={lockAutoMinutes}
                  onChange={(e) => setLockAutoMinutes(Number(e.target.value))}
                >
                  <option value={0}>Off (manual / on launch)</option>
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={60}>60 minutes</option>
                </select>
              </label>

              {lockStatus.enabled && (
                <label className="settings-field settings-field-wide">
                  <span>Current {lockStatus.mode === "pin" ? "PIN" : "Password"}</span>
                  <input
                    type="password"
                    className="settings-input"
                    value={lockCurrent}
                    placeholder="Required to change or disable"
                    onChange={(e) => setLockCurrent(e.target.value)}
                  />
                </label>
              )}

              <label className="settings-field">
                <span>New {lockMode === "pin" ? "PIN" : "Password"}</span>
                <input
                  type="password"
                  inputMode={lockMode === "pin" ? "numeric" : "text"}
                  className="settings-input"
                  value={lockNew}
                  placeholder={lockMode === "pin" ? "4–8 digits" : "At least 4 chars"}
                  onChange={(e) => setLockNew(e.target.value)}
                />
              </label>

              <label className="settings-field">
                <span>Confirm {lockMode === "pin" ? "PIN" : "Password"}</span>
                <input
                  type="password"
                  inputMode={lockMode === "pin" ? "numeric" : "text"}
                  className="settings-input"
                  value={lockConfirm}
                  placeholder="Re-enter to confirm"
                  onChange={(e) => setLockConfirm(e.target.value)}
                />
              </label>
            </div>

            <div className="settings-inline-actions">
              <button
                type="button"
                className="primary-btn compact-btn"
                disabled={lockBusy || lockNew.trim().length < 4}
                onClick={() => void handleConfigureLock()}
              >
                <Lock size={13} />
                <span>
                  {lockBusy
                    ? "Saving…"
                    : lockStatus.enabled
                      ? "Update Access Lock"
                      : "Enable Access Lock"}
                </span>
              </button>
              {lockStatus.enabled && (
                <button
                  type="button"
                  className="ghost-toolbar-btn settings-danger-btn"
                  disabled={lockBusy || !lockCurrent.trim()}
                  onClick={() => void handleDisableLock()}
                >
                  Disable Lock
                </button>
              )}
            </div>

            {lockMsg && (
              <div
                className={`updater-overall ${lockMsg.kind === "ok" ? "updater-overall-ok" : "updater-overall-error"}`}
              >
                <span className="updater-overall-text">{lockMsg.text}</span>
              </div>
            )}
          </div>
        )}
      </section>
      </div>
      )}

      {/* Auto-Updater & GitHub Status */}
      {activeTab === "updates" && (
      <div
        id="settings-panel-updates"
        role="tabpanel"
        aria-labelledby="settings-tab-updates"
        className="settings-panel"
      >
      <section className="settings-card">
        <div className="settings-card-header">
          <ArrowDownCircle size={16} />
          <h2>Auto-Updater &amp; GitHub Status</h2>
        </div>
        <div className="settings-row settings-row-col">
          <div className="settings-desc">
            Verify whether GitHub Releases, the signed <code>latest.json</code> manifest, and
            Tauri&apos;s updater plugin are reachable and configured properly for this build.
          </div>
          <UpdaterStatusPanel />
        </div>
      </section>
      </div>
      )}
    </div>
  );
}
