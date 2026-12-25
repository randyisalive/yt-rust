import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { VideoCard } from "./components/feed/VideoCard";
import { HomeFeedView } from "./components/feed/HomeFeedView";
import { MobileBottomNav } from "./components/layout/MobileBottomNav";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { AboutModal } from "./components/modals/AboutModal";
import { CommandPalette } from "./components/modals/CommandPalette";
import { CreateLocalAccountModal } from "./components/modals/CreateLocalAccountModal";
import { FlagAiModal, type FlagAiRequest } from "./components/modals/FlagAiModal";
import { ImportCookiesModal } from "./components/modals/ImportCookiesModal";
import { MuteTopicModal } from "./components/modals/MuteTopicModal";
import { SwitchVideoModal } from "./components/modals/SwitchVideoModal";
import { OnboardingView } from "./components/onboarding/OnboardingView";
import { VideoPlayerView } from "./components/player/VideoPlayerView";
import { ChangelogView } from "./components/views/ChangelogView";
import { ChannelView } from "./components/views/ChannelView";
import { CodeStatsView } from "./components/views/CodeStatsView";
import { FoundationHome } from "./components/views/FoundationHome";
import { HistoryView } from "./components/views/HistoryView";
import { LibraryView, type LibraryTab } from "./components/views/LibraryView";
import { SearchView } from "./components/views/SearchView";
import { SettingsView } from "./components/views/SettingsView";
import { SubscriptionsView } from "./components/views/SubscriptionsView";
import { UserStatsView } from "./components/views/UserStatsView";
import {
  addGoogleAccount,
  addMutedTopic,
  checkVideosAiBatch,
  clearAppCache,
  createLocalAccount,
  flagChannelAi,
  getAppInfo,
  getAuthState,
  getCacheStats,
  getChannelPage,
  getDbHealth,
  getGuideChannels,
  getHomeFeed,
  getLibraryPlaylist,
  getSubscriptionsFeed,
  getVideoComments,
  getVideoProgress,
  getVideoRecommendations,
  getWantToWatch,
  getWantToWatchIds,
  getWatchHistory,
  importCookieSession,
  isMacDesktop,
  isTauriRuntime,
  listMutedTopics,
  loadMoreHomeFeed,
  loadMoreSubscriptionsFeed,
  markVideoWatched,
  onAuthStateChanged,
  onDeepLinkOpenVideo,
  onHomeFeedUpdated,
  onMenuAction,
  rateVideo,
  recordVideoOpen,
  refreshAccount,
  removeAccount,
  removeHistoryItem,
  removeMutedTopic,
  reportVideoAi,
  reportWatchProgress,
  resolveVideoPlayer,
  searchYouTube,
  setChannelSubscription,
  setWantToWatch,
  signOut,
  startGoogleSignIn,
  switchAccount,
} from "./lib/ipc";
import { filterOutAiVideos } from "./lib/aiFilter";
import { filterOutMutedTopics } from "./lib/topicFilter";
import { clearScroll } from "./lib/scrollMemory";
import {
  DEFAULT_PREFERENCES,
  type AppInfo,
  type AuthState,
  type CacheStats,
  type Channel,
  type ChannelPageResponse,
  type CommentItem,
  type DbHealth,
  type FeedResponse,
  type HistoryGroup,
  type HomeFeedMode,
  type MutedTopic,
  type NavSection,
  type PlaybackStreamSet,
  type UserPreferences,
  type VideoSummary,
} from "./types/app";

const STORAGE_HOME_MODE = "yt-rust:home-mode";
const STORAGE_SELECTED_CHANNELS = "yt-rust:selected-home-channels";
const STORAGE_PREFS = "yt-rust:preferences";

