import { useEffect, useRef, useState } from "react";
import type { SvgIconComponent } from "@mui/icons-material";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import BlockIcon from "@mui/icons-material/Block";
import CheckIcon from "@mui/icons-material/Check";
import CloudDownloadOutlinedIcon from "@mui/icons-material/CloudDownloadOutlined";
import CodeIcon from "@mui/icons-material/Code";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import InstallDesktopOutlinedIcon from "@mui/icons-material/InstallDesktopOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import MonitorHeartOutlinedIcon from "@mui/icons-material/MonitorHeartOutlined";
import PlayCircleOutlineOutlinedIcon from "@mui/icons-material/PlayCircleOutlineOutlined";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SettingsBrightnessOutlinedIcon from "@mui/icons-material/SettingsBrightnessOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import TuneIcon from "@mui/icons-material/Tune";
import UploadOutlinedIcon from "@mui/icons-material/UploadOutlined";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import { useColorScheme } from "@mui/material/styles";
import Switch from "@mui/material/Switch";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import {
  configureAccessLock,
  disableAccessLock,
  exportSubscriptionsCsv,
  exportYoutubeData,
  flagChannelAi,
  getGoogleImportStatus,
  importYoutubeData,
  listBlockedChannels,
  listFlaggedAiChannels,
  logResourceStats,
  resetLocalAccountData,
  saveSmartCacheConfig,
  setBlockedChannel,
  test9RouterConnection,
} from "../../lib/ipc";
import { extractTakeoutZip } from "../../lib/takeoutZip";
import { canInstallPwa, isStandalonePwa, promptPwaInstall, subscribePwaInstall } from "../../lib/pwa";
import { FONT_MONO } from "../../theme";
import type {
  AccessLockStatus,
  BlockedChannel,
  DataImportSummary,
  DataResetSummary,
  FlaggedAiChannel,
  GoogleImportSummary,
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

type SettingsTab =
  | "feeds"
  | "playback"
  | "interface"
  | "smart_cache"
  | "security";

const STORAGE_SETTINGS_TAB = "yt-rust:settings-tab";

const VALID_SETTINGS_TABS: SettingsTab[] = [
  "feeds",
  "playback",
  "interface",
  "smart_cache",
  "security",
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
  onOpenGoogleImport?: () => void;
  blockedChannels?: BlockedChannel[];
  onBlockedChannelsChange?: (next: BlockedChannel[]) => void;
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

function SettingRow({
  title,
  description,
  control,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  control: React.ReactNode;
}) {
  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={1.5}
      sx={{
        alignItems: { xs: "flex-start", sm: "center" },
        justifyContent: "space-between",
        py: 1.5,
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        {description && (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25 }}>
            {description}
          </Typography>
        )}
      </Box>
      <Box sx={{ flexShrink: 0 }}>{control}</Box>
    </Stack>
  );
}

function SectionCard({
  icon: Icon,
  title,
  children,
}: {
  icon: SvgIconComponent;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, bgcolor: "background.card" }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1.5 }}>
        <Icon fontSize="small" color="primary" />
        <Typography variant="h6" component="h2" sx={{ fontWeight: 700, fontSize: 16 }}>
          {title}
        </Typography>
      </Stack>
      <Divider />
      <Stack divider={<Divider flexItem />}>{children}</Stack>
    </Paper>
  );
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
  onOpenGoogleImport,
  blockedChannels: blockedChannelsProp,
  onBlockedChannelsChange,
}: SettingsViewProps) {
  const { mode: colorMode, setMode: setColorMode } = useColorScheme();
  const [clearing, setClearing] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTab>(readInitialSettingsTab);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [flaggedChannels, setFlaggedChannels] = useState<FlaggedAiChannel[]>([]);
  const [blockedChannelsLocal, setBlockedChannelsLocal] = useState<BlockedChannel[]>([]);
  const [lastGoogleImport, setLastGoogleImport] = useState<GoogleImportSummary | null>(null);
  const [newTopic, setNewTopic] = useState("");
  const [resourceSnap, setResourceSnap] = useState<ResourceSnapshot | null>(null);
  const [loggingStats, setLoggingStats] = useState(false);

  const [scDraft, setScDraft] = useState<SmartCacheConfig>(
    smartCacheStatus?.config ?? DEFAULT_SMART_CACHE_CONFIG,
  );
  const [showRouterKey, setShowRouterKey] = useState(false);
  const [scSaving, setScSaving] = useState(false);
  const [scSaveMsg, setScSaveMsg] = useState<string | null>(null);
  const [scTesting, setScTesting] = useState(false);
  const [scTestResult, setScTestResult] = useState<RouterTestResult | null>(null);

  const [lockMode, setLockMode] = useState<"pin" | "password">(
    lockStatus.mode === "password" ? "password" : "pin",
  );
  const [lockAutoMinutes, setLockAutoMinutes] = useState(lockStatus.autoLockMinutes);
  const [lockCurrent, setLockCurrent] = useState("");
  const [lockNew, setLockNew] = useState("");
  const [lockConfirm, setLockConfirm] = useState("");
  const [lockBusy, setLockBusy] = useState(false);
  const [lockMsg, setLockMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferMsg, setTransferMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [pwaInstallable, setPwaInstallable] = useState(() => canInstallPwa());

  useEffect(() => subscribePwaInstall(() => setPwaInstallable(canInstallPwa())), []);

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
      let lastSummary: DataImportSummary | null = null;
      const notes: string[] = [];

      if (file.name.toLowerCase().endsWith(".zip")) {
        const extracted = await extractTakeoutZip(file);
        for (const entry of extracted) {
          const s = await importYoutubeData(entry.content, importMode);
          lastSummary = s;
          notes.push(`${entry.name}: ${s.message}`);
        }
      } else {
        const content = await file.text();
        const summary = await importYoutubeData(content, importMode);
        lastSummary = summary;
        notes.push(summary.message);
      }

      if (lastSummary?.preferences && typeof lastSummary.preferences === "object") {
        const bundle = lastSummary.preferences as Record<string, unknown>;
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
      if (lastSummary) await onDataImported?.(lastSummary);
      setTransferMsg({ kind: "ok", text: notes.join(" · ") });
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
    void listBlockedChannels().then(setBlockedChannelsLocal);
    void getGoogleImportStatus().then((st) => setLastGoogleImport(st.lastImport));
    void logResourceStats("settings_open").then(setResourceSnap);
  }, []);

  const visibleBlockedChannels = blockedChannelsProp ?? blockedChannelsLocal;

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
    icon: SvgIconComponent;
    badge?: string | null;
    badgeOn?: boolean;
  }> = [
    {
      id: "feeds",
      label: "Feeds & AI",
      icon: BlockIcon,
      badge: mutedAndFlaggedCount > 0 ? String(mutedAndFlaggedCount) : null,
    },
    { id: "playback", label: "Playback", icon: PlayCircleOutlineOutlinedIcon },
    { id: "interface", label: "Interface & Storage", icon: TuneIcon },
    {
      id: "smart_cache",
      label: "Smart Cache",
      icon: StorageOutlinedIcon,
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
      icon: LockOutlinedIcon,
      badge: lockStatus.enabled ? "ON" : null,
      badgeOn: lockStatus.enabled,
    },
  ];

  const storagePct =
    smartCacheStatus && smartCacheStatus.maxBytes > 0
      ? Math.min(100, Math.round((smartCacheStatus.totalBytes / smartCacheStatus.maxBytes) * 100))
      : 0;

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 960, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <SettingsOutlinedIcon color="primary" />
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            Settings
          </Typography>
          <Chip size="small" variant="outlined" label="Preferences saved locally" />
        </Stack>

        <Button
          size="small"
          color="inherit"
          startIcon={<RestartAltIcon fontSize="small" />}
          onClick={onReset}
        >
          Reset defaults
        </Button>
      </Stack>

      <Paper variant="outlined" sx={{ bgcolor: "background.card", borderRadius: 3 }}>
        <Tabs
          value={activeTab}
          onChange={(_, val) => setActiveTab(val as SettingsTab)}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label="Settings categories"
          sx={{ minHeight: 44, px: 1 }}
        >
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <Tab
                key={tab.id}
                value={tab.id}
                icon={<Icon sx={{ fontSize: 17 }} />}
                iconPosition="start"
                label={
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                    <span>{tab.label}</span>
                    {tab.badge && (
                      <Chip
                        size="small"
                        label={tab.badge}
                        color={tab.badgeOn ? "success" : "default"}
                        sx={{ height: 18, fontSize: 10.5, "& .MuiChip-label": { px: 0.6 } }}
                      />
                    )}
                  </Stack>
                }
                sx={{ minHeight: 44, textTransform: "none", fontWeight: 600 }}
              />
            );
          })}
        </Tabs>
      </Paper>

      {/* Feeds & AI */}
      {activeTab === "feeds" && (
        <SectionCard icon={BlockIcon} title="AI Video Filter & Feeds">
          <SettingRow
            title="Hide AI-generated videos"
            description="Automatically removes videos flagged with YouTube's “Altered or synthetic content” disclosure from Home, Subscriptions, Channels, and Search."
            control={
              <Switch
                checked={prefs.hideAiVideos}
                onChange={(e) => onUpdate({ hideAiVideos: e.target.checked })}
              />
            }
          />

          <SettingRow
            title="Strict AI title keyword filter"
            description={
              <>
                Also hides videos containing explicit tags like <code>[AI]</code>,{" "}
                <code>AI generated</code>, <code>AI cover</code>, <code>Sora</code>, or{" "}
                <code>Midjourney</code> in the title.
              </>
            }
            control={
              <Switch
                checked={prefs.strictAiKeywords}
                disabled={!prefs.hideAiVideos}
                onChange={(e) => onUpdate({ strictAiKeywords: e.target.checked })}
              />
            }
          />

          <SettingRow
            title="Hide Shorts by default"
            description="Start Home and Subscriptions with YouTube Shorts hidden."
            control={
              <Switch
                checked={prefs.hideShortsDefault}
                onChange={(e) => onUpdate({ hideShortsDefault: e.target.checked })}
              />
            }
          />

          <SettingRow
            title="Video preview on mouse hover"
            description="Plays a muted inline preview after hovering over a video card briefly (pauses automatically while scrolling)."
            control={
              <Switch
                checked={prefs.hoverVideoPreview}
                onChange={(e) => onUpdate({ hoverVideoPreview: e.target.checked })}
              />
            }
          />

          <SettingRow
            title="Default Homepage mode"
            description="Choose which feed loads when you open yt-rust."
            control={
              <TextField
                select
                size="small"
                value={prefs.defaultHomeMode}
                onChange={(e) => onUpdate({ defaultHomeMode: e.target.value as HomeFeedMode })}
                sx={{ minWidth: 190 }}
              >
                <MenuItem value="for_you">For You</MenuItem>
                <MenuItem value="subscriptions">Subscriptions</MenuItem>
                <MenuItem value="selected_channels">Selected Channels</MenuItem>
              </TextField>
            }
          />

          {visibleBlockedChannels.length > 0 && (
            <Box sx={{ py: 1.5 }}>
              <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
                Don&apos;t Recommend Channels ({visibleBlockedChannels.length})
              </Typography>
              <Stack spacing={0.75}>
                {visibleBlockedChannels.map((ch) => (
                  <Paper
                    key={ch.channelId}
                    variant="outlined"
                    sx={{ px: 1.5, py: 0.75, display: "flex", alignItems: "center", justifyContent: "space-between", bgcolor: "background.default" }}
                  >
                    <Typography variant="body2">{ch.title}</Typography>
                    <Button
                      size="small"
                      color="inherit"
                      onClick={() => {
                        void setBlockedChannel(ch.channelId, ch.title, false).then((next) => {
                          setBlockedChannelsLocal(next);
                          onBlockedChannelsChange?.(next);
                        });
                      }}
                    >
                      Unblock
                    </Button>
                  </Paper>
                ))}
              </Stack>
            </Box>
          )}

          {flaggedChannels.length > 0 && (
            <Box sx={{ py: 1.5 }}>
              <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
                Flagged AI Channels ({flaggedChannels.length})
              </Typography>
              <Stack spacing={0.75}>
                {flaggedChannels.map((ch) => (
                  <Paper
                    key={ch.channelId}
                    variant="outlined"
                    sx={{ px: 1.5, py: 0.75, display: "flex", alignItems: "center", justifyContent: "space-between", bgcolor: "background.default" }}
                  >
                    <Typography variant="body2">{ch.title}</Typography>
                    <Button
                      size="small"
                      color="inherit"
                      onClick={() => {
                        void flagChannelAi(ch.channelId, ch.title, false).then(setFlaggedChannels);
                      }}
                    >
                      Unflag
                    </Button>
                  </Paper>
                ))}
              </Stack>
            </Box>
          )}

          <Box sx={{ py: 1.5 }}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", mb: 0.5 }}>
              <BlockIcon sx={{ fontSize: 15, color: "text.secondary" }} />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Muted Topics ({mutedTopics.length})
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1.25 }}>
              Videos matching any muted topic phrase are hidden across Home, Subscriptions,
              Channels, Search, and Watch recommendations.
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField
                size="small"
                fullWidth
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
              <Button
                variant="outlined"
                color="inherit"
                disabled={!newTopic.trim()}
                onClick={() => {
                  onAddMutedTopic(newTopic.trim());
                  setNewTopic("");
                }}
                sx={{ flexShrink: 0 }}
              >
                Add Topic
              </Button>
            </Stack>
            {mutedTopics.length > 0 && (
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: "wrap", rowGap: 0.75, mt: 1.25 }}>
                {mutedTopics.map((item) => (
                  <Chip
                    key={item.topic}
                    label={item.topic}
                    size="small"
                    onDelete={() => onRemoveMutedTopic(item.topic)}
                  />
                ))}
              </Stack>
            )}
          </Box>
        </SectionCard>
      )}

      {/* Playback */}
      {activeTab === "playback" && (
        <SectionCard icon={PlayCircleOutlineOutlinedIcon} title="Playback">
          <SettingRow
            title="Auto-resume watched videos"
            description="Continue playing from your last saved timestamp automatically."
            control={
              <Switch
                checked={prefs.autoResume}
                onChange={(e) => onUpdate({ autoResume: e.target.checked })}
              />
            }
          />
          <SettingRow
            title="Confirm before switching videos"
            description="Shows a popup when you click a new video while another video is already playing."
            control={
              <Switch
                checked={prefs.confirmBeforeSwitchVideo}
                onChange={(e) => onUpdate({ confirmBeforeSwitchVideo: e.target.checked })}
              />
            }
          />
          <SettingRow
            title="Minimize to Mini-Player on navigation"
            description="Keep playback running in a floating corner player when browsing other pages."
            control={
              <Switch
                checked={prefs.minimizeOnNavigate}
                onChange={(e) => onUpdate({ minimizeOnNavigate: e.target.checked })}
              />
            }
          />
        </SectionCard>
      )}

      {/* Interface & Storage */}
      {activeTab === "interface" && (
        <SectionCard icon={TuneIcon} title="Interface & Storage">
          {(pwaInstallable || isStandalonePwa()) && (
            <SettingRow
              title="Install Web App (PWA)"
              description={
                isStandalonePwa()
                  ? "Running as an installed standalone Progressive Web App."
                  : "Install yt-rust on your device for a standalone window, app icon, and offline shell caching."
              }
              control={
                isStandalonePwa() ? (
                  <Chip size="small" color="success" variant="outlined" label="Installed" />
                ) : (
                  <Button
                    size="small"
                    variant="contained"
                    color="primary"
                    startIcon={<InstallDesktopOutlinedIcon fontSize="small" />}
                    onClick={() => void promptPwaInstall()}
                  >
                    Install App
                  </Button>
                )
              }
            />
          )}

          <SettingRow
            title="Appearance"
            description="Switch between Dark, Light, or follow your OS system theme."
            control={
              <ToggleButtonGroup
                exclusive
                size="small"
                value={colorMode ?? "dark"}
                onChange={(_, next) => {
                  if (next) setColorMode(next as "light" | "dark" | "system");
                }}
                aria-label="Color mode"
              >
                <ToggleButton value="light" sx={{ gap: 0.6, px: 1.5, textTransform: "none" }}>
                  <LightModeOutlinedIcon sx={{ fontSize: 16 }} />
                  <span>Light</span>
                </ToggleButton>
                <ToggleButton value="dark" sx={{ gap: 0.6, px: 1.5, textTransform: "none" }}>
                  <DarkModeOutlinedIcon sx={{ fontSize: 16 }} />
                  <span>Dark</span>
                </ToggleButton>
                <ToggleButton value="system" sx={{ gap: 0.6, px: 1.5, textTransform: "none" }}>
                  <SettingsBrightnessOutlinedIcon sx={{ fontSize: 16 }} />
                  <span>System</span>
                </ToggleButton>
              </ToggleButtonGroup>
            }
          />

          <SettingRow
            title="Start with sidebar collapsed"
            description="Maximize screen space on launch."
            control={
              <Switch
                checked={prefs.startCollapsed}
                onChange={(e) => onUpdate({ startCollapsed: e.target.checked })}
              />
            }
          />

          <SettingRow
            title={
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                <CodeIcon sx={{ fontSize: 15 }} />
                <span>Developer mode</span>
              </Stack>
            }
            description={
              <>
                Show developer-only sidebar items (<code>Changelog</code>, <code>Code Stats</code>,{" "}
                <code>Roadmap &amp; Status</code>) and Home toolbar shortcuts.
              </>
            }
            control={
              <Switch
                checked={prefs.developerMode}
                onChange={(e) => onUpdate({ developerMode: e.target.checked })}
              />
            }
          />

          <Box sx={{ py: 1.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              Sidebar menu items
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25, mb: 1.25 }}>
              Toggle optional navigation items on or off. <code>Home</code> and{" "}
              <code>Settings</code> stay pinned.
            </Typography>
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: "wrap", rowGap: 0.75 }}>
              {[
                ...USER_NAV_ITEMS.filter((i) => !i.pinned),
                ...(prefs.developerMode ? DEV_NAV_ITEMS : []),
              ].map((item) => {
                const hidden = prefs.hiddenNavItems.includes(item.id);
                const Icon = item.icon;
                return (
                  <Chip
                    key={item.id}
                    size="small"
                    icon={!hidden ? <CheckIcon sx={{ fontSize: 14 }} /> : <Icon sx={{ fontSize: 14 }} />}
                    label={item.label}
                    color={!hidden ? "primary" : "default"}
                    variant={!hidden ? "filled" : "outlined"}
                    onClick={() => {
                      const next = hidden
                        ? prefs.hiddenNavItems.filter((id: NavSection) => id !== item.id)
                        : [...prefs.hiddenNavItems, item.id];
                      onUpdate({ hiddenNavItems: next });
                    }}
                  />
                );
              })}
            </Stack>
          </Box>

          <SettingRow
            title="Stats for nerds"
            description={
              <>
                Show technical latency &amp; cache badges (e.g.{" "}
                <code>Live InnerTube · 385.8 ms</code>) on Home and Search.
              </>
            }
            control={
              <Switch
                checked={prefs.statsForNerds}
                onChange={(e) =>
                  onUpdate({ statsForNerds: e.target.checked, showLatencyPill: e.target.checked })
                }
              />
            }
          />

          <SettingRow
            title="Clear feed & memory cache"
            description={
              <>
                Frees L1 moka and cached feed lists while keeping your login and watch history.
                {cacheMessage && (
                  <Box component="span" sx={{ color: "success.main", ml: 0.5 }}>
                    · {cacheMessage}
                  </Box>
                )}
              </>
            }
            control={
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<DeleteOutlinedIcon fontSize="small" />}
                onClick={() => void handleClear()}
                disabled={clearing}
              >
                {clearing ? "Clearing..." : "Clear Cache"}
              </Button>
            }
          />

          <Box sx={{ py: 1.5 }}>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1}
              sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between", mb: resourceSnap ? 1.25 : 0 }}
            >
              <Box>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                  <MonitorHeartOutlinedIcon sx={{ fontSize: 15, color: "text.secondary" }} />
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    Resource Usage &amp; Savings Log
                  </Typography>
                </Stack>
                <Typography variant="caption" color="text.secondary">
                  Snapshots auto-append to <code>resources.log</code> on startup and every 5 minutes.
                </Typography>
              </Box>
              <Button
                size="small"
                variant="outlined"
                color="inherit"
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
              </Button>
            </Stack>
            {resourceSnap && (
              <Paper variant="outlined" sx={{ p: 1.5, bgcolor: "background.default" }}>
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                    gap: 1.25,
                    fontFamily: FONT_MONO,
                  }}
                >
                  {[
                    { label: "Process RSS", value: `${resourceSnap.rssMb.toFixed(1)} MB` },
                    { label: "Network Saved", value: `${resourceSnap.estimatedSavedMb.toFixed(2)} MB`, green: true },
                    { label: "L1 Cache Hit", value: `${resourceSnap.l1HitRatePercent.toFixed(1)}%` },
                    { label: "Proxy RAM", value: `${resourceSnap.proxyCachedMb.toFixed(2)} MB` },
                    { label: "Disk Thumbs", value: `${resourceSnap.thumbnailCacheMb.toFixed(2)} MB` },
                    { label: "SQLite WAL", value: `${resourceSnap.sqliteDbMb.toFixed(2)} MB` },
                  ].map((item) => (
                    <Box key={item.label}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                        {item.label}
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{
                          fontWeight: 700,
                          fontFamily: FONT_MONO,
                          color: item.green ? "success.main" : "text.primary",
                        }}
                      >
                        {item.value}
                      </Typography>
                    </Box>
                  ))}
                </Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1, fontFamily: FONT_MONO }}>
                  Log file: {resourceSnap.logFilePath}
                </Typography>
              </Paper>
            )}
          </Box>

          {onOpenGoogleImport && (
            <Box sx={{ py: 1.5, display: "flex", flexDirection: "column", gap: 1 }}>
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={1.25}
                sx={{ alignItems: { xs: "flex-start", sm: "center" }, justifyContent: "space-between" }}
              >
                <Box>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                    <CloudDownloadOutlinedIcon sx={{ fontSize: 16, color: "primary.main" }} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      Import from Google / YouTube Account
                    </Typography>
                  </Stack>
                  <Typography variant="caption" color="text.secondary">
                    One-time ephemeral import (zero stored Google cookies): profile, subscriptions,
                    watch history, likes, Watch Later, and playlists.
                  </Typography>
                  {lastGoogleImport && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.35 }}>
                      Last import ({new Date(lastGoogleImport.importedAt).toLocaleString()}):{" "}
                      {lastGoogleImport.subscriptionsImported} subs ·{" "}
                      {lastGoogleImport.historyImported} history ·{" "}
                      {lastGoogleImport.likedImported} liked ·{" "}
                      {lastGoogleImport.watchLaterImported} Watch Later ·{" "}
                      {lastGoogleImport.playlistsImported} playlists
                    </Typography>
                  )}
                </Box>
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  startIcon={<CloudDownloadOutlinedIcon fontSize="small" />}
                  onClick={onOpenGoogleImport}
                  sx={{ flexShrink: 0 }}
                >
                  Connect &amp; Import
                </Button>
              </Stack>
            </Box>
          )}

          <Box sx={{ py: 1.5, display: "flex", flexDirection: "column", gap: 1.25 }}>
            <Box>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                <DownloadOutlinedIcon sx={{ fontSize: 15, color: "text.secondary" }} />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  Import / Export YouTube Data
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                Export a full <code>yt-rust</code> backup (<code>.json</code>) or portable{" "}
                <code>subscriptions.csv</code>. Import accepts a backup or Google Takeout{" "}
                <code>.zip</code> / <code>.csv</code> / <code>.json</code>.
              </Typography>
            </Box>

            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
              <Button
                size="small"
                variant="contained"
                color="primary"
                disabled={transferBusy}
                startIcon={<DownloadOutlinedIcon fontSize="small" />}
                onClick={() => void handleExportJson()}
              >
                Export Backup (.json)
              </Button>
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                disabled={transferBusy}
                startIcon={<DownloadOutlinedIcon fontSize="small" />}
                onClick={() => void handleExportCsv()}
              >
                Export Subscriptions (.csv)
              </Button>
            </Stack>

            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
              <TextField
                select
                size="small"
                value={importMode}
                aria-label="Import mode"
                onChange={(e) => setImportMode(e.target.value as "merge" | "replace")}
                sx={{ minWidth: 210 }}
              >
                <MenuItem value="merge">Merge with existing data</MenuItem>
                <MenuItem value="replace">Replace existing data</MenuItem>
              </TextField>

              <input
                ref={importInputRef}
                type="file"
                accept=".zip,.json,.csv,application/zip,application/json,text/csv"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                }}
              />
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                disabled={transferBusy}
                startIcon={<UploadOutlinedIcon fontSize="small" />}
                onClick={() => importInputRef.current?.click()}
              >
                {transferBusy ? "Processing…" : "Import File (.zip / .json / .csv)"}
              </Button>
            </Stack>

            {transferMsg && (
              <Alert severity={transferMsg.kind === "ok" ? "success" : "error"} sx={{ py: 0.25 }}>
                {transferMsg.text}
              </Alert>
            )}
          </Box>

          <Box sx={{ py: 1.5, display: "flex", flexDirection: "column", gap: 1.25 }}>
            <Box>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                <RestartAltIcon sx={{ fontSize: 15, color: "text.secondary" }} />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  Reset local account data
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                Wipes the active account&apos;s local subscriptions, watch history, Want to Watch,
                ratings, muted topics, AI flags &amp; overrides, AI channel playlists, and cached
                feeds. Keeps login, lock, 9router config, and downloads intact.
              </Typography>
            </Box>

            <Stack direction="row" spacing={1}>
              {!resetConfirmOpen ? (
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  disabled={resetBusy}
                  startIcon={<DeleteOutlinedIcon fontSize="small" />}
                  onClick={() => {
                    setResetMsg(null);
                    setResetConfirmOpen(true);
                  }}
                >
                  Reset Local Data
                </Button>
              ) : (
                <>
                  <Button
                    size="small"
                    variant="contained"
                    color="error"
                    disabled={resetBusy}
                    startIcon={<DeleteOutlinedIcon fontSize="small" />}
                    onClick={() => void handleResetLocalAccountData()}
                  >
                    {resetBusy ? "Resetting…" : "Confirm Reset"}
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="inherit"
                    disabled={resetBusy}
                    onClick={() => setResetConfirmOpen(false)}
                  >
                    Cancel
                  </Button>
                </>
              )}
            </Stack>

            {resetMsg && (
              <Alert severity={resetMsg.kind === "ok" ? "success" : "error"} sx={{ py: 0.25 }}>
                {resetMsg.text}
              </Alert>
            )}
          </Box>

          {isAuthenticated && (
            <SettingRow
              title="Sign out of Google account"
              description="Removes local session file and wipes user tables in SQLite."
              control={
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  startIcon={<LogoutIcon fontSize="small" />}
                  onClick={onSignOut}
                >
                  Sign Out
                </Button>
              }
            />
          )}
        </SectionCard>
      )}

      {/* Smart Cache */}
      {activeTab === "smart_cache" && (
        <SectionCard icon={StorageOutlinedIcon} title="Smart Video Cache (AI 9router)">
          <SettingRow
            title="Enable AI Smart Downloads"
            description="Use your OpenAI-compatible 9router endpoint to automatically select and cache unwatched videos locally for instant offline playback."
            control={
              <Switch
                checked={scDraft.enabled}
                onChange={(e) => setScDraft((d) => ({ ...d, enabled: e.target.checked }))}
              />
            }
          />

          <Box sx={{ py: 1.5, display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                gap: 1.5,
              }}
            >
              <TextField
                size="small"
                type="url"
                label="9router Base URL"
                value={scDraft.routerBaseUrl}
                placeholder="http://localhost:20128/v1"
                onChange={(e) => setScDraft((d) => ({ ...d, routerBaseUrl: e.target.value }))}
                slotProps={{ input: { sx: { fontFamily: FONT_MONO, fontSize: 13 } } }}
              />

              <TextField
                size="small"
                label="9router Model / Combo"
                value={scDraft.routerModel}
                placeholder="auto"
                onChange={(e) => setScDraft((d) => ({ ...d, routerModel: e.target.value }))}
                slotProps={{ input: { sx: { fontFamily: FONT_MONO, fontSize: 13 } } }}
              />

              <TextField
                size="small"
                fullWidth
                type={showRouterKey ? "text" : "password"}
                label="API Key (optional)"
                value={scDraft.routerApiKey}
                placeholder="sk-..."
                onChange={(e) => setScDraft((d) => ({ ...d, routerApiKey: e.target.value }))}
                sx={{ gridColumn: { sm: "1 / -1" } }}
                slotProps={{
                  input: {
                    sx: { fontFamily: FONT_MONO, fontSize: 13 },
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          onClick={() => setShowRouterKey((v) => !v)}
                          aria-label={showRouterKey ? "Hide API key" : "Show API key"}
                        >
                          {showRouterKey ? (
                            <VisibilityOffIcon fontSize="small" />
                          ) : (
                            <VisibilityIcon fontSize="small" />
                          )}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
            </Box>

            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}>
              <Button
                size="small"
                variant="outlined"
                disabled={scTesting}
                startIcon={
                  scTesting ? (
                    <CircularProgress size={13} color="inherit" />
                  ) : (
                    <AutoAwesomeOutlinedIcon fontSize="small" />
                  )
                }
                onClick={() => void handleTestRouter()}
              >
                {scTesting ? "Testing…" : "Test 9router"}
              </Button>
              <Chip
                size="small"
                variant="outlined"
                color={smartCacheStatus?.ffmpegAvailable ? "success" : "warning"}
                label={
                  smartCacheStatus?.ffmpegAvailable
                    ? "ffmpeg detected (720p/1080p)"
                    : "ffmpeg missing (360p MP4 fallback)"
                }
              />
            </Stack>

            {scTestResult && (
              <Alert severity={scTestResult.ok ? "success" : "error"} sx={{ py: 0.25 }}>
                {scTestResult.message}
                {scTestResult.latencyMs > 0 ? ` (${scTestResult.latencyMs} ms)` : ""}
              </Alert>
            )}

            {scTestResult?.sampleModels && scTestResult.sampleModels.length > 0 && (
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: "wrap", rowGap: 0.75 }}>
                {scTestResult.sampleModels.map((m) => (
                  <Chip
                    key={m}
                    size="small"
                    variant="outlined"
                    label={m}
                    onClick={() => setScDraft((d) => ({ ...d, routerModel: m }))}
                    title="Use this model"
                    sx={{ fontFamily: FONT_MONO, fontSize: 11.5 }}
                  />
                ))}
              </Stack>
            )}
          </Box>

          <Box sx={{ py: 1.5 }}>
            <TextField
              fullWidth
              multiline
              rows={2}
              size="small"
              label="Custom AI Selection Prompt (optional)"
              placeholder="e.g. Prioritize deep-dive engineering talks, Rust tutorials, and science documentaries under 30 minutes."
              value={scDraft.customPrompt}
              onChange={(e) => setScDraft((d) => ({ ...d, customPrompt: e.target.value }))}
            />
          </Box>

          <Box
            sx={{
              py: 1.5,
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
              gap: 1.5,
            }}
          >
            <TextField
              size="small"
              type="number"
              label="Max Cached Videos"
              value={scDraft.maxCachedVideos}
              slotProps={{ htmlInput: { min: 1, max: 50 } }}
              onChange={(e) =>
                setScDraft((d) => ({
                  ...d,
                  maxCachedVideos: Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                }))
              }
            />

            <TextField
              size="small"
              type="number"
              label="Max Storage (MB)"
              value={scDraft.maxStorageMb}
              slotProps={{ htmlInput: { min: 100, max: 51200, step: 100 } }}
              onChange={(e) =>
                setScDraft((d) => ({
                  ...d,
                  maxStorageMb: Math.max(100, Math.min(51200, Number(e.target.value) || 100)),
                }))
              }
            />

            <TextField
              select
              size="small"
              label="Max Quality"
              value={scDraft.maxQuality}
              onChange={(e) => setScDraft((d) => ({ ...d, maxQuality: e.target.value }))}
            >
              <MenuItem value="360p">360p (Progressive MP4)</MenuItem>
              <MenuItem value="720p">720p (ffmpeg mux if installed)</MenuItem>
              <MenuItem value="1080p">1080p (ffmpeg mux if installed)</MenuItem>
            </TextField>

            <TextField
              size="small"
              type="number"
              label="Max Video Duration (min, 0 = any)"
              value={scDraft.maxDurationMinutes}
              slotProps={{ htmlInput: { min: 0, max: 600 } }}
              onChange={(e) =>
                setScDraft((d) => ({
                  ...d,
                  maxDurationMinutes: Math.max(0, Math.min(600, Number(e.target.value) || 0)),
                }))
              }
            />

            <TextField
              select
              size="small"
              label="Candidate Source Feed"
              value={scDraft.sourceFeed}
              onChange={(e) => setScDraft((d) => ({ ...d, sourceFeed: e.target.value }))}
            >
              <MenuItem value="all">All (Want to Watch + Subs + Home)</MenuItem>
              <MenuItem value="want_to_watch">Want to Watch</MenuItem>
              <MenuItem value="subscriptions">Subscriptions</MenuItem>
              <MenuItem value="home">Home Feed</MenuItem>
            </TextField>

            <TextField
              select
              size="small"
              label="Auto-Run Interval"
              value={scDraft.autoIntervalHours}
              onChange={(e) =>
                setScDraft((d) => ({ ...d, autoIntervalHours: Number(e.target.value) }))
              }
            >
              <MenuItem value={0}>Manual only</MenuItem>
              <MenuItem value={1}>Every 1 hour</MenuItem>
              <MenuItem value={3}>Every 3 hours</MenuItem>
              <MenuItem value={6}>Every 6 hours</MenuItem>
              <MenuItem value={12}>Every 12 hours</MenuItem>
              <MenuItem value={24}>Daily (24 hours)</MenuItem>
            </TextField>
          </Box>

          <SettingRow
            title="Auto-run on launch"
            description="Check and cache AI-picked videos ~20s after startup."
            control={
              <Switch
                checked={scDraft.autoDownloadOnLaunch}
                onChange={(e) =>
                  setScDraft((d) => ({ ...d, autoDownloadOnLaunch: e.target.checked }))
                }
              />
            }
          />

          <SettingRow
            title="Auto-evict watched videos"
            description="Remove cached files marked ≥85% watched first when reaching count or storage limits."
            control={
              <Switch
                checked={scDraft.autoEvictWatched}
                onChange={(e) => setScDraft((d) => ({ ...d, autoEvictWatched: e.target.checked }))}
              />
            }
          />

          <Box sx={{ py: 1.5, display: "flex", flexDirection: "column", gap: 1.25 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: FONT_MONO }}>
              Cached: {smartCacheStatus?.readyCount ?? 0} ready ·{" "}
              {smartCacheStatus?.downloadingCount ?? 0} active ·{" "}
              {formatBytesMb(smartCacheStatus?.totalBytes ?? 0)} /{" "}
              {formatBytesMb(smartCacheStatus?.maxBytes ?? scDraft.maxStorageMb * 1024 * 1024)}
            </Typography>
            <LinearProgress variant="determinate" value={storagePct} sx={{ height: 6, borderRadius: 99 }} />

            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
              <Button
                size="small"
                variant="contained"
                color="primary"
                disabled={scSaving}
                onClick={() => void handleSaveSmartCache()}
              >
                {scSaving ? "Saving…" : "Save Smart Cache Settings"}
              </Button>
              <Button
                size="small"
                variant="outlined"
                disabled={runningSmartDownload}
                startIcon={
                  runningSmartDownload ? (
                    <CircularProgress size={13} color="inherit" />
                  ) : (
                    <AutoAwesomeOutlinedIcon fontSize="small" />
                  )
                }
                onClick={() => void onRunSmartDownload()}
              >
                {runningSmartDownload ? "Running AI…" : "Run AI Smart Download Now"}
              </Button>
              <Button
                size="small"
                variant="outlined"
                color="error"
                startIcon={<DeleteOutlinedIcon fontSize="small" />}
                onClick={() => void onClearSmartCache()}
              >
                Clear Video Cache
              </Button>
            </Stack>

            {scSaveMsg && (
              <Typography variant="caption" sx={{ color: "success.main" }}>
                {scSaveMsg}
              </Typography>
            )}
            {smartDownloadMessage && (
              <Typography variant="caption" color="text.secondary">
                {smartDownloadMessage}
              </Typography>
            )}
          </Box>
        </SectionCard>
      )}

      {/* Security & Lock */}
      {activeTab === "security" && (
        <SectionCard icon={LockOutlinedIcon} title="Security & Access Lock (PIN / Password)">
          <SettingRow
            title={
              <>
                Status:{" "}
                <Box
                  component="span"
                  sx={{ color: lockStatus.enabled ? "success.main" : "text.secondary" }}
                >
                  {lockStatus.enabled
                    ? `Enabled (${lockStatus.mode === "pin" ? "PIN" : "Password"})`
                    : "Disabled"}
                </Box>
              </>
            }
            description={
              lockStatus.envManaged
                ? "Managed via YT_ACCESS_PIN / YT_ACCESS_PASSWORD environment variable on this server."
                : "Require a PIN (4–8 digits) or Password to access yt-rust on launch or over the web."
            }
            control={
              lockStatus.enabled ? (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<LockOutlinedIcon fontSize="small" />}
                  onClick={onLockNow}
                >
                  Lock Now
                </Button>
              ) : null
            }
          />

          {!lockStatus.envManaged && (
            <Box sx={{ py: 1.5, display: "flex", flexDirection: "column", gap: 1.5 }}>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                  gap: 1.5,
                }}
              >
                <TextField
                  select
                  size="small"
                  label="Lock Mode"
                  value={lockMode}
                  onChange={(e) => setLockMode(e.target.value as "pin" | "password")}
                >
                  <MenuItem value="pin">PIN (4–8 digits)</MenuItem>
                  <MenuItem value="password">Password (4+ characters)</MenuItem>
                </TextField>

                <TextField
                  select
                  size="small"
                  label="Auto-Lock After Inactivity"
                  value={lockAutoMinutes}
                  onChange={(e) => setLockAutoMinutes(Number(e.target.value))}
                >
                  <MenuItem value={0}>Off (manual / on launch)</MenuItem>
                  <MenuItem value={5}>5 minutes</MenuItem>
                  <MenuItem value={15}>15 minutes</MenuItem>
                  <MenuItem value={30}>30 minutes</MenuItem>
                  <MenuItem value={60}>60 minutes</MenuItem>
                </TextField>

                {lockStatus.enabled && (
                  <TextField
                    size="small"
                    type="password"
                    label={`Current ${lockStatus.mode === "pin" ? "PIN" : "Password"}`}
                    value={lockCurrent}
                    placeholder="Required to change or disable"
                    onChange={(e) => setLockCurrent(e.target.value)}
                    sx={{ gridColumn: { sm: "1 / -1" } }}
                  />
                )}

                <TextField
                  size="small"
                  type="password"
                  label={`New ${lockMode === "pin" ? "PIN" : "Password"}`}
                  value={lockNew}
                  placeholder={lockMode === "pin" ? "4–8 digits" : "At least 4 chars"}
                  slotProps={{ htmlInput: { inputMode: lockMode === "pin" ? "numeric" : "text" } }}
                  onChange={(e) => setLockNew(e.target.value)}
                />

                <TextField
                  size="small"
                  type="password"
                  label={`Confirm ${lockMode === "pin" ? "PIN" : "Password"}`}
                  value={lockConfirm}
                  placeholder="Re-enter to confirm"
                  slotProps={{ htmlInput: { inputMode: lockMode === "pin" ? "numeric" : "text" } }}
                  onChange={(e) => setLockConfirm(e.target.value)}
                />
              </Box>

              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  disabled={lockBusy || lockNew.trim().length < 4}
                  startIcon={<LockOutlinedIcon fontSize="small" />}
                  onClick={() => void handleConfigureLock()}
                >
                  {lockBusy
                    ? "Saving…"
                    : lockStatus.enabled
                      ? "Update Access Lock"
                      : "Enable Access Lock"}
                </Button>
                {lockStatus.enabled && (
                  <Button
                    size="small"
                    variant="outlined"
                    color="error"
                    disabled={lockBusy || !lockCurrent.trim()}
                    onClick={() => void handleDisableLock()}
                  >
                    Disable Lock
                  </Button>
                )}
              </Stack>

              {lockMsg && (
                <Alert severity={lockMsg.kind === "ok" ? "success" : "error"} sx={{ py: 0.25 }}>
                  {lockMsg.text}
                </Alert>
              )}
            </Box>
          )}
        </SectionCard>
      )}
    </Stack>
  );
}
