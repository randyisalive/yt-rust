import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import CloseIcon from "@mui/icons-material/Close";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import PlaylistPlayIcon from "@mui/icons-material/PlaylistPlay";
import ShuffleIcon from "@mui/icons-material/Shuffle";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Fab from "@mui/material/Fab";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { VideoCard } from "./components/feed/VideoCard";
import { HomeFeedView } from "./components/feed/HomeFeedView";
import { MobileBottomNav } from "./components/layout/MobileBottomNav";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { AboutModal } from "./components/modals/AboutModal";
import { CommandPalette } from "./components/modals/CommandPalette";
import { CreateLocalAccountModal } from "./components/modals/CreateLocalAccountModal";
import { FlagAiModal, type FlagAiRequest } from "./components/modals/FlagAiModal";
import { GoogleImportModal } from "./components/modals/GoogleImportModal";
import { MuteTopicModal } from "./components/modals/MuteTopicModal";
import { SwitchVideoModal } from "./components/modals/SwitchVideoModal";
import { OnboardingView } from "./components/onboarding/OnboardingView";
import { VideoPlayerView } from "./components/player/VideoPlayerView";
import { InfiniteScrollSentinel } from "./components/ui/InfiniteScrollSentinel";
import { LockScreen } from "./components/ui/LockScreen";
import { ChangelogView } from "./components/views/ChangelogView";
import { ChannelView } from "./components/views/ChannelView";
import { CodeStatsView } from "./components/views/CodeStatsView";
import { DownloadsView } from "./components/views/DownloadsView";
import { FoundationHome } from "./components/views/FoundationHome";
import { HistoryView } from "./components/views/HistoryView";
import { LibraryView, type LibraryTab } from "./components/views/LibraryView";
import { SearchView } from "./components/views/SearchView";
import { SettingsView } from "./components/views/SettingsView";
import { SubscriptionsView } from "./components/views/SubscriptionsView";
import { UserStatsView } from "./components/views/UserStatsView";
import {
  addMutedTopic,
  addToLocalPlaylist,
  cacheVideoNow,
  checkVideosAiBatch,
  clearAppCache,
  clearSmartVideoCache,
  createLocalAccount,
  deleteCachedVideo,
  deleteLocalPlaylist,
  flagChannelAi,
  getAccessLockStatus,
  getAppInfo,
  getAuthState,
  getCachedVideoUrl,
  getCacheStats,
  getChannelPage,
  getDbHealth,
  getGuideChannels,
  getHomeFeed,
  getLibraryPlaylist,
  getLocalPlaylist,
  getSmartCacheStatus,
  getSubscriptionsFeed,
  getVideoProgress,
  getVideoRecommendations,
  getWantToWatch,
  getWantToWatchIds,
  getWatchHistory,
  isMacDesktop,
  listBlockedChannels,
  listLocalPlaylists,
  listMutedTopics,
  loadMoreHomeFeed,
  loadMoreSubscriptionsFeed,
  lockAccessNow,
  markNotInterested,
  markVideoWatched,
  onAuthStateChanged,
  onDeepLinkOpenVideo,
  onHomeFeedUpdated,
  onMenuAction,
  rateVideo,
  recordFeedClick,
  recordVideoOpen,
  removeAccount,
  removeFromLocalPlaylist,
  removeHistoryItem,
  removeMutedTopic,
  reportVideoAi,
  reportWatchProgress,
  resolveVideoPlayer,
  runSmartDownload,
  searchYouTube,
  setBlockedChannel,
  setChannelSubscription,
  setWantToWatch,
  signOut,
  switchAccount,
  unlockAccessLock,
} from "./lib/ipc";
import { filterOutAiVideos } from "./lib/aiFilter";
import { filterOutMutedTopics } from "./lib/topicFilter";
import {
  DEFAULT_PREFERENCES,
  type AccessLockStatus,
  type ActivePlaylistQueue,
  type AppInfo,
  type AuthState,
  type BlockedChannel,
  type CacheStats,
  type Channel,
  type ChannelPageResponse,
  type LocalPlaylist,
  type DbHealth,
  type FeedResponse,
  type HistoryGroup,
  type HomeFeedMode,
  type MutedTopic,
  type NavSection,
  type PlaybackStreamSet,
  type SmartCacheStatus,
  type UserPreferences,
  type VideoSummary,
} from "./types/app";