const SECTION_TITLES: Partial<Record<NavSection, string>> = {
  home: "Home",
  subscriptions: "Subscriptions",
  history: "Watch history",
  library: "Library",
  user_stats: "User stats",
  settings: "Settings",
  changelog: "Changelog",
  code_stats: "Code stats",
  system: "Roadmap & status",
};

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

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
  const [recsLoading, setRecsLoading] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [playerFloating, setPlayerFloating] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const aiCheckedRef = useRef<Set<string>>(new Set());
  // Scroll memory for .main-scroll sections (Home keeps its own inside HomeFeedView).
  const scrollMemoryRef = useRef<Map<string, number>>(new Map());
  const currentSectionRef = useRef<NavSection>("home");
  const restoreTargetRef = useRef<NavSection | null>(null);
  const goBackRef = useRef<() => void>(() => {});
  const lastChannelRequestRef = useRef<{ id: string; tab: string } | null>(null);
  const [viewErrors, setViewErrors] = useState<Record<string, string | null>>({});
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 769px) and (max-width: 1100px)").matches,
  );
  const setViewError = useCallback((key: string, msg: string | null) => {
    setViewErrors((prev) => (prev[key] === msg ? prev : { ...prev, [key]: msg }));
  }, []);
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
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cookieModalOpen, setCookieModalOpen] = useState(false);
  const [cookieImporting, setCookieImporting] = useState(false);
  const [cookieError, setCookieError] = useState<string | null>(null);
  const [localAccountModalOpen, setLocalAccountModalOpen] = useState(false);
  const [localAccountCreating, setLocalAccountCreating] = useState(false);
  const [localAccountError, setLocalAccountError] = useState<string | null>(null);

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
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);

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

  const scrollContentTop = useCallback(
    (behavior: ScrollBehavior) => {
      const el =
        activeSection === "home"
          ? document.querySelector<HTMLElement>(".home-feed-scroll")
          : mainScrollRef.current;
      el?.scrollTo({ top: 0, behavior });
    },
    [activeSection],
  );

  const navigate = useCallback(
    (next: NavSection) => {
      if (next === activeSection) {
        scrollContentTop("smooth");
        return;
      }
      if (next !== "player" && activeSection !== "player") {
        setPrevSection(activeSection);
      }
      if (next === "home") clearScroll("home");
      setActiveSection(next);
    },
    [activeSection, scrollContentTop],
  );

  // Returning (Back / Esc / minimize) keeps the scroll offset of the section we return to.
  const returnToSection = useCallback((target: NavSection) => {
    restoreTargetRef.current = target;
    setActiveSection(target);
  }, []);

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
      setViewError("subs", null);
      try {
        const [feed, channels] = await Promise.all([
          getSubscriptionsFeed(forceRefresh),
          getGuideChannels(forceRefresh),
        ]);
        setSubsFeed(feed);
        setGuideChannels(channels);
        scanVideosForAi(feed.videos);
      } catch (err) {
        setViewError("subs", errMsg(err));
      } finally {
        setSubsLoading(false);
      }
    },
    [scanVideosForAi, setViewError],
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

  const fetchHistory = useCallback(
    async (forceRefresh = false) => {
      setHistoryLoading(true);
      setViewError("history", null);
      try {
        const groups = await getWatchHistory(forceRefresh);
        setHistoryGroups(groups);
      } catch (err) {
        setViewError("history", errMsg(err));
      } finally {
        setHistoryLoading(false);
      }
    },
    [setViewError],
  );

  const fetchLibrary = useCallback(
    async (tab: LibraryTab) => {
      setActivePlaylist(tab);
      setLibraryLoading(true);
      setViewError("library", null);
      try {
        if (tab === "WTW") {
          const list = await getWantToWatch();
          setWantToWatchVideos(list);
          setWantToWatchIds(new Set(list.map((v) => v.id)));
        } else {
          const feed = await getLibraryPlaylist(tab);
          setLibraryFeed(feed);
        }
      } catch (err) {
        setViewError("library", errMsg(err));
      } finally {
        setLibraryLoading(false);
      }
    },
    [setViewError],
  );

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
      lastChannelRequestRef.current = { id: channelId, tab };
      setActiveSection("channel");
      if (activeSection === "channel") {
        mainScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
      }
      // Don't flash the previous channel's videos while the new one loads.
      setChannelPage((prev) => (prev && prev.channel.id === channelId ? prev : null));
      setChannelLoading(true);
      setViewError("channel", null);
      try {
        const page = await getChannelPage(channelId, tab);
        setChannelPage(page);
        scanVideosForAi(page.videos);
      } catch (err) {
        setViewError("channel", errMsg(err));
      } finally {
        setChannelLoading(false);
      }
    },
    [activeSection, scanVideosForAi, setViewError],
  );

  const openVideoNow = useCallback(
    async (video: VideoSummary) => {
      if (activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setActiveSection("player");

      // If clicking the exact video already playing in Mini-Player, just expand without reloading!
      if (activeVideo?.id === video.id && streamSet) {
        return;
      }

      setActiveVideo(video);
      setStreamSet(null);
      setPlayerError(null);
      setCommentsOpen(false);
      setComments([]);
      setRecommendations([]);
      setRecsLoading(true);
      setPlayerLoading(true);
      void recordVideoOpen();

      // Load real YouTube recommendations in parallel so Up Next appears quickly below the player.
      void getVideoRecommendations(video.id)
        .then((recs) => {
          setRecommendations(recs);
          scanVideosForAi(recs);
        })
        .finally(() => setRecsLoading(false));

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
    [activeSection, activeVideo?.id, streamSet, prefs.autoResume],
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
    setActiveVideo(null);
    setStreamSet(null);
    setCommentsOpen(false);
    if (activeSection === "player") {
      returnToSection(prevSection === "player" ? "home" : prevSection);
    }
  }, [activeSection, prevSection, returnToSection]);

  const minimizePlayer = useCallback(() => {
    if (activeSection === "player") {
      returnToSection(prevSection === "player" ? "home" : prevSection);
    }
  }, [activeSection, prevSection, returnToSection]);

  const expandPlayer = useCallback(() => {
    if (activeSection !== "player") {
      setPrevSection(activeSection);
      setActiveSection("player");
    }
  }, [activeSection]);

  // Back / Esc: leave the current page and land where the user was, scroll position included.
  const goBack = useCallback(() => {
    if (activeSection === "player") {
      minimizePlayer();
      return;
    }
    if (activeSection === "home") return;
    returnToSection(prevSection !== activeSection && prevSection !== "player" ? prevSection : "home");
  }, [activeSection, prevSection, minimizePlayer, returnToSection]);
  goBackRef.current = goBack;

  const runSearch = useCallback(
    async (query: string, filterParams: string | null = null) => {
      if (activeSection !== "search" && activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setSearchQuery(query);
      setSearchFilterParams(filterParams);
      setSearchLoading(true);
      setViewError("search", null);
      setActiveSection("search");
      if (activeSection === "search") {
        mainScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
      }
      try {
        const res = await searchYouTube(query, filterParams, null);
        setSearchFeed(res);
        scanVideosForAi(res.videos);
      } catch (err) {
        setSearchFeed(null);
        setViewError("search", errMsg(err));
      } finally {
        setSearchLoading(false);
      }
    },
    [activeSection, scanVideosForAi, setViewError],
  );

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

  // Global shortcuts: Cmd/Ctrl+K palette, Esc = Back, online/offline listeners.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const t = e.target as HTMLElement | null;
        const tag = t?.tagName;
        const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable;
        const modalOpen = document.querySelector(".modal-backdrop");
        if (!typing && !modalOpen) {
          e.preventDefault();
          const input = document.querySelector<HTMLInputElement>(".search-input");
          if (input && input.offsetParent !== null) {
            input.focus();
            input.select();
          } else {
            document.querySelector<HTMLButtonElement>(".mobile-search-trigger")?.click();
          }
        }
      }
      if (e.key === "Escape") {
        const t = e.target as HTMLElement | null;
        const tag = t?.tagName;
        const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable;
        // Something transient is open: let it close itself first (modal, menu, dropdown, drawer).
        const transientOpen = document.querySelector(
          ".modal-backdrop, .video-action-menu, .account-dropdown, .suggestions-dropdown, .player-more-menu, .sidebar-mobile-open",
        );
        setMobileMenuOpen(false);
        if (typing || transientOpen || document.fullscreenElement || e.defaultPrevented) return;
        goBackRef.current();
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

  useEffect(() => {
    void refreshDiagnostics();
    void fetchHome(false);
    void getGuideChannels(false).then(setGuideChannels).catch(() => {});
    void getWantToWatchIds().then((ids) => setWantToWatchIds(new Set(ids)));
    void getWantToWatch().then(setWantToWatchVideos);
    void listMutedTopics().then(setMutedTopics);

    let unlistenAuth: (() => void) | undefined;
    let unlistenFeed: (() => void) | undefined;

    void onAuthStateChanged((next) => {
      setAuthState(next);
      setSigningIn(false);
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
  }, [refreshDiagnostics, fetchHome, fetchSubscriptions]);

  const handleSelectSection = useCallback(
    (section: NavSection) => {
      navigate(section);
      if (section === "subscriptions" && !subsFeed) void fetchSubscriptions(false);
      if (section === "history") void fetchHistory(false);
      if (section === "library") void fetchLibrary(activePlaylist);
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
        case "check_updates":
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

  const handleSignIn = useCallback(async () => {
    setAuthError(null);
    if (!isTauriRuntime()) {
      setCookieError(null);
      setCookieModalOpen(true);
      return;
    }
    setSigningIn(true);
    try {
      await startGoogleSignIn();
    } catch (err) {
      setSigningIn(false);
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleAddAccount = useCallback(async () => {
    setAuthError(null);
    if (!isTauriRuntime()) {
      setCookieError(null);
      setCookieModalOpen(true);
      return;
    }
    setSigningIn(true);
    try {
      await addGoogleAccount();
    } catch (err) {
      setSigningIn(false);
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  }, []);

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

  const handleImportCookies = useCallback(
    async (cookieHeader: string) => {
      setCookieError(null);
      setCookieImporting(true);
      try {
        const next = await importCookieSession(cookieHeader);
        setAuthState(next);
        setCookieModalOpen(false);
        setSkipOnboarding(false);
        setHomeFeed(null);
        setSubsFeed(null);
        setGuideChannels([]);
        setHistoryGroups([]);
        setSelectedChannelCache({});
        if (next.isAuthenticated) {
          void fetchHome(true);
          void fetchSubscriptions(true);
        }
        void refreshDiagnostics();
      } catch (err) {
        setCookieError(err instanceof Error ? err.message : String(err));
      } finally {
        setCookieImporting(false);
      }
    },
    [fetchHome, fetchSubscriptions, refreshDiagnostics],
  );

  const handleSignOut = useCallback(async () => {
    const next = await signOut();
    setAuthState(next);
    setHomeFeed(null);
    setSubsFeed(null);
    setGuideChannels([]);
    setHistoryGroups([]);
    setSelectedChannelCache({});
    setActiveVideo(null);
    setSkipOnboarding(false);
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleRefreshAccount = useCallback(async () => {
    try {
      const next = await refreshAccount();
      setAuthState(next);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const filteredRecommendations = useMemo(() => {
    const base = recommendations.length > 0
      ? recommendations
      : [...(homeFeed?.videos ?? []), ...(subsFeed?.videos ?? [])].filter(
          (v) => v.id !== activeVideo?.id,
        );
    const seen = new Set<string>();
    const unique = base.filter((v) => {
      if (!v.id || v.id === activeVideo?.id || seen.has(v.id)) return false;
      seen.add(v.id);
      return true;
    });
    const afterAi = filterOutAiVideos(unique, prefs.hideAiVideos, prefs.strictAiKeywords).visible;
    return filterOutMutedTopics(afterAi, mutedTopicStrings).visible.slice(0, 16);
  }, [
    recommendations,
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

  // Always jump to the top when opening / expanding the player so the video is immediately in view.
  useEffect(() => {
    if (activeSection !== "player") return;
    mainScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
    const raf = window.requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeSection, activeVideo?.id]);

  // Scroll handling on section change (runs before paint so there is no flash):
  //  - returning (Back / Esc / minimize) restores the remembered offset
  //  - any fresh navigation starts at the top
  // Home keeps its own scroller + memory inside HomeFeedView.
  useLayoutEffect(() => {
    currentSectionRef.current = activeSection;
    const el = mainScrollRef.current;
    if (!el || activeSection === "home" || activeSection === "player") {
      restoreTargetRef.current = null;
      return;
    }
    const top =
      restoreTargetRef.current === activeSection ? (scrollMemoryRef.current.get(activeSection) ?? 0) : 0;
    restoreTargetRef.current = null;
    el.scrollTo({ top, behavior: "instant" });
    scrollMemoryRef.current.set(activeSection, top);
  }, [activeSection]);

  // Window title reflects the current location.
  useEffect(() => {
    let title = SECTION_TITLES[activeSection] ?? "yt-rust";
    if (activeSection === "player" && activeVideo) title = activeVideo.title;
    else if (activeSection === "search") title = `Search: ${searchQuery}`;
    else if (activeSection === "channel" && channelPage) title = channelPage.channel.title;
    document.title = `${title} · yt-rust`;
  }, [activeSection, activeVideo, searchQuery, channelPage]);

  // Auto-collapse the sidebar to icons on narrow desktop windows.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 769px) and (max-width: 1100px)");
    const onChange = () => setIsNarrow(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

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
    if (activeSection !== "player") {
      setPlayerFloating(false);
    }
  }, [activeSection]);

  if (authReady && !authState.isAuthenticated && !skipOnboarding) {
    return (
      <>
        <OnboardingView
          appInfo={appInfo}
          signingIn={signingIn}
          error={authError}
          onSignIn={() => void handleSignIn()}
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
        <ImportCookiesModal
          open={cookieModalOpen}
          loading={cookieImporting}
          error={cookieError}
          onClose={() => setCookieModalOpen(false)}
          onSubmit={(hdr) => void handleImportCookies(hdr)}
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
      <TopBar
        appInfo={appInfo}
        account={authState.account}
        accounts={authState.accounts ?? []}
        onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
        sidebarLocked={isNarrow}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onGoHome={() => handleSelectSection("home")}
        onOpenAbout={() => setAboutOpen(true)}
        onOpenSignIn={() => {
          setSkipOnboarding(false);
          void handleSignIn();
        }}
        onCreateLocalAccount={() => {
          setLocalAccountError(null);
          setLocalAccountModalOpen(true);
        }}
        onAddAccount={() => void handleAddAccount()}
        onSwitchAccount={(id) => void handleSwitchAccount(id)}
        onRemoveAccount={(id) => void handleRemoveAccount(id)}
        onSignOut={() => void handleSignOut()}
        onRefreshAccount={() => void handleRefreshAccount()}
        onSearch={(q) => void runSearch(q)}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      <div className="app-body">
        <Sidebar
          activeSection={activeSection}
          activeLibraryTab={activePlaylist}
          activeChannelId={channelPage?.channel.id ?? null}
          onSelectSection={handleSelectSection}
          onOpenWatchLater={() => {
            navigate("library");
            void fetchLibrary("WTW");
          }}
          wantToWatchCount={wantToWatchIds.size}
          collapsed={sidebarCollapsed || isNarrow}
          collapseLocked={isNarrow}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          appInfo={appInfo}
          channels={guideChannels}
          onOpenChannel={(id) => void openChannel(id)}
          onOpenAbout={() => setAboutOpen(true)}
          developerMode={prefs.developerMode}
          hiddenNavItems={prefs.hiddenNavItems}
        />

        <div className="main-column">
          {!isOnline && (
            <div className="offline-banner">
              Offline mode — browsing cached Home, Subscriptions &amp; Watch History from SQLite WAL.
            </div>
          )}

          <main
            ref={mainScrollRef}
            id="main-content"
            tabIndex={-1}
            className={`main-scroll ${hasMiniPlayer ? "main-with-mini-player" : ""} ${activeSection === "player" ? "main-player-active" : ""} ${activeSection === "home" ? "main-scroll-home" : ""}`}
            onScroll={(e) => {
              const top = e.currentTarget.scrollTop;
              const section = currentSectionRef.current;
              if (section !== "home" && section !== "player") {
                scrollMemoryRef.current.set(section, top);
              }
              const shouldShow = top > 520;
              setShowBackToTop((prev) => (prev === shouldShow ? prev : shouldShow));
            }}
          >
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
              onRetry={() => {
                if (activeVideo) {
                  setPlayerError(null);
                  setPlayerLoading(true);
                  void resolveVideoPlayer(activeVideo.id, true)
                    .then((resolved) => setStreamSet(resolved))
                    .catch((err) => setPlayerError(errMsg(err)))
                    .finally(() => setPlayerLoading(false));
                }
              }}
              onFloatingChange={setPlayerFloating}
              onOpenChannel={(id) => void openChannel(id)}
              onReportProgress={handleReportProgress}
              onReportAi={requestReportVideoAi}
              onFlagChannelAi={requestFlagChannelAi}
              onMuteTopic={handleRequestMuteTopic}
              isWantToWatch={wantToWatchIds.has(activeVideo.id)}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              onRate={(rating) => void rateVideo(activeVideo.id, rating)}
              commentsOpen={commentsOpen}
              onToggleComments={() => {
                const next = !commentsOpen;
                setCommentsOpen(next);
                if (next && comments.length === 0) {
                  void getVideoComments(activeVideo.id).then(setComments);
                }
              }}
              commentsSlot={
                <div className="comments-drawer">
                  <h3>Comments ({comments.length})</h3>
                  {comments.length === 0 ? (
                    <p className="muted-text">Loading comments...</p>
                  ) : (
                    comments.map((c) => (
                      <div key={c.id} className="comment-item">
                        {c.authorAvatarUrl ? (
                          <img src={c.authorAvatarUrl} alt={c.author} className="comment-avatar" />
                        ) : (
                          <span className="comment-avatar video-avatar-fallback">
                            {c.author.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <div>
                          <div className="comment-meta">
                            <strong>{c.author}</strong>{" "}
                            <span className="muted-text">{c.publishedText}</span>
                          </div>
                          <p className="comment-text">{c.text}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              }
              recommendationsSlot={
                <section className="player-recommendations">
                  <div className="player-recs-header">
                    <h2>Recommended Videos</h2>
                    {recsLoading && <span className="muted-text">Loading up next…</span>}
                  </div>
                  {filteredRecommendations.length === 0 ? (
                    <p className="muted-text">
                      {recsLoading
                        ? "Fetching related videos from YouTube…"
                        : "No matching recommendations right now."}
                    </p>
                  ) : (
                    <div className="video-grid player-recs-grid">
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
                          hoverPreviewEnabled={prefs.hoverVideoPreview}
                        />
                      ))}
                    </div>
                  )}
                </section>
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
                setSkipOnboarding(false);
                void handleSignIn();
              }}
              onOpenSystem={() => navigate("system")}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onToggleWatched={handleToggleWatchedStable}
              onReportAi={requestReportVideoAi}
              wantToWatchIds={wantToWatchIds}
              onToggleWantToWatch={handleToggleWantToWatchStable}
            />
          )}

          {activeSection === "subscriptions" && (
            <SubscriptionsView
              feed={subsFeed}
              loading={subsLoading}
              loadingMore={loadingMoreSubs}
              error={viewErrors.subs ?? null}
              isAuthenticated={authState.isAuthenticated}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              onToggleHideAi={toggleHideAi}
              onRefresh={() => void fetchSubscriptions(true)}
              onSignIn={() => {
                setSkipOnboarding(false);
                void handleSignIn();
              }}
              onLoadMore={() => void handleLoadMoreSubs()}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onToggleWatched={handleToggleWatchedStable}
              onReportAi={requestReportVideoAi}
              mutedTopics={mutedTopicStrings}
              onMuteTopic={handleRequestMuteTopic}
              wantToWatchIds={wantToWatchIds}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "channel" && (
            <ChannelView
              page={channelPage}
              loading={channelLoading}
              loadingMore={loadingMoreChannel}
              error={viewErrors.channel ?? null}
              onRetry={() => {
                const req = lastChannelRequestRef.current;
                if (req) void openChannel(req.id, req.tab);
              }}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              onToggleHideAi={toggleHideAi}
              onBack={() => goBack()}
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
              onSelectVideo={handleSelectVideoStable}
              onToggleWatched={handleToggleWatchedStable}
              onReportAi={requestReportVideoAi}
              mutedTopics={mutedTopicStrings}
              onMuteTopic={handleRequestMuteTopic}
              wantToWatchIds={wantToWatchIds}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "history" && (
            <HistoryView
              groups={historyGroups}
              loading={historyLoading}
              error={viewErrors.history ?? null}
              isAuthenticated={authState.isAuthenticated}
              onRefresh={() => void fetchHistory(true)}
              onSignIn={() => {
                setSkipOnboarding(false);
                void handleSignIn();
              }}
              onBrowseHome={() => navigate("home")}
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
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "library" && (
            <LibraryView
              activePlaylist={activePlaylist}
              onChangePlaylist={(id) => void fetchLibrary(id)}
              feed={libraryFeed}
              wantToWatchVideos={wantToWatchVideos}
              wantToWatchIds={wantToWatchIds}
              loading={libraryLoading}
              error={viewErrors.library ?? null}
              isAuthenticated={authState.isAuthenticated}
              onRefresh={() => void fetchLibrary(activePlaylist)}
              onSignIn={() => {
                setSkipOnboarding(false);
                void handleSignIn();
              }}
              onBrowseHome={() => navigate("home")}
              onSelectVideo={handleSelectVideoStable}
              onOpenChannel={handleOpenChannelStable}
              onToggleWantToWatch={handleToggleWantToWatchStable}
              onReportAi={requestReportVideoAi}
              onMuteTopic={handleRequestMuteTopic}
              hoverPreviewEnabled={prefs.hoverVideoPreview}
            />
          )}

          {activeSection === "search" && (
            <SearchView
              query={searchQuery}
              filterParams={searchFilterParams}
              feed={searchFeed}
              loading={searchLoading}
              loadingMore={loadingMoreSearch}
              error={viewErrors.search ?? null}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              statsForNerds={prefs.statsForNerds}
              onBack={() => goBack()}
              onRetry={() => void runSearch(searchQuery, searchFilterParams)}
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
        </main>

          <MobileBottomNav
            activeSection={activeSection}
            onSelectSection={handleSelectSection}
            developerMode={prefs.developerMode}
            hiddenNavItems={prefs.hiddenNavItems}
          />
        </div>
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

      <ImportCookiesModal
        open={cookieModalOpen}
        loading={cookieImporting}
        error={cookieError}
        onClose={() => setCookieModalOpen(false)}
        onSubmit={(hdr) => void handleImportCookies(hdr)}
      />

      <CreateLocalAccountModal
        open={localAccountModalOpen}
        loading={localAccountCreating}
        error={localAccountError}
        onClose={() => setLocalAccountModalOpen(false)}
        onSubmit={(params) => void handleCreateLocalAccount(params)}
      />

      {showBackToTop && activeSection !== "home" && (
        <button
          type="button"
          className={`back-to-top-btn ${hasMiniPlayer || playerFloating ? "back-to-top-with-mini" : ""}`}
          onClick={() => mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
          title="Back to top"
          aria-label="Back to top"
        >
          <ArrowUp size={16} />
        </button>
      )}
    </div>
  );
}

export default App;