const STORAGE_HOME_MODE = "yt-rust:home-mode";
const STORAGE_SELECTED_CHANNELS = "yt-rust:selected-home-channels";
const STORAGE_PREFS = "yt-rust:preferences";

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function App() {
  const [prefs, setPrefs] = useState<UserPreferences>(() => ({
    ...DEFAULT_PREFERENCES,
    ...readStoredJson<Partial<UserPreferences>>(STORAGE_PREFS, {}),
  }));
  const [activeSection, setActiveSection] = useState<NavSection>("home");
  const [prevSection, setPrevSection] = useState<NavSection>("home");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => readStoredJson<Partial<UserPreferences>>(STORAGE_PREFS, {}).startCollapsed ?? false,
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingSwitchVideo, setPendingSwitchVideo] = useState<VideoSummary | null>(null);
  const [pendingFlagAi, setPendingFlagAi] = useState<FlagAiRequest | null>(null);
  const [pendingMuteTopicVideo, setPendingMuteTopicVideo] = useState<VideoSummary | null>(null);
  const [mutedTopics, setMutedTopics] = useState<MutedTopic[]>([]);
  const [recommendations, setRecommendations] = useState<VideoSummary[]>([]);
  const [recsContinuation, setRecsContinuation] = useState<string | null>(null);
  const [recsLoading, setRecsLoading] = useState(false);
  const [loadingMoreRecs, setLoadingMoreRecs] = useState(false);
  const loadingMoreRecsRef = useRef(false);
  const activeVideoIdRef = useRef<string | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [playerFloating, setPlayerFloating] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const aiCheckedRef = useRef<Set<string>>(new Set());
  const macNative = isMacDesktop();

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [dbHealth, setDbHealth] = useState<DbHealth | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [ipcLatencyMs, setIpcLatencyMs] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [authState, setAuthState] = useState<AuthState>({
    isAuthenticated: false,
    account: null,
    accounts: [],
    hasKeychainSession: false,
  });
  const [authReady, setAuthReady] = useState(false);
  const [skipOnboarding, setSkipOnboarding] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleImportOpen, setGoogleImportOpen] = useState(false);
  const [localAccountModalOpen, setLocalAccountModalOpen] = useState(false);
  const [localAccountCreating, setLocalAccountCreating] = useState(false);
  const [localAccountError, setLocalAccountError] = useState<string | null>(null);
  const [blockedChannels, setBlockedChannels] = useState<BlockedChannel[]>([]);
  const [localPlaylists, setLocalPlaylists] = useState<LocalPlaylist[]>([]);
  const [selectedCustomPlaylistId, setSelectedCustomPlaylistId] = useState<string | null>(null);
  const [customPlaylistVideos, setCustomPlaylistVideos] = useState<VideoSummary[]>([]);

  // Home feed & modes (For You / Subscriptions / Selected Subscriptions)
  const [homeMode, setHomeMode] = useState<HomeFeedMode>(() =>
    readStoredJson<HomeFeedMode>(
      STORAGE_HOME_MODE,
      readStoredJson<Partial<UserPreferences>>(STORAGE_PREFS, {}).defaultHomeMode ?? "for_you",
    ),
  );
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>(() =>
    readStoredJson<string[]>(STORAGE_SELECTED_CHANNELS, []),
  );
  const [selectedChannelCache, setSelectedChannelCache] = useState<Record<string, VideoSummary[]>>(
    {},
  );
  const [selectedChannelsLoading, setSelectedChannelsLoading] = useState(false);

  const [homeFeed, setHomeFeed] = useState<FeedResponse | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [loadingMoreHome, setLoadingMoreHome] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Persistent Player & Mini-Player
  const [activeVideo, setActiveVideo] = useState<VideoSummary | null>(null);
  const [streamSet, setStreamSet] = useState<PlaybackStreamSet | null>(null);
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [resumeSeconds, setResumeSeconds] = useState(0);
  const [activeCachedStreamUrl, setActiveCachedStreamUrl] = useState<string | null>(null);
  const [activePlaylistQueue, setActivePlaylistQueue] = useState<ActivePlaylistQueue | null>(null);
  const [watchBackStack, setWatchBackStack] = useState<VideoSummary[]>([]);

  // Smart Video Cache (AI 9router)
  const [smartCacheStatus, setSmartCacheStatus] = useState<SmartCacheStatus | null>(null);
  const [runningSmartDownload, setRunningSmartDownload] = useState(false);
  const [smartDownloadMessage, setSmartDownloadMessage] = useState<string | null>(null);

  // Access Lock (PIN / Password)
  const [lockReady, setLockReady] = useState(false);
  const [lockStatus, setLockStatus] = useState<AccessLockStatus>({
    enabled: false,
    unlocked: true,
    mode: "pin",
    autoLockMinutes: 0,
    envManaged: false,
  });
  const [lockError, setLockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  // Subscriptions & Channels
  const [subsFeed, setSubsFeed] = useState<FeedResponse | null>(null);
  const [subsLoading, setSubsLoading] = useState(false);
  const [loadingMoreSubs, setLoadingMoreSubs] = useState(false);
  const [guideChannels, setGuideChannels] = useState<Channel[]>([]);
  const [channelPage, setChannelPage] = useState<ChannelPageResponse | null>(null);
  const [channelLoading, setChannelLoading] = useState(false);
  const [loadingMoreChannel, setLoadingMoreChannel] = useState(false);

  // History
  const [historyGroups, setHistoryGroups] = useState<HistoryGroup[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Library & Search
  const [activePlaylist, setActivePlaylist] = useState<LibraryTab>("WTW");
  const [libraryFeed, setLibraryFeed] = useState<FeedResponse | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [wantToWatchIds, setWantToWatchIds] = useState<Set<string>>(new Set());
  const [wantToWatchVideos, setWantToWatchVideos] = useState<VideoSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilterParams, setSearchFilterParams] = useState<string | null>(null);
  const [searchFeed, setSearchFeed] = useState<FeedResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loadingMoreSearch, setLoadingMoreSearch] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PREFS, JSON.stringify(prefs));
    } catch {
      // ignore quota errors
    }
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleHideAi = useCallback(() => {
    setPrefs((prev) => ({ ...prev, hideAiVideos: !prev.hideAiVideos }));
  }, []);

  // Automatically check visible videos against YouTube's /youtubei/v1/next `howThisWasMadeSectionViewModel`
  // disclosure (cached permanently in SQLite WAL so each video is checked at most once ever).
  const scanVideosForAi = useCallback((videos: VideoSummary[]) => {
    const unchecked = videos
      .filter((v) => v.id && !aiCheckedRef.current.has(v.id))
      .slice(0, 24);
    if (unchecked.length === 0) return;

    for (const v of unchecked) {
      aiCheckedRef.current.add(v.id);
    }

    const items = unchecked.map((v) => ({
      videoId: v.id,
      channelId: v.channelId,
      title: v.title,
    }));

    void checkVideosAiBatch(items).then((results) => {
      if (results.length === 0) return;
      const flags = new Map(results.map((r) => [r.videoId, r]));

      const patchList = (list: VideoSummary[]) => {
        let changed = false;
        const next = list.map((v) => {
          const hit = flags.get(v.id);
          if (!hit) return v;
          if (
            Boolean(v.isAiGenerated) !== hit.isAiGenerated ||
            (v.aiScore ?? 0) !== hit.aiScore ||
            (v.aiReasons ?? null) !== hit.aiReasons ||
            (v.userAiReport ?? 0) !== hit.userAiReport
          ) {
            changed = true;
            return {
              ...v,
              isAiGenerated: hit.isAiGenerated,
              aiScore: hit.aiScore,
              aiReasons: hit.aiReasons,
              userAiReport: hit.userAiReport,
            };
          }
          return v;
        });
        return changed ? next : list;
      };

      setHomeFeed((prev) => {
        if (!prev) return prev;
        const next = patchList(prev.videos);
        return next === prev.videos ? prev : { ...prev, videos: next };
      });
      setSubsFeed((prev) => {
        if (!prev) return prev;
        const next = patchList(prev.videos);
        return next === prev.videos ? prev : { ...prev, videos: next };
      });
      setChannelPage((prev) => {
        if (!prev) return prev;
        const next = patchList(prev.videos);
        return next === prev.videos ? prev : { ...prev, videos: next };
      });
      setSearchFeed((prev) => {
        if (!prev) return prev;
        const next = patchList(prev.videos);
        return next === prev.videos ? prev : { ...prev, videos: next };
      });
      setRecommendations((prev) => patchList(prev));
      setSelectedChannelCache((prev) => {
        let anyChanged = false;
        const out: Record<string, VideoSummary[]> = {};
        for (const [k, arr] of Object.entries(prev)) {
          const next = patchList(arr);
          if (next !== arr) anyChanged = true;
          out[k] = next;
        }
        return anyChanged ? out : prev;
      });
    });
  }, []);

  const handleReportVideoAi = useCallback(async (video: VideoSummary, report: -1 | 0 | 1) => {
    const res = await reportVideoAi(video.id, report);
    const patch = (list: VideoSummary[]) =>
      list.map((v) =>
        v.id === video.id
          ? {
              ...v,
              isAiGenerated: res.isAiGenerated,
              aiScore: res.aiScore,
              aiReasons: res.aiReasons,
              userAiReport: res.userAiReport,
            }
          : v,
      );

    setHomeFeed((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setSubsFeed((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setChannelPage((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setSearchFeed((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setRecommendations((prev) => patch(prev));
    setActiveVideo((prev) =>
      prev && prev.id === video.id
        ? {
            ...prev,
            isAiGenerated: res.isAiGenerated,
            aiScore: res.aiScore,
            aiReasons: res.aiReasons,
            userAiReport: res.userAiReport,
          }
        : prev,
    );
  }, []);

  const handleFlagChannelAi = useCallback(async (channelId: string, title: string, flagged: boolean) => {
    await flagChannelAi(channelId, title, flagged);
    const patch = (list: VideoSummary[]) =>
      list.map((v) =>
        v.channelId === channelId && (v.userAiReport ?? 0) !== -1
          ? {
              ...v,
              isAiGenerated: flagged,
              aiScore: flagged ? 100 : 0,
              aiReasons: flagged ? "Channel flagged as AI by you" : null,
            }
          : v,
      );

    setHomeFeed((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setSubsFeed((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setChannelPage((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setSearchFeed((prev) => (prev ? { ...prev, videos: patch(prev.videos) } : prev));
    setRecommendations((prev) => patch(prev));
  }, []);

  const mutedTopicStrings = useMemo(() => mutedTopics.map((t) => t.topic), [mutedTopics]);

  const handleAddMutedTopics = useCallback(async (topics: string[], sourceVideoId?: string | null) => {
    let latest: MutedTopic[] = [];
    for (const topic of topics) {
      latest = await addMutedTopic(topic, sourceVideoId ?? null);
    }
    setMutedTopics(latest);
  }, []);

  const handleRemoveMutedTopic = useCallback(async (topic: string) => {
    const latest = await removeMutedTopic(topic);
    setMutedTopics(latest);
  }, []);

  const requestReportVideoAi = useCallback((video: VideoSummary, report: -1 | 0 | 1) => {
    if (report === 0) {
      void handleReportVideoAi(video, 0);
      return;
    }
    setPendingFlagAi({ kind: "video", video, report });
  }, [handleReportVideoAi]);

  const requestFlagChannelAi = useCallback(
    (channelId: string, channelTitle: string, flagged: boolean) => {
      setPendingFlagAi({ kind: "channel", channelId, channelTitle, flagged });
    },
    [],
  );

  const handleConfirmFlagAi = useCallback(
    async (req: FlagAiRequest, alsoFlagChannel: boolean) => {
      setPendingFlagAi(null);
      if (req.kind === "video") {
        await handleReportVideoAi(req.video, req.report);
        if (alsoFlagChannel && req.report === 1 && req.video.channelId) {
          await handleFlagChannelAi(
            req.video.channelId,
            req.video.channelTitle ?? req.video.channelId,
            true,
          );
        }
      } else {
        await handleFlagChannelAi(req.channelId, req.channelTitle, req.flagged);
      }
    },
    [handleReportVideoAi, handleFlagChannelAi],
  );

  const handleReportProgress = useCallback(
    (watched: number, duration: number, isFinal: boolean) => {
      if (!activeVideo) return;
      const pct = duration > 0 ? Math.min(100, Math.round((watched / duration) * 100)) : 0;
      const patchPct = (list: VideoSummary[]) =>
        list.map((v) =>
          v.id === activeVideo.id
            ? { ...v, percentWatched: Math.max(v.percentWatched, pct) }
            : v,
        );
      setHomeFeed((prev) => (prev ? { ...prev, videos: patchPct(prev.videos) } : prev));
      setSubsFeed((prev) => (prev ? { ...prev, videos: patchPct(prev.videos) } : prev));
      setChannelPage((prev) => (prev ? { ...prev, videos: patchPct(prev.videos) } : prev));

      void reportWatchProgress({
        videoId: activeVideo.id,
        channelId: streamSet?.details.channelId ?? activeVideo.channelId,
        title: streamSet?.details.title ?? activeVideo.title,
        channelTitle: streamSet?.details.author ?? activeVideo.channelTitle,
        thumbnailUrl: streamSet?.details.thumbnailUrl ?? activeVideo.thumbnailUrl,
        durationText: activeVideo.durationText,
        watchedSeconds: watched,
        durationSeconds: duration,
        watchtimeUrl: streamSet?.tracking.watchtimeUrl ?? null,
        isFinal,
      });
    },
    [activeVideo, streamSet],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_HOME_MODE, JSON.stringify(homeMode));
    } catch {
      // ignore quota errors
    }
  }, [homeMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SELECTED_CHANNELS, JSON.stringify(selectedChannelIds));
    } catch {
      // ignore quota errors
    }
  }, [selectedChannelIds]);

  const navigate = useCallback(
    (next: NavSection) => {
      if (next === activeSection) {
        mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (next !== "player" && activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setActiveSection(next);
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
    },
    [activeSection],
  );

  const refreshDiagnostics = useCallback(async () => {
    setRefreshing(true);
    const start = performance.now();
    try {
      const [info, health, stats, auth] = await Promise.all([
        getAppInfo(),
        getDbHealth(),
        getCacheStats(),
        getAuthState(),
      ]);
      const elapsed = performance.now() - start;
      setAppInfo(info);
      setDbHealth(health);
      setCacheStats(stats);
      setAuthState(auth);
      setIpcLatencyMs(elapsed);
    } finally {
      setRefreshing(false);
      setAuthReady(true);
    }
  }, []);

  const fetchHome = useCallback(
    async (forceRefresh = false) => {
      setFeedLoading(true);
      setFeedError(null);
      try {
        const resp = await getHomeFeed(forceRefresh);
        setHomeFeed(resp);
        scanVideosForAi(resp.videos);
      } catch (err) {
        setFeedError(err instanceof Error ? err.message : String(err));
      } finally {
        setFeedLoading(false);
      }
    },
    [scanVideosForAi],
  );

  const fetchSubscriptions = useCallback(
    async (forceRefresh = false) => {
      setSubsLoading(true);
      try {
        const [feed, channels] = await Promise.all([
          getSubscriptionsFeed(forceRefresh),
          getGuideChannels(forceRefresh),
        ]);
        setSubsFeed(feed);
        setGuideChannels(channels);
        scanVideosForAi(feed.videos);
      } finally {
        setSubsLoading(false);
      }
    },
    [scanVideosForAi],
  );

  const fetchSelectedChannelsFeed = useCallback(
    async (ids: string[], forceRefresh = false) => {
      if (!authState.isAuthenticated || ids.length === 0) return;
      const missing = forceRefresh
        ? ids.slice(0, 10)
        : ids.filter((id) => !selectedChannelCache[id]).slice(0, 10);
      if (missing.length === 0) return;

      setSelectedChannelsLoading(true);
      try {
        const results = await Promise.all(
          missing.map(async (channelId) => {
            try {
              const page = await getChannelPage(channelId, "videos");
              const chTitle = page.channel.title;
              const chAvatar = page.channel.avatarUrl;
              const enriched = page.videos.map((v) => ({
                ...v,
                channelId: v.channelId ?? channelId,
                channelTitle: v.channelTitle ?? chTitle,
                channelAvatarUrl: v.channelAvatarUrl ?? chAvatar,
              }));
              return [channelId, enriched] as const;
            } catch {
              return [channelId, [] as VideoSummary[]] as const;
            }
          }),
        );

        setSelectedChannelCache((prev) => {
          const next = { ...prev };
          for (const [id, vids] of results) {
            next[id] = vids;
          }
          return next;
        });
      } finally {
        setSelectedChannelsLoading(false);
      }
    },
    [authState.isAuthenticated, selectedChannelCache],
  );

  // Automatically hydrate Selected Subscriptions mode when chosen or when selection changes.
  useEffect(() => {
    if (homeMode === "subscriptions" && !subsFeed && authState.isAuthenticated) {
      void fetchSubscriptions(false);
    }
    if (homeMode === "selected_channels" && authState.isAuthenticated) {
      if (guideChannels.length === 0) {
        void getGuideChannels(false).then(setGuideChannels).catch(() => {});
      }
      if (selectedChannelIds.length > 0) {
        void fetchSelectedChannelsFeed(selectedChannelIds, false);
      }
    }
  }, [
    homeMode,
    subsFeed,
    authState.isAuthenticated,
    fetchSubscriptions,
    guideChannels.length,
    selectedChannelIds,
    fetchSelectedChannelsFeed,
  ]);

  // Interleave videos round-robin across selected channels so every picked creator is represented fairly!
  const selectedChannelsVideos = useMemo<VideoSummary[]>(() => {
    if (selectedChannelIds.length === 0) return [];
    const lists = selectedChannelIds
      .map((id) => selectedChannelCache[id] ?? [])
      .filter((arr) => arr.length > 0);

    const seen = new Set<string>();
    const interleaved: VideoSummary[] = [];

    // First include any chronological matches from subsFeed for those selected channels.
    const selectedSet = new Set(selectedChannelIds);
    for (const v of subsFeed?.videos ?? []) {
      if (v.channelId && selectedSet.has(v.channelId) && !seen.has(v.id)) {
        seen.add(v.id);
        interleaved.push(v);
      }
    }

    const maxLen = lists.reduce((m, arr) => Math.max(m, arr.length), 0);
    for (let i = 0; i < maxLen; i += 1) {
      for (const arr of lists) {
        const item = arr[i];
        if (item && !seen.has(item.id)) {
          seen.add(item.id);
          interleaved.push(item);
        }
      }
    }
    return interleaved;
  }, [selectedChannelIds, selectedChannelCache, subsFeed?.videos]);

  const fetchHistory = useCallback(async (forceRefresh = false) => {
    setHistoryLoading(true);
    try {
      const groups = await getWatchHistory(forceRefresh);
      setHistoryGroups(groups);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const refreshSmartCache = useCallback(async () => {
    const status = await getSmartCacheStatus();
    if (status) setSmartCacheStatus(status);
  }, []);

  const handleRunSmartDownload = useCallback(async () => {
    setRunningSmartDownload(true);
    setSmartDownloadMessage(null);
    try {
      const res = await runSmartDownload();
      setSmartDownloadMessage(res.message);
      await refreshSmartCache();
    } catch (err) {
      setSmartDownloadMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningSmartDownload(false);
    }
  }, [refreshSmartCache]);

  const handleCacheVideo = useCallback(
    async (video: VideoSummary) => {
      try {
        await cacheVideoNow(video);
        await refreshSmartCache();
      } catch (err) {
        setSmartDownloadMessage(err instanceof Error ? err.message : String(err));
      }
    },
    [refreshSmartCache],
  );

  const handleDeleteCachedVideo = useCallback(
    async (videoId: string) => {
      try {
        const next = await deleteCachedVideo(videoId);
        setSmartCacheStatus(next);
        if (activeVideo?.id === videoId) {
          setActiveCachedStreamUrl(null);
        }
      } catch (err) {
        setSmartDownloadMessage(err instanceof Error ? err.message : String(err));
      }
    },
    [activeVideo?.id],
  );

  const handleClearSmartCache = useCallback(async () => {
    try {
      const next = await clearSmartVideoCache();
      setSmartCacheStatus(next);
      setActiveCachedStreamUrl(null);
      setSmartDownloadMessage("Smart video cache cleared.");
    } catch (err) {
      setSmartDownloadMessage(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const cachedVideoIds = useMemo(() => {
    const set = new Set<string>();
    for (const item of smartCacheStatus?.items ?? []) {
      if (item.status === "ready") set.add(item.videoId);
    }
    return set;
  }, [smartCacheStatus?.items]);

  const downloadingVideoIds = useMemo(() => {
    const set = new Set<string>();
    for (const item of smartCacheStatus?.items ?? []) {
      if (item.status === "downloading" || item.status === "queued") set.add(item.videoId);
    }
    return set;
  }, [smartCacheStatus?.items]);

  const activeCachedEntry = useMemo(
    () => smartCacheStatus?.items.find((i) => i.videoId === activeVideo?.id) ?? null,
    [smartCacheStatus?.items, activeVideo?.id],
  );

  const handleUnlock = useCallback(async (secret: string) => {
    setUnlocking(true);
    setLockError(null);
    try {
      const next = await unlockAccessLock(secret);
      setLockStatus(next);
    } catch (err) {
      setLockError(err instanceof Error ? err.message : String(err));
    } finally {
      setUnlocking(false);
    }
  }, []);

  const handleLockNow = useCallback(async () => {
    const next = await lockAccessNow();
    setLockError(null);
    setLockStatus(next);
  }, []);

  const fetchLibrary = useCallback(async (tab: LibraryTab) => {
    setActivePlaylist(tab);
    setLibraryLoading(true);
    try {
      void listLocalPlaylists().then(setLocalPlaylists);
      if (tab === "WTW") {
        const list = await getWantToWatch();
        setWantToWatchVideos(list);
        setWantToWatchIds(new Set(list.map((v) => v.id)));
      } else if (tab === "CACHE") {
        await refreshSmartCache();
      } else if (tab === "CUSTOM") {
        if (selectedCustomPlaylistId) {
          const items = await getLocalPlaylist(selectedCustomPlaylistId);
          setCustomPlaylistVideos(items);
        }
      } else {
        const feed = await getLibraryPlaylist(tab);
        setLibraryFeed(feed);
      }
    } finally {
      setLibraryLoading(false);
    }
  }, [refreshSmartCache, selectedCustomPlaylistId]);

  const handleSelectCustomPlaylist = useCallback(async (playlistId: string) => {
    setActivePlaylist("CUSTOM");
    setSelectedCustomPlaylistId(playlistId);
    setLibraryLoading(true);
    try {
      const items = await getLocalPlaylist(playlistId);
      setCustomPlaylistVideos(items);
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  const handleDeleteCustomPlaylist = useCallback(async (playlistId: string) => {
    const next = await deleteLocalPlaylist(playlistId);
    setLocalPlaylists(next);
    if (selectedCustomPlaylistId === playlistId) {
      setSelectedCustomPlaylistId(null);
      setCustomPlaylistVideos([]);
      setActivePlaylist("WTW");
    }
  }, [selectedCustomPlaylistId]);

  const handleRemoveFromLocalPlaylist = useCallback(async (playlistId: string, videoId: string) => {
    const updated = await removeFromLocalPlaylist(playlistId, videoId);
    if (playlistId === "WL") {
      setLibraryFeed((prev) => (prev ? { ...prev, videos: updated } : prev));
    } else if (playlistId === selectedCustomPlaylistId) {
      setCustomPlaylistVideos(updated);
    }
    void listLocalPlaylists().then(setLocalPlaylists);
  }, [selectedCustomPlaylistId]);

  const handleAddWatchLater = useCallback(async (video: VideoSummary) => {
    const next = await addToLocalPlaylist("WL", video);
    setLocalPlaylists(next);
    if (activePlaylist === "WL") {
      const feed = await getLibraryPlaylist("WL");
      setLibraryFeed(feed);
    }
  }, [activePlaylist]);

  const handleNotInterested = useCallback(async (video: VideoSummary) => {
    setHomeFeed((prev) =>
      prev ? { ...prev, videos: prev.videos.filter((v) => v.id !== video.id) } : prev,
    );
    await markNotInterested(video.id, video.channelId, "Not interested");
  }, []);

  const handleBlockChannel = useCallback(async (channelId: string, channelTitle: string) => {
    setHomeFeed((prev) =>
      prev ? { ...prev, videos: prev.videos.filter((v) => v.channelId !== channelId) } : prev,
    );
    const next = await setBlockedChannel(channelId, channelTitle, true);
    setBlockedChannels(next);
  }, []);

  const handleToggleWantToWatch = useCallback(async (video: VideoSummary, want: boolean) => {
    // Optimistic instant UI feedback.
    setWantToWatchIds((prev) => {
      const next = new Set(prev);
      if (want) next.add(video.id);
      else next.delete(video.id);
      return next;
    });
    if (want) {
      setWantToWatchVideos((prev) => [video, ...prev.filter((v) => v.id !== video.id)]);
    } else {
      setWantToWatchVideos((prev) => prev.filter((v) => v.id !== video.id));
    }

    const updatedIds = await setWantToWatch(video, want);
    if (updatedIds.length > 0 || !want) {
      setWantToWatchIds(new Set(updatedIds));
    }
  }, []);

  const openChannel = useCallback(
    async (channelId: string, tab = "videos") => {
      if (activeSection !== "channel" && activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setActiveSection("channel");
      mainScrollRef.current?.scrollTo({ top: 0 });
      setChannelLoading(true);
      try {
        const page = await getChannelPage(channelId, tab);
        setChannelPage(page);
        scanVideosForAi(page.videos);
      } finally {
        setChannelLoading(false);
      }
    },
    [activeSection, scanVideosForAi],
  );

  const openVideoNow = useCallback(
    async (
      video: VideoSummary,
      opts?: { keepPlaylist?: boolean; pushBack?: boolean },
    ) => {
      if (activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setActiveSection("player");
      mainScrollRef.current?.scrollTo({ top: 0 });

      // If clicking the exact video already playing in Mini-Player, just expand without reloading!
      if (activeVideo?.id === video.id && streamSet) {
        return;
      }

      if (opts?.pushBack !== false && activeVideo && activeVideo.id !== video.id) {
        setWatchBackStack((prev) => [...prev.slice(-19), activeVideo]);
      }
      if (!opts?.keepPlaylist) {
        setActivePlaylistQueue(null);
      }

      if (activeSection === "home") {
        void recordFeedClick(video.id);
      }

      setActiveVideo(video);
      activeVideoIdRef.current = video.id;
      setStreamSet(null);
      setActiveCachedStreamUrl(null);
      setPlayerError(null);
      setRecommendations([]);
      setRecsContinuation(null);
      setRecsLoading(true);
      setLoadingMoreRecs(false);
      loadingMoreRecsRef.current = false;
      setPlayerLoading(true);
      void recordVideoOpen();

      // Check local offline video cache immediately for instant offline playback.
      if (cachedVideoIds.has(video.id)) {
        void getCachedVideoUrl(video.id).then((url) => {
          if (url) setActiveCachedStreamUrl(url);
        });
      }

      // Load real YouTube recommendations in parallel so Up Next appears quickly below the player.
      const requestedId = video.id;
      void getVideoRecommendations(requestedId)
        .then(async (res) => {
          if (activeVideoIdRef.current !== requestedId) return;
          setRecommendations(res.videos);
          setRecsContinuation(res.continuation);
          scanVideosForAi(res.videos);
          setRecsLoading(false);

          // Automatically prefetch page 2 so the watch page immediately shows ~35-40 recommendations.
          if (res.continuation && !loadingMoreRecsRef.current) {
            loadingMoreRecsRef.current = true;
            setLoadingMoreRecs(true);
            try {
              const page2 = await getVideoRecommendations(requestedId, res.continuation);
              if (activeVideoIdRef.current !== requestedId) return;
              scanVideosForAi(page2.videos);
              setRecommendations((prev) => {
                const seen = new Set(prev.map((v) => v.id));
                return [...prev, ...page2.videos.filter((v) => !seen.has(v.id))];
              });
              setRecsContinuation(page2.continuation);
            } catch {
              // Preserve page 1 and its continuation token on prefetch failure.
            } finally {
              if (activeVideoIdRef.current === requestedId) {
                loadingMoreRecsRef.current = false;
                setLoadingMoreRecs(false);
              }
            }
          }
        })
        .catch(() => {
          if (activeVideoIdRef.current === requestedId) setRecsLoading(false);
        });

      try {
        const [resolved, progress] = await Promise.all([
          resolveVideoPlayer(video.id, false),
          getVideoProgress(video.id),
        ]);
        setStreamSet(resolved);
        setResumeSeconds(prefs.autoResume ? (progress?.watchedSeconds ?? 0) : 0);
      } catch (err) {
        setPlayerError(err instanceof Error ? err.message : String(err));
      } finally {
        setPlayerLoading(false);
      }
    },
    [activeSection, activeVideo?.id, streamSet, prefs.autoResume, cachedVideoIds],
  );

  // Guard against accidental clicks while watching another video!
  const openVideo = useCallback(
    (video: VideoSummary) => {
      if (activeVideo && activeVideo.id !== video.id && prefs.confirmBeforeSwitchVideo) {
        setPendingSwitchVideo(video);
        return;
      }
      void openVideoNow(video);
    },
    [activeVideo, prefs.confirmBeforeSwitchVideo, openVideoNow],
  );

  const closePlayer = useCallback(() => {
    activeVideoIdRef.current = null;
    setActiveVideo(null);
    setStreamSet(null);
    setActiveCachedStreamUrl(null);
    setActivePlaylistQueue(null);
    setWatchBackStack([]);
    setRecommendations([]);
    setRecsContinuation(null);
    setLoadingMoreRecs(false);
    loadingMoreRecsRef.current = false;
    if (activeSection === "player") {
      setActiveSection(prevSection === "player" ? "home" : prevSection);
    }
  }, [activeSection, prevSection]);

  const handleLoadMoreRecommendations = useCallback(async () => {
    const currentId = activeVideo?.id;
    if (!currentId || !recsContinuation || loadingMoreRecs || loadingMoreRecsRef.current) return;
    loadingMoreRecsRef.current = true;
    setLoadingMoreRecs(true);
    try {
      const next = await getVideoRecommendations(currentId, recsContinuation);
      if (activeVideoIdRef.current !== currentId) return;
      scanVideosForAi(next.videos);
      setRecommendations((prev) => {
        const seen = new Set(prev.map((v) => v.id));
        return [...prev, ...next.videos.filter((v) => !seen.has(v.id))];
      });
      setRecsContinuation(next.continuation);
    } finally {
      loadingMoreRecsRef.current = false;
      if (activeVideoIdRef.current === currentId) setLoadingMoreRecs(false);
    }
  }, [activeVideo?.id, recsContinuation, loadingMoreRecs, scanVideosForAi]);

  const minimizePlayer = useCallback(() => {
    if (activeSection === "player") {
      setActiveSection(prevSection === "player" ? "home" : prevSection);
    }
  }, [activeSection, prevSection]);

  const expandPlayer = useCallback(() => {
    if (activeSection !== "player") {
      setPrevSection(activeSection);
      setActiveSection("player");
      mainScrollRef.current?.scrollTo({ top: 0 });
    }
  }, [activeSection]);

  const runSearch = useCallback(async (query: string, filterParams: string | null = null) => {
    setSearchQuery(query);
    setSearchFilterParams(filterParams);
    setSearchFeed(null);
    setSearchError(null);
    setSearchLoading(true);
    setActiveSection("search");
    mainScrollRef.current?.scrollTo({ top: 0 });
    try {
      const res = await searchYouTube(query, filterParams, null);
      setSearchFeed(res);
      scanVideosForAi(res.videos);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearchLoading(false);
    }
  }, [scanVideosForAi]);

  const handleToggleWatched = useCallback(async (video: VideoSummary, watched: boolean) => {
    const progress = await markVideoWatched(
      video.id,
      video.channelId,
      video.durationSeconds ?? 0,
      watched,
    );
    const updateList = (list: VideoSummary[]) =>
      list.map((v) => (v.id === video.id ? { ...v, percentWatched: progress.percent } : v));

    setHomeFeed((prev) => (prev ? { ...prev, videos: updateList(prev.videos) } : prev));
    setSubsFeed((prev) => (prev ? { ...prev, videos: updateList(prev.videos) } : prev));
    setChannelPage((prev) => (prev ? { ...prev, videos: updateList(prev.videos) } : prev));
    setSelectedChannelCache((prev) => {
      const next: Record<string, VideoSummary[]> = {};
      for (const [k, arr] of Object.entries(prev)) {
        next[k] = updateList(arr);
      }
      return next;
    });
  }, []);

  // Infinite scroll handlers
  const handleLoadMoreHome = useCallback(async () => {
    if (!homeFeed?.continuation || loadingMoreHome) return;
    setLoadingMoreHome(true);
    setFeedError(null);
    try {
      const next = await loadMoreHomeFeed(homeFeed.continuation);
      scanVideosForAi(next.videos);
      setHomeFeed((prev) => {
        if (!prev) return next;
        const existing = new Set(prev.videos.map((v) => v.id));
        return {
          ...next,
          videos: [...prev.videos, ...next.videos.filter((v) => !existing.has(v.id))],
        };
      });
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMoreHome(false);
    }
  }, [homeFeed?.continuation, loadingMoreHome]);

  const handleLoadMoreSubs = useCallback(async () => {
    if (!subsFeed?.continuation || loadingMoreSubs) return;
    setLoadingMoreSubs(true);
    try {
      const next = await loadMoreSubscriptionsFeed(subsFeed.continuation);
      scanVideosForAi(next.videos);
      setSubsFeed((prev) => {
        if (!prev) return next;
        const existing = new Set(prev.videos.map((v) => v.id));
        return {
          ...next,
          videos: [...prev.videos, ...next.videos.filter((v) => !existing.has(v.id))],
        };
      });
    } finally {
      setLoadingMoreSubs(false);
    }
  }, [subsFeed?.continuation, loadingMoreSubs]);

  const handleLoadMoreChannel = useCallback(async () => {
    if (!channelPage?.continuation || loadingMoreChannel) return;
    setLoadingMoreChannel(true);
    try {
      const next = await getChannelPage(
        channelPage.channel.id,
        channelPage.tab,
        channelPage.continuation,
      );
      scanVideosForAi(next.videos);
      setChannelPage((prev) => {
        if (!prev) return next;
        if (prev.tab === "playlists") {
          const existingPls = new Set((prev.playlists ?? []).map((p) => p.id));
          return {
            ...next,
            channel: prev.channel,
            aiPlaylists: prev.aiPlaylists ?? next.aiPlaylists,
            playlists: [
              ...(prev.playlists ?? []),
              ...(next.playlists ?? []).filter((p) => !existingPls.has(p.id)),
            ],
          };
        }
        const existing = new Set(prev.videos.map((v) => v.id));
        return {
          ...next,
          channel: prev.channel,
          videos: [...prev.videos, ...next.videos.filter((v) => !existing.has(v.id))],
        };
      });
    } finally {
      setLoadingMoreChannel(false);
    }
  }, [channelPage, loadingMoreChannel]);

  const handleLoadMoreSearch = useCallback(async () => {
    if (!searchFeed?.continuation || !searchQuery || loadingMoreSearch) return;
    setLoadingMoreSearch(true);
    try {
      const next = await searchYouTube(searchQuery, searchFilterParams, searchFeed.continuation);
      scanVideosForAi(next.videos);
      setSearchFeed((prev) => {
        if (!prev) return next;
        const existing = new Set(prev.videos.map((v) => v.id));
        return {
          ...next,
          videos: [...prev.videos, ...next.videos.filter((v) => !existing.has(v.id))],
        };
      });
    } finally {
      setLoadingMoreSearch(false);
    }
  }, [searchFeed?.continuation, searchQuery, searchFilterParams, loadingMoreSearch]);

  // Global Cmd+K / Ctrl+K shortcut & online/offline listeners.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Check Access Lock status first on startup & listen for web 401 locked events.
  useEffect(() => {
    void getAccessLockStatus()
      .then((st) => setLockStatus(st))
      .finally(() => setLockReady(true));

    const onLockedEvent = () => {
      setLockStatus((prev) => ({ ...prev, enabled: true, unlocked: false }));
    };
    window.addEventListener("yt-rust:locked", onLockedEvent);
    return () => window.removeEventListener("yt-rust:locked", onLockedEvent);
  }, []);

  // Poll Smart Cache progress every 3s while downloads are active.
  useEffect(() => {
    if (!smartCacheStatus || smartCacheStatus.downloadingCount === 0) return;
    const timer = window.setInterval(() => {
      void refreshSmartCache();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [smartCacheStatus?.downloadingCount, refreshSmartCache]);

  // Resolve cached stream URL if the active video finishes downloading while open.
  useEffect(() => {
    if (!activeVideo) return;
    if (cachedVideoIds.has(activeVideo.id) && !activeCachedStreamUrl) {
      void getCachedVideoUrl(activeVideo.id).then((url) => {
        if (url) setActiveCachedStreamUrl(url);
      });
    }
  }, [activeVideo, cachedVideoIds, activeCachedStreamUrl]);

  // Inactivity auto-lock timer (paused while a video is open in full player).
  useEffect(() => {
    if (!lockStatus.enabled || !lockStatus.unlocked || lockStatus.autoLockMinutes <= 0) return;
    let timer: number | null = null;
    const ms = lockStatus.autoLockMinutes * 60_000;
    const reset = () => {
      if (timer !== null) window.clearTimeout(timer);
      if (activeVideo && activeSection === "player") return;
      timer = window.setTimeout(() => {
        void handleLockNow();
      }, ms);
    };
    reset();
    const events = ["pointerdown", "keydown", "scroll", "mousemove"];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, [
    lockStatus.enabled,
    lockStatus.unlocked,
    lockStatus.autoLockMinutes,
    activeVideo,
    activeSection,
    handleLockNow,
  ]);

  useEffect(() => {
    if (!lockReady || (lockStatus.enabled && !lockStatus.unlocked)) return;
    void refreshDiagnostics();
    void fetchHome(false);
    void getGuideChannels(false).then(setGuideChannels).catch(() => {});
    void getWantToWatchIds().then((ids) => setWantToWatchIds(new Set(ids)));
    void getWantToWatch().then(setWantToWatchVideos);
    void listMutedTopics().then(setMutedTopics);
    void listBlockedChannels().then(setBlockedChannels);
    void listLocalPlaylists().then(setLocalPlaylists);
    void refreshSmartCache();

    let unlistenAuth: (() => void) | undefined;
    let unlistenFeed: (() => void) | undefined;

    void onAuthStateChanged((next) => {
      setAuthState(next);
      setAuthError(next.error ?? null);
      if (next.isAuthenticated) {
        setSkipOnboarding(false);
        void fetchHome(true);
        void fetchSubscriptions(true);
      } else {
        setHomeFeed(null);
        setSubsFeed(null);
        setGuideChannels([]);
        setSelectedChannelCache({});
      }
      void refreshDiagnostics();
    }).then((fn) => {
      unlistenAuth = fn;
    });

    void onHomeFeedUpdated((updated) => setHomeFeed(updated)).then((fn) => {
      unlistenFeed = fn;
    });

    return () => {
      unlistenAuth?.();
      unlistenFeed?.();
    };
  }, [lockReady, lockStatus.enabled, lockStatus.unlocked, refreshDiagnostics, fetchHome, fetchSubscriptions, refreshSmartCache]);

  const handleSelectSection = useCallback(
    (section: NavSection) => {
      navigate(section);
      if (section === "subscriptions" && !subsFeed) void fetchSubscriptions(false);
      if (section === "history") void fetchHistory(false);
      if (section === "library") void fetchLibrary(activePlaylist);
      if (section === "downloads") void refreshSmartCache();
    },
    [
      navigate,
      subsFeed,
      fetchSubscriptions,
      historyGroups.length,
      fetchHistory,
      libraryFeed,
      fetchLibrary,
      activePlaylist,
    ],
  );

  // Native macOS AppKit Menu Bar & ytrust:// deep link events.
  useEffect(() => {
    let unlistenMenu: (() => void) | undefined;
    let unlistenDeep: (() => void) | undefined;

    void onMenuAction((action) => {
      switch (action) {
        case "open_about":
          setAboutOpen(true);
          break;
        case "open_palette":
          setPaletteOpen((v) => !v);
          break;
        case "toggle_sidebar":
          setSidebarCollapsed((c) => !c);
          break;
        case "toggle_mini":
          if (activeVideo) {
            if (activeSection === "player") minimizePlayer();
            else expandPlayer();
          }
          break;
        case "go_home":
          handleSelectSection("home");
          break;
        case "go_subscriptions":
          handleSelectSection("subscriptions");
          break;
        case "go_history":
          handleSelectSection("history");
          break;
        case "go_library":
          handleSelectSection("library");
          break;
        case "go_changelog":
          handleSelectSection("changelog");
          break;
        case "go_code_stats":
          handleSelectSection("code_stats");
          break;
        case "go_user_stats":
          handleSelectSection("user_stats");
          break;
        case "go_settings":
          handleSelectSection("settings");
          break;
        case "go_system":
          handleSelectSection("system");
          break;
        default:
          break;
      }
    }).then((fn) => {
      unlistenMenu = fn;
    });

    void onDeepLinkOpenVideo((videoId) => {
      void openVideo({
        id: videoId,
        channelId: null,
        channelTitle: null,
        channelAvatarUrl: null,
        title: "Loading video…",
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        durationSeconds: null,
        durationText: null,
        viewCountText: null,
        publishedText: null,
        isLive: false,
        isShort: false,
        percentWatched: 0,
        updatedAt: Math.floor(Date.now() / 1000),
      });
    }).then((fn) => {
      unlistenDeep = fn;
    });

    return () => {
      unlistenMenu?.();
      unlistenDeep?.();
    };
  }, [activeSection, activeVideo, expandPlayer, handleSelectSection, minimizePlayer, openVideo]);

  const refreshAllAccountData = useCallback(async () => {
    await Promise.allSettled([
      getAuthState().then(setAuthState),
      getGuideChannels(true).then(setGuideChannels),
      getWantToWatchIds().then((ids) => setWantToWatchIds(new Set(ids))),
      getWantToWatch().then(setWantToWatchVideos),
      listMutedTopics().then(setMutedTopics),
      listBlockedChannels().then(setBlockedChannels),
      listLocalPlaylists().then(setLocalPlaylists),
      fetchHistory(true),
      fetchHome(true),
      fetchSubscriptions(true),
      refreshDiagnostics(),
    ]);
  }, [fetchHistory, fetchHome, fetchSubscriptions, refreshDiagnostics]);

  const refreshWantToWatch = useCallback(() => {
    void getWantToWatchIds().then((ids) => setWantToWatchIds(new Set(ids)));
    void getWantToWatch().then(setWantToWatchVideos);
  }, []);

  const handleSwitchAccount = useCallback(
    async (accountId: string) => {
      try {
        const next = await switchAccount(accountId);
        setAuthState(next);
        setHomeFeed(null);
        setSubsFeed(null);
        setGuideChannels([]);
        setHistoryGroups([]);
        setLibraryFeed(null);
        setSelectedChannelCache({});
        refreshWantToWatch();
        if (next.isAuthenticated) {
          void fetchHome(true);
          void fetchSubscriptions(true);
        }
        void refreshDiagnostics();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : String(err));
      }
    },
    [fetchHome, fetchSubscriptions, refreshDiagnostics, refreshWantToWatch],
  );

  const handleRemoveAccount = useCallback(
    async (accountId: string) => {
      try {
        const next = await removeAccount(accountId);
        setAuthState(next);
        setHomeFeed(null);
        setSubsFeed(null);
        setGuideChannels([]);
        setHistoryGroups([]);
        setLibraryFeed(null);
        setSelectedChannelCache({});
        refreshWantToWatch();
        if (next.isAuthenticated) {
          void fetchHome(true);
          void fetchSubscriptions(true);
        } else {
          setActiveVideo(null);
          setSkipOnboarding(false);
        }
        void refreshDiagnostics();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : String(err));
      }
    },
    [fetchHome, fetchSubscriptions, refreshDiagnostics, refreshWantToWatch],
  );

  const handleCreateLocalAccount = useCallback(
    async (params: { displayName: string; handle: string | null; avatarUrl: string | null }) => {
      setLocalAccountError(null);
      setLocalAccountCreating(true);
      try {
        const next = await createLocalAccount(params);
        setAuthState(next);
        setLocalAccountModalOpen(false);
        setSkipOnboarding(false);
        setHomeFeed(null);
        setSubsFeed(null);
        setGuideChannels([]);
        setHistoryGroups([]);
        setLibraryFeed(null);
        setSelectedChannelCache({});
        refreshWantToWatch();
        if (next.isAuthenticated) {
          void fetchHome(true);
          void fetchSubscriptions(true);
        }
        void refreshDiagnostics();
      } catch (err) {
        setLocalAccountError(err instanceof Error ? err.message : String(err));
      } finally {
        setLocalAccountCreating(false);
      }
    },
    [fetchHome, fetchSubscriptions, refreshDiagnostics, refreshWantToWatch],
  );

  const handleSignOut = useCallback(async () => {
    const next = await signOut();
    setAuthState(next);
    setHomeFeed(null);
    setSubsFeed(null);
    setGuideChannels([]);
    setHistoryGroups([]);
    setLocalPlaylists([]);
    setBlockedChannels([]);
    setSelectedChannelCache({});
    setActiveVideo(null);
    setSkipOnboarding(false);
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  const filteredRecommendations = useMemo(() => {
    const seen = new Set<string>();
    const dedupeAndFilter = (items: VideoSummary[]) => {
      const unique = items.filter((v) => {
        if (!v.id || v.id === activeVideo?.id || seen.has(v.id)) return false;
        seen.add(v.id);
        return true;
      });
      const afterAi = filterOutAiVideos(unique, prefs.hideAiVideos, prefs.strictAiKeywords).visible;
      return filterOutMutedTopics(afterAi, mutedTopicStrings).visible;
    };

    const visiblePrimary = dedupeAndFilter(recommendations);
    if (visiblePrimary.length === 0 || (!recsLoading && !recsContinuation && visiblePrimary.length < 24)) {
      const fallback = dedupeAndFilter([
        ...(homeFeed?.videos ?? []),
        ...(subsFeed?.videos ?? []),
      ]);
      return [...visiblePrimary, ...fallback];
    }
    return visiblePrimary;
  }, [
    recommendations,
    recsLoading,
    recsContinuation,
    homeFeed?.videos,
    subsFeed?.videos,
    activeVideo?.id,
    prefs.hideAiVideos,
    prefs.strictAiKeywords,
    mutedTopicStrings,
  ]);

  const handleRequestMuteTopic = useCallback((video: VideoSummary) => {
    setPendingMuteTopicVideo(video);
  }, []);

  const handleToggleWantToWatchStable = useCallback(
    (v: VideoSummary, want: boolean) => {
      void handleToggleWantToWatch(v, want);
    },
    [handleToggleWantToWatch],
  );

  const handleToggleWatchedStable = useCallback(
    (v: VideoSummary, w: boolean) => {
      void handleToggleWatched(v, w);
    },
    [handleToggleWatched],
  );

  const handleOpenChannelStable = useCallback(
    (id: string) => {
      void openChannel(id);
    },
    [openChannel],
  );

  const handleSelectVideoStable = useCallback(
    (v: VideoSummary) => {
      openVideo(v);
    },
    [openVideo],
  );

  // Always scroll content pane smoothly/immediately to top when expanding from Mini-Player
  // or opening a video so the playing video is immediately in view!
  useEffect(() => {
    if (activeSection !== "player") return;
    mainScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
    const raf = window.requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
      window.scrollTo({ top: 0, behavior: "auto" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeSection, activeVideo?.id]);

  // Redirect away from developer-only pages if Developer mode is turned off.
  useEffect(() => {
    if (
      !prefs.developerMode &&
      (activeSection === "changelog" ||
        activeSection === "code_stats" ||
        activeSection === "system")
    ) {
      setActiveSection("home");
    }
  }, [prefs.developerMode, activeSection]);

  useEffect(() => {
    setIsScrolled((mainScrollRef.current?.scrollTop ?? 0) > 4);
  }, [activeSection, activeVideo?.id]);

  useEffect(() => {
    if (activeSection !== "player") {
      setPlayerFloating(false);
    }
  }, [activeSection]);

  if (!lockReady) {
    return null;
  }

  if (lockStatus.enabled && !lockStatus.unlocked) {
    return (
      <LockScreen
        mode={lockStatus.mode}
        error={lockError}
        unlocking={unlocking}
        onUnlock={(secret) => void handleUnlock(secret)}
      />
    );
  }

  if (authReady && !authState.isAuthenticated && !skipOnboarding) {
    return (
      <>
        <OnboardingView
          appInfo={appInfo}
          error={authError}
          onCreateLocalAccount={() => {
            setLocalAccountError(null);
            setLocalAccountModalOpen(true);
          }}
          onContinuePreview={() => setSkipOnboarding(true)}
          onOpenAbout={() => setAboutOpen(true)}
        />
        <AboutModal
          open={aboutOpen}
          onClose={() => setAboutOpen(false)}
          appInfo={appInfo}
          dbHealth={dbHealth}
          cacheStats={cacheStats}
        />
        <GoogleImportModal
          open={googleImportOpen}
          onClose={() => setGoogleImportOpen(false)}
          onImported={() => void refreshAllAccountData()}
        />
        <CreateLocalAccountModal
          open={localAccountModalOpen}
          loading={localAccountCreating}
          error={localAccountError}
          onClose={() => setLocalAccountModalOpen(false)}
          onSubmit={(params) => void handleCreateLocalAccount(params)}
        />
      </>
    );
  }

  const hasMiniPlayer = Boolean(activeVideo) && activeSection !== "player";

  return (
    <div className={`app-shell ${macNative ? "platform-macos" : ""}`}>
      <Sidebar
        activeSection={activeSection}
        activeChannelId={channelPage?.channel.id ?? null}
        onSelectSection={handleSelectSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        channels={guideChannels}
        onOpenChannel={(id) => void openChannel(id)}
        developerMode={prefs.developerMode}
        hiddenNavItems={prefs.hiddenNavItems}
      />

      <div className="main-column">
        {!isOnline && (
          <Alert className="app-banner" severity="warning" sx={{ borderRadius: 0, py: 0.25 }}>
            Offline mode — browsing cached Home, Subscriptions &amp; Watch History from SQLite WAL.
          </Alert>
        )}

        <main
          ref={mainScrollRef}
          className={`main-scroll ${hasMiniPlayer ? "main-with-mini-player" : ""} ${activeSection === "player" ? "main-player-active" : ""}`}
          onScroll={(e) => {
            const top = e.currentTarget.scrollTop;
            const nextScrolled = top > 4;
            setIsScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
            const shouldShow = top > 520;
            setShowBackToTop((prev) => (prev === shouldShow ? prev : shouldShow));
          }}
        >
          <TopBar
            appInfo={appInfo}
            account={authState.account}
            accounts={authState.accounts ?? []}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onGoHome={() => handleSelectSection("home")}
            onOpenAbout={() => setAboutOpen(true)}
            onOpenGoogleImport={() => setGoogleImportOpen(true)}
            onCreateLocalAccount={() => {
              setLocalAccountError(null);
              setLocalAccountModalOpen(true);
            }}
            onSwitchAccount={(id) => void handleSwitchAccount(id)}
            onRemoveAccount={(id) => void handleRemoveAccount(id)}
            onSignOut={() => void handleSignOut()}
            onSearch={(q) => void runSearch(q)}
            onOpenPalette={() => setPaletteOpen(true)}
            lockEnabled={lockStatus.enabled}
            onLockNow={() => void handleLockNow()}
            elevated={isScrolled}
          />

          <div className="main-content">
          {/* Persistent Player Host: stays mounted at slot 0 across Full Player <-> Mini-Player transitions! */}
          {activeVideo && (
            <VideoPlayerView
              mode={activeSection === "player" ? "full" : "mini"}
              video={activeVideo}
              streamSet={streamSet}
              loading={playerLoading}
              error={playerError}
              resumeSeconds={resumeSeconds}
              onBack={minimizePlayer}
              onMinimize={minimizePlayer}
              onExpand={expandPlayer}
              onClose={closePlayer}
              onFloatingChange={setPlayerFloating}
              onOpenChannel={(id) => void openChannel(id)}
              onReportProgress={handleReportProgress}
              onReportAi={requestReportVideoAi}
              onFlagChannelAi={requestFlagChannelAi}
              onMuteTopic={handleRequestMuteTopic}
              onNotInterested={(v) => void handleNotInterested(v)}
              onBlockChannel={(cid, title) => void handleBlockChannel(cid, title)}
              onAddWatchLater={(v) => void handleAddWatchLater(v)}
              isWantToWatch={wantToWatchIds.has(activeVideo.id)}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              onRate={(rating) => void rateVideo(activeVideo.id, rating)}
              cachedStreamUrl={activeCachedStreamUrl}
              cachedEntry={activeCachedEntry}
              onCacheVideo={(v) => void handleCacheVideo(v)}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
              canPlayPrev={
                activePlaylistQueue
                  ? activePlaylistQueue.index > 0
                  : watchBackStack.length > 0
              }
              canPlayNext={
                activePlaylistQueue
                  ? activePlaylistQueue.index < activePlaylistQueue.items.length - 1
                  : filteredRecommendations.length > 0
              }
              onPlayPrev={() => {
                if (activePlaylistQueue && activePlaylistQueue.index > 0) {
                  const prevIdx = activePlaylistQueue.index - 1;
                  const target = activePlaylistQueue.items[prevIdx];
                  if (target) {
                    setActivePlaylistQueue({ ...activePlaylistQueue, index: prevIdx });
                    void openVideoNow(target, { keepPlaylist: true, pushBack: false });
                  }
                  return;
                }
                const prevVideo = watchBackStack[watchBackStack.length - 1];
                if (prevVideo) {
                  setWatchBackStack((stack) => stack.slice(0, -1));
                  void openVideoNow(prevVideo, { keepPlaylist: false, pushBack: false });
                }
              }}
              onPlayNext={() => {
                if (
                  activePlaylistQueue &&
                  activePlaylistQueue.index < activePlaylistQueue.items.length - 1
                ) {
                  const nextIdx = activePlaylistQueue.index + 1;
                  const target = activePlaylistQueue.items[nextIdx];
                  if (target) {
                    setActivePlaylistQueue({ ...activePlaylistQueue, index: nextIdx });
                    void openVideoNow(target, { keepPlaylist: true, pushBack: true });
                  }
                  return;
                }
                const nextRec = filteredRecommendations[0];
                if (nextRec) {
                  void openVideoNow(nextRec, { keepPlaylist: false, pushBack: true });
                }
              }}
              onVideoEnded={() => {
                if (
                  activePlaylistQueue &&
                  activePlaylistQueue.index < activePlaylistQueue.items.length - 1
                ) {
                  const nextIdx = activePlaylistQueue.index + 1;
                  const target = activePlaylistQueue.items[nextIdx];
                  if (target) {
                    setActivePlaylistQueue({ ...activePlaylistQueue, index: nextIdx });
                    void openVideoNow(target, { keepPlaylist: true, pushBack: true });
                  }
                }
              }}
              playlistSlot={
                activePlaylistQueue ? (
                  <Paper
                    component="section"
                    variant="outlined"
                    sx={{ mt: 2, bgcolor: "background.card", overflow: "hidden" }}
                  >
                    <Stack
                      direction="row"
                      sx={{
                        alignItems: "center",
                        justifyContent: "space-between",
                        px: 2,
                        py: 1.25,
                        borderBottom: 1,
                        borderColor: "divider",
                        gap: 1,
                      }}
                    >
                      <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
                        {activePlaylistQueue.source === "ai" ? (
                          <AutoAwesomeOutlinedIcon fontSize="small" color="primary" />
                        ) : (
                          <PlaylistPlayIcon fontSize="small" color="primary" />
                        )}
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700 }}>
                            {activePlaylistQueue.title}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {activePlaylistQueue.index + 1}/{activePlaylistQueue.items.length}
                            {activePlaylistQueue.source === "ai" ? " · AI" : ""}
                          </Typography>
                        </Box>
                      </Stack>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", flexShrink: 0 }}>
                        <Button
                          size="small"
                          color="inherit"
                          startIcon={<ShuffleIcon sx={{ fontSize: 15 }} />}
                          title="Shuffle remaining tracks"
                          onClick={() => {
                            const current = activePlaylistQueue.items[activePlaylistQueue.index];
                            const rest = activePlaylistQueue.items.filter(
                              (_, i) => i !== activePlaylistQueue.index,
                            );
                            for (let i = rest.length - 1; i > 0; i--) {
                              const j = Math.floor(Math.random() * (i + 1));
                              [rest[i], rest[j]] = [rest[j], rest[i]];
                            }
                            setActivePlaylistQueue({
                              ...activePlaylistQueue,
                              items: current ? [current, ...rest] : rest,
                              index: 0,
                            });
                          }}
                        >
                          Shuffle
                        </Button>
                        <IconButton
                          size="small"
                          title="Clear playlist queue"
                          aria-label="Clear playlist queue"
                          onClick={() => setActivePlaylistQueue(null)}
                        >
                          <CloseIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    </Stack>

                    <Box sx={{ maxHeight: 340, overflowY: "auto", p: 1, display: "flex", flexDirection: "column", gap: 0.5 }}>
                      {activePlaylistQueue.items.map((item, idx) => {
                        const isActive = idx === activePlaylistQueue.index;
                        const reason = activePlaylistQueue.reasons?.[item.id];
                        return (
                          <Box
                            key={`${item.id}-${idx}`}
                            component="button"
                            type="button"
                            onClick={() => {
                              setActivePlaylistQueue({ ...activePlaylistQueue, index: idx });
                              void openVideoNow(item, { keepPlaylist: true, pushBack: true });
                            }}
                            sx={{
                              width: "100%",
                              display: "flex",
                              alignItems: "center",
                              gap: 1.25,
                              p: 0.75,
                              border: 0,
                              borderRadius: 2,
                              textAlign: "left",
                              cursor: "pointer",
                              color: "inherit",
                              bgcolor: isActive ? "action.selected" : "transparent",
                              "&:hover": { bgcolor: isActive ? "action.selected" : "action.hover" },
                            }}
                          >
                            <Box
                              sx={{
                                width: 22,
                                flexShrink: 0,
                                textAlign: "center",
                                fontSize: 12,
                                color: isActive ? "primary.main" : "text.secondary",
                                display: "grid",
                                placeItems: "center",
                              }}
                            >
                              {isActive ? <PlayArrowIcon sx={{ fontSize: 15 }} /> : idx + 1}
                            </Box>
                            {item.thumbnailUrl ? (
                              <Box
                                component="img"
                                src={item.thumbnailUrl}
                                alt=""
                                loading="lazy"
                                sx={{ width: 76, aspectRatio: "16 / 9", objectFit: "cover", borderRadius: 1, flexShrink: 0 }}
                              />
                            ) : (
                              <Box sx={{ width: 76, aspectRatio: "16 / 9", borderRadius: 1, bgcolor: "action.hover", flexShrink: 0 }} />
                            )}
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Typography variant="body2" noWrap sx={{ fontWeight: isActive ? 700 : 500 }}>
                                {item.title}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                                {[item.channelTitle, item.durationText].filter(Boolean).join(" · ")}
                              </Typography>
                              {reason && (
                                <Stack direction="row" spacing={0.4} sx={{ alignItems: "center", color: "info.main", mt: 0.2 }}>
                                  <AutoAwesomeOutlinedIcon sx={{ fontSize: 11 }} />
                                  <Typography variant="caption" noWrap>
                                    {reason}
                                  </Typography>
                                </Stack>
                              )}
                            </Box>
                          </Box>
                        );
                      })}
                    </Box>
                  </Paper>
                ) : null
              }
              recommendationsSlot={
                <Box component="section" id="player-recommendations" sx={{ mt: 3 }}>
                  <Stack direction="row" spacing={1.5} sx={{ alignItems: "baseline", mb: 1.5 }}>
                    <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                      Recommended Videos
                    </Typography>
                    {recsLoading ? (
                      <Typography variant="caption" color="text.secondary">
                        Loading up next…
                      </Typography>
                    ) : filteredRecommendations.length > 0 ? (
                      <Typography variant="caption" color="text.secondary">
                        {filteredRecommendations.length} videos
                      </Typography>
                    ) : null}
                  </Stack>
                  {filteredRecommendations.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                      {recsLoading
                        ? "Fetching related videos from YouTube…"
                        : "No matching recommendations right now."}
                    </Typography>
                  ) : (
                    <Box
                      sx={{
                        display: "grid",
                        gridTemplateColumns: {
                          xs: "1fr",
                          sm: "repeat(auto-fill, minmax(260px, 1fr))",
                          lg: "repeat(auto-fill, minmax(280px, 1fr))",
                        },
                        gap: 2,
                      }}
                    >
                      {filteredRecommendations.map((rec) => (
                        <VideoCard
                          key={rec.id}
                          video={rec}
                          onSelect={handleSelectVideoStable}
                          onOpenChannel={handleOpenChannelStable}
                          onToggleWatched={handleToggleWatchedStable}
                          onReportAi={requestReportVideoAi}
                          onMuteTopic={handleRequestMuteTopic}
                          isWantToWatch={wantToWatchIds.has(rec.id)}
                          onToggleWantToWatch={handleToggleWantToWatchStable}
                          isCached={cachedVideoIds.has(rec.id)}
                          isDownloading={downloadingVideoIds.has(rec.id)}
                          onCacheVideo={(v) => void handleCacheVideo(v)}
                          onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
                          hoverPreviewEnabled={prefs.hoverVideoPreview}
                        />
                      ))}
                    </Box>
                  )}
                  <InfiniteScrollSentinel
                    hasMore={Boolean(recsContinuation)}
                    loading={loadingMoreRecs}
                    onLoadMore={() => void handleLoadMoreRecommendations()}
                    label="Load more recommendations"
                  />
                </Box>
              }
            />
          )}

          {activeSection === "home" && (
            <HomeFeedView
              mode={homeMode}
              onChangeMode={setHomeMode}
              homeFeed={homeFeed}
              subsFeed={subsFeed}
              selectedChannelsVideos={selectedChannelsVideos}
              selectedChannelsLoading={selectedChannelsLoading}
              channels={guideChannels}
              selectedChannelIds={selectedChannelIds}
              onToggleChannelSelect={(channelId) => {
                setSelectedChannelIds((prev) =>
                  prev.includes(channelId)
                    ? prev.filter((id) => id !== channelId)
                    : [...prev, channelId],
                );
              }}
              onClearSelectedChannels={() => setSelectedChannelIds([])}
              loading={homeMode === "subscriptions" ? subsLoading : feedLoading}
              loadingMore={homeMode === "subscriptions" ? loadingMoreSubs : loadingMoreHome}
              error={feedError}
              isAuthenticated={authState.isAuthenticated}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              hideShortsDefault={prefs.hideShortsDefault}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
              statsForNerds={prefs.statsForNerds}
              developerMode={prefs.developerMode}
              onToggleHideAi={toggleHideAi}
              mutedTopics={mutedTopicStrings}
              onMuteTopic={handleRequestMuteTopic}
              onNotInterested={(v) => void handleNotInterested(v)}
              onBlockChannel={(cid, title) => void handleBlockChannel(cid, title)}
              onAddWatchLater={(v) => void handleAddWatchLater(v)}
              onRefresh={() => {
                if (homeMode === "for_you") void fetchHome(true);
                else if (homeMode === "subscriptions") void fetchSubscriptions(true);
                else void fetchSelectedChannelsFeed(selectedChannelIds, true);
              }}
              onLoadMore={() => {
                if (homeMode === "for_you") void handleLoadMoreHome();
                else if (homeMode === "subscriptions") void handleLoadMoreSubs();
              }}
              onSignIn={() => {
                setLocalAccountError(null);
                setLocalAccountModalOpen(true);
              }}
              onOpenSystem={() => navigate("system")}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onToggleWatched={handleToggleWatchedStable}
              onReportAi={requestReportVideoAi}
              wantToWatchIds={wantToWatchIds}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              cachedVideoIds={cachedVideoIds}
              downloadingVideoIds={downloadingVideoIds}
              onCacheVideo={(v) => void handleCacheVideo(v)}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
            />
          )}

          {activeSection === "subscriptions" && (
            <SubscriptionsView
              feed={subsFeed}
              loading={subsLoading}
              loadingMore={loadingMoreSubs}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              onToggleHideAi={toggleHideAi}
              onRefresh={() => void fetchSubscriptions(true)}
              onLoadMore={() => void handleLoadMoreSubs()}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onToggleWatched={handleToggleWatchedStable}
              onReportAi={requestReportVideoAi}
              mutedTopics={mutedTopicStrings}
              onMuteTopic={handleRequestMuteTopic}
              wantToWatchIds={wantToWatchIds}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              cachedVideoIds={cachedVideoIds}
              downloadingVideoIds={downloadingVideoIds}
              onCacheVideo={(v) => void handleCacheVideo(v)}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "channel" && (
            <ChannelView
              page={channelPage}
              loading={channelLoading}
              loadingMore={loadingMoreChannel}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              onToggleHideAi={toggleHideAi}
              onBack={() => navigate(prevSection)}
              onChangeTab={(tab) => {
                if (channelPage) void openChannel(channelPage.channel.id, tab);
              }}
              onLoadMore={() => void handleLoadMoreChannel()}
              onToggleSubscribe={(id, subscribe) => {
                void setChannelSubscription(id, subscribe).then(() => {
                  setChannelPage((prev) =>
                    prev
                      ? { ...prev, channel: { ...prev.channel, isSubscribed: subscribe } }
                      : prev,
                  );
                  setSubsFeed(null);
                  void getGuideChannels(true).then(setGuideChannels).catch(() => {});
                });
              }}
              onAiPlaylistsUpdated={(cid, nextList) => {
                setChannelPage((prev) =>
                  prev && prev.channel.id === cid ? { ...prev, aiPlaylists: nextList } : prev,
                );
              }}
              onSelectVideo={handleSelectVideoStable}
              onPlayPlaylist={(pl, startIndex) => {
                const target = pl.items[startIndex];
                if (!target) return;
                setActivePlaylistQueue({
                  id: pl.id,
                  title: pl.title,
                  source: pl.source,
                  items: pl.items,
                  index: startIndex,
                  reasons: pl.reasons,
                });
                void openVideoNow(target, { keepPlaylist: true, pushBack: true });
              }}
              onToggleWatched={handleToggleWatchedStable}
              onReportAi={requestReportVideoAi}
              mutedTopics={mutedTopicStrings}
              onMuteTopic={handleRequestMuteTopic}
              wantToWatchIds={wantToWatchIds}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              cachedVideoIds={cachedVideoIds}
              downloadingVideoIds={downloadingVideoIds}
              onCacheVideo={(v) => void handleCacheVideo(v)}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "history" && (
            <HistoryView
              groups={historyGroups}
              loading={historyLoading}
              onRefresh={() => void fetchHistory(true)}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onRemoveItem={(v) => {
                void removeHistoryItem(v.id).then(() => {
                  setHistoryGroups((prev) =>
                    prev
                      .map((g) => ({ ...g, videos: g.videos.filter((item) => item.id !== v.id) }))
                      .filter((g) => g.videos.length > 0),
                  );
                });
              }}
              onReportAi={requestReportVideoAi}
              onMuteTopic={handleRequestMuteTopic}
              cachedVideoIds={cachedVideoIds}
              downloadingVideoIds={downloadingVideoIds}
              onCacheVideo={(v) => void handleCacheVideo(v)}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "library" && (
            <LibraryView
              activePlaylist={activePlaylist}
              onChangePlaylist={(id) => void fetchLibrary(id)}
              localPlaylists={localPlaylists}
              selectedCustomPlaylistId={selectedCustomPlaylistId}
              customPlaylistVideos={customPlaylistVideos}
              onSelectCustomPlaylist={(id) => void handleSelectCustomPlaylist(id)}
              onDeleteCustomPlaylist={(id) => void handleDeleteCustomPlaylist(id)}
              onRemoveFromLocalPlaylist={(pid, vid) => void handleRemoveFromLocalPlaylist(pid, vid)}
              feed={libraryFeed}
              wantToWatchVideos={wantToWatchVideos}
              wantToWatchIds={wantToWatchIds}
              smartCacheStatus={smartCacheStatus}
              runningSmartDownload={runningSmartDownload}
              smartDownloadMessage={smartDownloadMessage}
              onRunSmartDownload={() => void handleRunSmartDownload()}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
              onClearCachedVideos={() => void handleClearSmartCache()}
              cachedVideoIds={cachedVideoIds}
              downloadingVideoIds={downloadingVideoIds}
              onCacheVideo={(v) => void handleCacheVideo(v)}
              loading={libraryLoading}
              onRefresh={() => void fetchLibrary(activePlaylist)}
              onSelectVideo={handleSelectVideoStable}
              onPlayPlaylist={(pl, startIndex) => {
                const target = pl.items[startIndex];
                if (!target) return;
                setActivePlaylistQueue({
                  id: pl.id,
                  title: pl.title,
                  source: pl.source,
                  items: pl.items,
                  index: startIndex,
                  reasons: pl.reasons,
                });
                void openVideoNow(target, { keepPlaylist: true, pushBack: true });
              }}
              onOpenChannel={handleOpenChannelStable}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              onReportAi={requestReportVideoAi}
              onMuteTopic={handleRequestMuteTopic}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "downloads" && (
            <DownloadsView
              smartCacheStatus={smartCacheStatus}
              runningSmartDownload={runningSmartDownload}
              smartDownloadMessage={smartDownloadMessage}
              onRefresh={() => void refreshSmartCache()}
              onRunSmartDownload={() => void handleRunSmartDownload()}
              onRetryVideo={(v) => void handleCacheVideo(v)}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
              onClearCachedVideos={() => void handleClearSmartCache()}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onOpenSettings={() => {
                try {
                  window.localStorage.setItem("yt-rust:settings-tab", "smart_cache");
                } catch {
                  // ignore storage errors
                }
                navigate("settings");
              }}
            />
          )}

          {activeSection === "search" && (
            <SearchView
              query={searchQuery}
              feed={searchFeed}
              loading={searchLoading}
              loadingMore={loadingMoreSearch}
              error={searchError}
              onRetry={() => void runSearch(searchQuery, searchFilterParams)}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              statsForNerds={prefs.statsForNerds}
              onToggleHideAi={toggleHideAi}
              onFilter={(p) => void runSearch(searchQuery, p)}
              onLoadMore={() => void handleLoadMoreSearch()}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onReportAi={requestReportVideoAi}
              mutedTopics={mutedTopicStrings}
              onMuteTopic={handleRequestMuteTopic}
              wantToWatchIds={wantToWatchIds}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              cachedVideoIds={cachedVideoIds}
              downloadingVideoIds={downloadingVideoIds}
              onCacheVideo={(v) => void handleCacheVideo(v)}
              onDeleteCachedVideo={(id) => void handleDeleteCachedVideo(id)}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "changelog" && <ChangelogView appInfo={appInfo} />}

          {activeSection === "code_stats" && <CodeStatsView />}

          {activeSection === "user_stats" && (
            <UserStatsView onOpenChannel={(id) => void openChannel(id)} />
          )}

          {activeSection === "settings" && (
            <SettingsView
              prefs={prefs}
              mutedTopics={mutedTopics}
              onAddMutedTopic={(t) => void handleAddMutedTopics([t])}
              onRemoveMutedTopic={(t) => void handleRemoveMutedTopic(t)}
              onUpdate={updatePrefs}
              onReset={() => setPrefs(DEFAULT_PREFERENCES)}
              onClearCache={async () => {
                await clearAppCache();
                setHomeFeed(null);
                setSubsFeed(null);
                setSelectedChannelCache({});
                void fetchHome(true);
                void refreshDiagnostics();
              }}
              isAuthenticated={authState.isAuthenticated}
              onSignOut={() => void handleSignOut()}
              smartCacheStatus={smartCacheStatus}
              runningSmartDownload={runningSmartDownload}
              smartDownloadMessage={smartDownloadMessage}
              onRefreshSmartCache={refreshSmartCache}
              onRunSmartDownload={handleRunSmartDownload}
              onClearSmartCache={handleClearSmartCache}
              lockStatus={lockStatus}
              onLockStatusChange={setLockStatus}
              onLockNow={() => void handleLockNow()}
              onDataImported={async () => {
                await refreshAllAccountData();
              }}
              onOpenGoogleImport={() => setGoogleImportOpen(true)}
              blockedChannels={blockedChannels}
              onBlockedChannelsChange={setBlockedChannels}
              onAccountDataReset={async () => {
                setHomeFeed(null);
                setSubsFeed(null);
                setSelectedChannelCache({});
                setGuideChannels([]);
                setHistoryGroups([]);
                setWantToWatchIds(new Set());
                setWantToWatchVideos([]);
                setMutedTopics([]);
                setHomeMode("for_you");
                setSelectedChannelIds([]);
                await Promise.allSettled([
                  getGuideChannels(true).then(setGuideChannels),
                  getWantToWatchIds().then((ids) => setWantToWatchIds(new Set(ids))),
                  getWantToWatch().then(setWantToWatchVideos),
                  listMutedTopics().then(setMutedTopics),
                  fetchHistory(true),
                  fetchHome(true),
                  refreshDiagnostics(),
                ]);
              }}
            />
          )}

          {activeSection === "system" && (
            <FoundationHome
              activeSection="system"
              appInfo={appInfo}
              dbHealth={dbHealth}
              cacheStats={cacheStats}
              ipcLatencyMs={ipcLatencyMs}
              refreshing={refreshing}
              onRefresh={() => void refreshDiagnostics()}
            />
          )}
          </div>
        </main>

        <MobileBottomNav
          activeSection={activeSection}
          onSelectSection={handleSelectSection}
          developerMode={prefs.developerMode}
          hiddenNavItems={prefs.hiddenNavItems}
        />
      </div>

      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        appInfo={appInfo}
        dbHealth={dbHealth}
        cacheStats={cacheStats}
        onOpenChangelog={() => handleSelectSection("changelog")}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        channels={guideChannels}
        developerMode={prefs.developerMode}
        onNavigate={handleSelectSection}
        onSearch={(q) => void runSearch(q)}
        onOpenChannel={(id) => void openChannel(id)}
      />

      <SwitchVideoModal
        currentVideo={pendingSwitchVideo ? activeVideo : null}
        nextVideo={pendingSwitchVideo}
        onCancel={() => setPendingSwitchVideo(null)}
        onConfirm={(dontAskAgain) => {
          const target = pendingSwitchVideo;
          setPendingSwitchVideo(null);
          if (dontAskAgain) {
            updatePrefs({ confirmBeforeSwitchVideo: false });
          }
          if (target) {
            void openVideoNow(target);
          }
        }}
      />

      <FlagAiModal
        request={pendingFlagAi}
        onCancel={() => setPendingFlagAi(null)}
        onConfirm={(req, alsoFlagChannel) => void handleConfirmFlagAi(req, alsoFlagChannel)}
      />

      <MuteTopicModal
        video={pendingMuteTopicVideo}
        onCancel={() => setPendingMuteTopicVideo(null)}
        onConfirm={(topics, sourceId) => {
          setPendingMuteTopicVideo(null);
          void handleAddMutedTopics(topics, sourceId);
        }}
      />

      <GoogleImportModal
        open={googleImportOpen}
        onClose={() => setGoogleImportOpen(false)}
        onImported={() => void refreshAllAccountData()}
      />

      <CreateLocalAccountModal
        open={localAccountModalOpen}
        loading={localAccountCreating}
        error={localAccountError}
        onClose={() => setLocalAccountModalOpen(false)}
        onSubmit={(params) => void handleCreateLocalAccount(params)}
      />

      {showBackToTop && (
        <Fab
          size="small"
          color="primary"
          onClick={() => mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
          title="Back to top"
          aria-label="Back to top"
          sx={{
            position: "fixed",
            right: 20,
            bottom: hasMiniPlayer || playerFloating ? { xs: 80, md: 250 } : { xs: 78, md: 24 },
            zIndex: (t) => t.zIndex.fab,
          }}
        >
          <ArrowUpwardIcon fontSize="small" />
        </Fab>
      )}
    </div>
  );
}

export default App;
