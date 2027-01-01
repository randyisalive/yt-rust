import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { BarChart3, History, Home, Library, TvMinimalPlay } from "lucide-react-native";
import { LockScreen } from "./src/components/LockScreen";
import {
  AccountSwitcherModal,
  CreateLocalAccountModal,
  ImportCookiesModal,
  SwitchVideoModal,
  VideoActionSheet,
} from "./src/components/Modals";
import { PlayerHost } from "./src/components/PlayerHost";
import { TopBar } from "./src/components/TopBar";
import { YtServerClient } from "./src/lib/api";
import { filterOutAiVideos, filterOutMutedTopics } from "./src/lib/filters";
import {
  loadHomeMode,
  loadPrefs,
  loadSelectedChannelIds,
  loadServerUrl,
  saveHomeMode,
  savePrefs,
  saveSelectedChannelIds,
  saveServerUrl,
} from "./src/lib/storage";
import { ChannelScreen } from "./src/screens/ChannelScreen";
import { ConnectServerScreen } from "./src/screens/ConnectServerScreen";
import { HistoryScreen } from "./src/screens/HistoryScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { LibraryScreen } from "./src/screens/LibraryScreen";
import { SearchScreen } from "./src/screens/SearchScreen";
import { StatsAndSettingsScreen } from "./src/screens/StatsAndSettingsScreen";
import { SubscriptionsScreen } from "./src/screens/SubscriptionsScreen";
import { colors } from "./src/theme";
import {
  DEFAULT_MOBILE_PREFS,
  type AccessLockStatus,
  type ActivePlaylistQueue,
  type AuthState,
  type BandwidthStats,
  type Channel,
  type ChannelPageResponse,
  type CommentItem,
  type FeedResponse,
  type HistoryGroup,
  type HomeFeedMode,
  type LibraryTab,
  type MobilePrefs,
  type MutedTopic,
  type PlaybackStreamSet,
  type SmartCacheStatus,
  type TabId,
  type UserStats,
  type VideoSummary,
} from "./src/types/api";

const TAB_BAR_HEIGHT = 60;

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <YtRustMobileShell />
    </SafeAreaProvider>
  );
}

function YtRustMobileShell() {
  const insets = useSafeAreaInsets();
  const aiCheckedRef = useRef<Set<string>>(new Set());

  const [booting, setBooting] = useState(true);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [serverDraft, setServerDraft] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<MobilePrefs>(DEFAULT_MOBILE_PREFS);
  const [authState, setAuthState] = useState<AuthState>({
    isAuthenticated: false,
    account: null,
    accounts: [],
    hasKeychainSession: false,
  });

  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [searchOpen, setSearchOpen] = useState(false);
  const [channelPage, setChannelPage] = useState<ChannelPageResponse | null>(null);
  const [channelLoading, setChannelLoading] = useState(false);
  const [loadingMoreChannel, setLoadingMoreChannel] = useState(false);

  const [homeMode, setHomeMode] = useState<HomeFeedMode>("for_you");
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);
  const [selectedChannelCache, setSelectedChannelCache] = useState<Record<string, VideoSummary[]>>(
    {},
  );
  const [homeFeed, setHomeFeed] = useState<FeedResponse | null>(null);
  const [homeLoading, setHomeLoading] = useState(false);
  const [loadingMoreHome, setLoadingMoreHome] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);

  const [subsFeed, setSubsFeed] = useState<FeedResponse | null>(null);
  const [subsLoading, setSubsLoading] = useState(false);
  const [loadingMoreSubs, setLoadingMoreSubs] = useState(false);
  const [guideChannels, setGuideChannels] = useState<Channel[]>([]);

  const [historyGroups, setHistoryGroups] = useState<HistoryGroup[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [libraryTab, setLibraryTab] = useState<LibraryTab>("WTW");
  const [libraryFeed, setLibraryFeed] = useState<FeedResponse | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [wantToWatchIds, setWantToWatchIds] = useState<Set<string>>(new Set());
  const [wantToWatchVideos, setWantToWatchVideos] = useState<VideoSummary[]>([]);
  const [mutedTopics, setMutedTopics] = useState<MutedTopic[]>([]);

  const [userStats, setUserStats] = useState<UserStats | null>(null);
  const [bandwidth, setBandwidth] = useState<BandwidthStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [settingsSubTab, setSettingsSubTab] = useState<"stats" | "settings">("stats");

  // Access Lock
  const [lockStatus, setLockStatus] = useState<AccessLockStatus>({
    enabled: false,
    unlocked: true,
    mode: "pin",
    autoLockMinutes: 0,
    envManaged: false,
  });
  const [unlocking, setUnlocking] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);

  // Smart Downloads (AI 9router)
  const [smartCache, setSmartCache] = useState<SmartCacheStatus | null>(null);
  const [runningAiDownload, setRunningAiDownload] = useState(false);

  // Persistent Player state & Playlist Queue
  const [activeVideo, setActiveVideo] = useState<VideoSummary | null>(null);
  const [playerMode, setPlayerMode] = useState<"full" | "mini">("full");
  const [preferOffline, setPreferOffline] = useState(false);
  const [streamSet, setStreamSet] = useState<PlaybackStreamSet | null>(null);
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [resumeSeconds, setResumeSeconds] = useState(0);
  const [rating, setRating] = useState<"LIKE" | "DISLIKE" | "INDIFFERENT">("INDIFFERENT");
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [recommendations, setRecommendations] = useState<VideoSummary[]>([]);
  const [recsContinuation, setRecsContinuation] = useState<string | null>(null);
  const [recsLoading, setRecsLoading] = useState(false);
  const [activeQueue, setActiveQueue] = useState<ActivePlaylistQueue | null>(null);
  const [backStack, setBackStack] = useState<VideoSummary[]>([]);

  // Modals
  const [menuVideo, setMenuVideo] = useState<VideoSummary | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [localModalOpen, setLocalModalOpen] = useState(false);
  const [localCreating, setLocalCreating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [cookieModalOpen, setCookieModalOpen] = useState(false);
  const [cookieImporting, setCookieImporting] = useState(false);
  const [cookieError, setCookieError] = useState<string | null>(null);
  const [pendingSwitchVideo, setPendingSwitchVideo] = useState<VideoSummary | null>(null);
  const [pendingSwitchOffline, setPendingSwitchOffline] = useState<boolean | undefined>(undefined);

  const handleServerLocked = useCallback(() => {
    setLockStatus((prev) => ({ ...prev, enabled: true, unlocked: false }));
  }, []);

  const client = useMemo(
    () => (serverUrl ? new YtServerClient(serverUrl, handleServerLocked) : null),
    [serverUrl, handleServerLocked],
  );
  const mutedTopicStrings = useMemo(() => mutedTopics.map((t) => t.topic), [mutedTopics]);
  const cacheStatusMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of smartCache?.items ?? []) {
      map.set(item.videoId, item.status);
    }
    return map;
  }, [smartCache?.items]);

  const updatePrefs = useCallback((patch: Partial<MobilePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      void savePrefs(next);
      return next;
    });
  }, []);

  const patchVideoAcrossLists = useCallback(
    (updater: (list: VideoSummary[]) => VideoSummary[]) => {
      setHomeFeed((prev) => (prev ? { ...prev, videos: updater(prev.videos) } : prev));
      setSubsFeed((prev) => (prev ? { ...prev, videos: updater(prev.videos) } : prev));
      setChannelPage((prev) => (prev ? { ...prev, videos: updater(prev.videos) } : prev));
      setLibraryFeed((prev) => (prev ? { ...prev, videos: updater(prev.videos) } : prev));
      setRecommendations((prev) => updater(prev));
    },
    [],
  );

  const scanAiBatch = useCallback(
    (api: YtServerClient, videos: VideoSummary[]) => {
      const unchecked = videos.filter((v) => v.id && !aiCheckedRef.current.has(v.id)).slice(0, 20);
      if (unchecked.length === 0) return;
      for (const v of unchecked) aiCheckedRef.current.add(v.id);

      void api
        .checkAiBatch(
          unchecked.map((v) => ({ videoId: v.id, channelId: v.channelId, title: v.title })),
        )
        .then((results) => {
          if (results.length === 0) return;
          const map = new Map(results.map((r) => [r.videoId, r]));
          patchVideoAcrossLists((list) =>
            list.map((v) => {
              const hit = map.get(v.id);
              return hit
                ? {
                    ...v,
                    isAiGenerated: hit.isAiGenerated,
                    aiScore: hit.aiScore,
                    aiReasons: hit.aiReasons,
                    userAiReport: hit.userAiReport,
                  }
                : v;
            }),
          );
        })
        .catch(() => {});
    },
    [patchVideoAcrossLists],
  );

  const hydrateAccountData = useCallback(
    async (api: YtServerClient, force = false) => {
      setHomeLoading(true);
      setHomeError(null);
      try {
        const [home, channels, wtwIds, wtwList, topics, sc] = await Promise.all([
          api.getHomeFeed(force).catch((e) => {
            setHomeError(e instanceof Error ? e.message : String(e));
            return null;
          }),
          api.getGuideChannels(force).catch(() => [] as Channel[]),
          api.getWantToWatchIds().catch(() => [] as string[]),
          api.getWantToWatch().catch(() => [] as VideoSummary[]),
          api.listMutedTopics().catch(() => [] as MutedTopic[]),
          api.getSmartCacheStatus().catch(() => null),
        ]);
        if (home) {
          setHomeFeed(home);
          scanAiBatch(api, home.videos);
        }
        setGuideChannels(channels);
        setWantToWatchIds(new Set(wtwIds));
        setWantToWatchVideos(wtwList);
        setMutedTopics(topics);
        if (sc) setSmartCache(sc);
      } finally {
        setHomeLoading(false);
      }
    },
    [scanAiBatch],
  );

  const connectToServer = useCallback(
    async (rawUrl: string) => {
      setConnecting(true);
      setConnectError(null);
      try {
        const api = new YtServerClient(rawUrl, handleServerLocked);
        await api.health();
        const lock = await api.getLockStatus().catch(
          (): AccessLockStatus => ({
            enabled: false,
            unlocked: true,
            mode: "pin",
            autoLockMinutes: 0,
            envManaged: false,
          }),
        );
        setServerUrl(api.baseUrl);
        setServerDraft(api.baseUrl);
        await saveServerUrl(api.baseUrl);
        setLockStatus(lock);
        setLockError(null);
        if (lock.enabled && !lock.unlocked) {
          return;
        }
        const auth = await api.getAuth();
        setAuthState(auth);
        if (auth.isAuthenticated) {
          await hydrateAccountData(api, false);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setConnectError(msg);
        throw err;
      } finally {
        setConnecting(false);
      }
    },
    [handleServerLocked, hydrateAccountData],
  );

  // Poll Smart Cache while downloads are active
  useEffect(() => {
    if (!client || !smartCache || smartCache.downloadingCount === 0) return;
    const timer = setInterval(() => {
      void client
        .getSmartCacheStatus()
        .then(setSmartCache)
        .catch(() => {});
    }, 5_000);
    return () => clearInterval(timer);
  }, [client, smartCache?.downloadingCount]);

  // Initial app bootstrap from AsyncStorage
  useEffect(() => {
    void (async () => {
      try {
        const [storedUrl, storedPrefs, storedMode, storedSel] = await Promise.all([
          loadServerUrl(),
          loadPrefs(),
          loadHomeMode(),
          loadSelectedChannelIds(),
        ]);
        setPrefs(storedPrefs);
        setHomeMode(storedMode);
        setSelectedChannelIds(storedSel);
        if (storedUrl) {
          setServerDraft(storedUrl);
          try {
            await connectToServer(storedUrl);
          } catch {
            // Keep stored URL prefilled so user can retry or edit
          }
        }
      } finally {
        setBooting(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchSubs = useCallback(
    async (force = false) => {
      if (!client) return;
      setSubsLoading(true);
      try {
        const [feed, channels] = await Promise.all([
          client.getSubscriptionsFeed(force),
          client.getGuideChannels(force),
        ]);
        setSubsFeed(feed);
        setGuideChannels(channels);
        scanAiBatch(client, feed.videos);
      } finally {
        setSubsLoading(false);
      }
    },
    [client, scanAiBatch],
  );

  const fetchHistory = useCallback(async () => {
    if (!client) return;
    setHistoryLoading(true);
    try {
      const groups = await client.getHistory();
      setHistoryGroups(groups);
    } finally {
      setHistoryLoading(false);
    }
  }, [client]);

  const fetchLibrary = useCallback(
    async (tab: LibraryTab) => {
      if (!client) return;
      setLibraryTab(tab);
      setLibraryLoading(true);
      try {
        if (tab === "WTW") {
          const list = await client.getWantToWatch();
          setWantToWatchVideos(list);
          setWantToWatchIds(new Set(list.map((v) => v.id)));
        } else if (tab === "DOWNLOADS") {
          const sc = await client.getSmartCacheStatus();
          setSmartCache(sc);
        } else {
          const feed = await client.getLibraryPlaylist(tab);
          setLibraryFeed(feed);
        }
      } finally {
        setLibraryLoading(false);
      }
    },
    [client],
  );

  const fetchStats = useCallback(async () => {
    if (!client) return;
    setStatsLoading(true);
    try {
      const [u, b, sc, lock] = await Promise.all([
        client.getUserStats(),
        client.getBandwidthStats(),
        client.getSmartCacheStatus().catch(() => null),
        client.getLockStatus().catch(() => null),
      ]);
      setUserStats(u);
      setBandwidth(b);
      if (sc) setSmartCache(sc);
      if (lock) setLockStatus(lock);
    } finally {
      setStatsLoading(false);
    }
  }, [client]);

  // Hydrate Selected Subscriptions channels lazily
  useEffect(() => {
    if (!client || !authState.isAuthenticated) return;
    if (homeMode === "subscriptions" && !subsFeed) {
      void fetchSubs(false);
    }
    if (homeMode === "selected_channels" && selectedChannelIds.length > 0) {
      const missing = selectedChannelIds.filter((id) => !selectedChannelCache[id]).slice(0, 8);
      if (missing.length === 0) return;
      void Promise.all(
        missing.map(async (id) => {
          try {
            const p = await client.getChannelPage(id, "videos");
            return [id, p.videos] as const;
          } catch {
            return [id, [] as VideoSummary[]] as const;
          }
        }),
      ).then((entries) => {
        setSelectedChannelCache((prev) => {
          const next = { ...prev };
          for (const [id, vids] of entries) next[id] = vids;
          return next;
        });
      });
    }
  }, [client, authState.isAuthenticated, homeMode, subsFeed, selectedChannelIds, selectedChannelCache, fetchSubs]);

  const selectedChannelsVideos = useMemo(() => {
    const lists = selectedChannelIds.map((id) => selectedChannelCache[id] ?? []).filter((a) => a.length > 0);
    const seen = new Set<string>();
    const out: VideoSummary[] = [];
    const maxLen = lists.reduce((m, a) => Math.max(m, a.length), 0);
    for (let i = 0; i < maxLen; i += 1) {
      for (const arr of lists) {
        const v = arr[i];
        if (v && !seen.has(v.id)) {
          seen.add(v.id);
          out.push(v);
        }
      }
    }
    return out;
  }, [selectedChannelIds, selectedChannelCache]);

  const filteredRecommendations = useMemo(() => {
    const base =
      recommendations.length > 0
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
    return filterOutMutedTopics(afterAi, mutedTopicStrings).visible.slice(0, 14);
  }, [recommendations, homeFeed?.videos, subsFeed?.videos, activeVideo?.id, prefs.hideAiVideos, prefs.strictAiKeywords, mutedTopicStrings]);

  const openVideoNow = useCallback(
    async (
      video: VideoSummary,
      opts?: { preferOffline?: boolean; pushHistory?: boolean },
    ) => {
      if (!client) return;
      setPlayerMode("full");
      if (typeof opts?.preferOffline === "boolean") {
        setPreferOffline(opts.preferOffline);
      } else {
        setPreferOffline(cacheStatusMap.get(video.id) === "ready");
      }
      if (activeVideo?.id === video.id && streamSet) return;

      if (opts?.pushHistory !== false && activeVideo && activeVideo.id !== video.id) {
        setBackStack((prev) => [...prev.slice(-19), activeVideo]);
      }

      setActiveVideo(video);
      setStreamSet(null);
      setPlayerError(null);
      setComments([]);
      setCommentsOpen(false);
      setRecommendations([]);
      setRecsContinuation(null);
      setRating("INDIFFERENT");
      setResumeSeconds(0);
      setPlayerLoading(true);
      setRecsLoading(true);
      void client.recordVideoOpen().catch(() => {});

      void client
        .getVideoRating(video.id)
        .then(setRating)
        .catch(() => {});
      void client
        .getRecommendations(video.id)
        .then((feed) => {
          setRecommendations(feed.videos);
          setRecsContinuation(feed.continuation);
          scanAiBatch(client, feed.videos);
        })
        .catch(() => {})
        .finally(() => setRecsLoading(false));

      try {
        const [resolved, progress] = await Promise.all([
          client.resolvePlayer(video.id),
          client.getVideoProgress(video.id).catch(() => null),
        ]);
        setStreamSet(resolved);
        setResumeSeconds(prefs.autoResume ? (progress?.watchedSeconds ?? 0) : 0);
      } catch (err) {
        setPlayerError(err instanceof Error ? err.message : String(err));
      } finally {
        setPlayerLoading(false);
      }
    },
    [client, activeVideo, streamSet, prefs.autoResume, scanAiBatch, cacheStatusMap],
  );

  const handleSelectVideo = useCallback(
    (video: VideoSummary, offline?: boolean) => {
      if (activeVideo && activeVideo.id !== video.id && prefs.confirmBeforeSwitchVideo) {
        setPendingSwitchVideo(video);
        setPendingSwitchOffline(offline);
        return;
      }
      setActiveQueue(null);
      void openVideoNow(video, { preferOffline: offline });
    },
    [activeVideo, prefs.confirmBeforeSwitchVideo, openVideoNow],
  );

  const handlePlayQueue = useCallback(
    (queue: ActivePlaylistQueue, offline?: boolean) => {
      const target = queue.items[queue.index];
      if (!target) return;
      setActiveQueue(queue);
      void openVideoNow(target, { preferOffline: offline });
    },
    [openVideoNow],
  );

  const handlePrevVideo = useCallback(() => {
    if (activeQueue && activeQueue.index > 0) {
      const nextIdx = activeQueue.index - 1;
      const target = activeQueue.items[nextIdx];
      if (target) {
        setActiveQueue({ ...activeQueue, index: nextIdx });
        void openVideoNow(target, { pushHistory: false });
      }
      return;
    }
    if (backStack.length > 0) {
      const prev = backStack[backStack.length - 1];
      setBackStack((s) => s.slice(0, -1));
      if (prev) void openVideoNow(prev, { pushHistory: false });
    }
  }, [activeQueue, backStack, openVideoNow]);

  const handleNextVideo = useCallback(() => {
    if (activeQueue && activeQueue.index + 1 < activeQueue.items.length) {
      const nextIdx = activeQueue.index + 1;
      const target = activeQueue.items[nextIdx];
      if (target) {
        setActiveQueue({ ...activeQueue, index: nextIdx });
        void openVideoNow(target, { pushHistory: false });
      }
      return;
    }
    const nextRec = filteredRecommendations[0];
    if (nextRec) {
      void openVideoNow(nextRec);
    }
  }, [activeQueue, filteredRecommendations, openVideoNow]);

  const handleLoadMoreRecs = useCallback(() => {
    if (!client || !activeVideo || !recsContinuation || recsLoading) return;
    const vid = activeVideo.id;
    setRecsLoading(true);
    void client
      .getRecommendations(vid, recsContinuation)
      .then((feed) => {
        if (activeVideo.id !== vid) return;
        setRecommendations((prev) => {
          const seen = new Set(prev.map((v) => v.id));
          return [...prev, ...feed.videos.filter((v) => !seen.has(v.id))];
        });
        setRecsContinuation(feed.continuation);
        scanAiBatch(client, feed.videos);
      })
      .catch(() => {})
      .finally(() => setRecsLoading(false));
  }, [client, activeVideo, recsContinuation, recsLoading, scanAiBatch]);

  const handleToggleCacheVideo = useCallback(
    (video: VideoSummary, isCached: boolean) => {
      if (!client) return;
      if (isCached) {
        void client
          .deleteCachedVideo(video.id)
          .then(setSmartCache)
          .catch((err) =>
            Alert.alert("Cache Error", err instanceof Error ? err.message : String(err)),
          );
      } else {
        void client
          .cacheVideoNow(video)
          .then(() => client.getSmartCacheStatus().then(setSmartCache))
          .catch((err) =>
            Alert.alert("Download Error", err instanceof Error ? err.message : String(err)),
          );
      }
    },
    [client],
  );

  const handleRunSmartDownload = useCallback(() => {
    if (!client || runningAiDownload) return;
    setRunningAiDownload(true);
    void client
      .runSmartDownload()
      .then(async (res) => {
        const sc = await client.getSmartCacheStatus();
        setSmartCache(sc);
        Alert.alert("AI Smart Downloads", res.message);
      })
      .catch((err) =>
        Alert.alert("Smart Download Error", err instanceof Error ? err.message : String(err)),
      )
      .finally(() => setRunningAiDownload(false));
  }, [client, runningAiDownload]);

  const openChannel = useCallback(
    async (channelId: string, tab = "videos") => {
      if (!client) return;
      if (activeVideo) setPlayerMode("mini");
      setSearchOpen(false);
      setChannelLoading(true);
      try {
        const page = await client.getChannelPage(channelId, tab);
        setChannelPage(page);
        scanAiBatch(client, page.videos);
      } catch (err) {
        Alert.alert("Channel Error", err instanceof Error ? err.message : String(err));
      } finally {
        setChannelLoading(false);
      }
    },
    [client, activeVideo, scanAiBatch],
  );

  const handleReportProgress = useCallback(
    (watchedSeconds: number, durationSeconds: number, isFinal: boolean) => {
      if (!client || !activeVideo) return;
      const pct = durationSeconds > 0 ? Math.min(100, Math.round((watchedSeconds / durationSeconds) * 100)) : 0;
      patchVideoAcrossLists((list) =>
        list.map((v) =>
          v.id === activeVideo.id ? { ...v, percentWatched: Math.max(v.percentWatched, pct) } : v,
        ),
      );
      void client
        .reportWatchProgress({
          videoId: activeVideo.id,
          channelId: streamSet?.details.channelId ?? activeVideo.channelId,
          title: streamSet?.details.title ?? activeVideo.title,
          channelTitle: streamSet?.details.author ?? activeVideo.channelTitle,
          thumbnailUrl: streamSet?.details.thumbnailUrl ?? activeVideo.thumbnailUrl,
          durationText: activeVideo.durationText,
          watchedSeconds,
          durationSeconds,
          watchtimeUrl: streamSet?.tracking.watchtimeUrl ?? null,
          isFinal,
        })
        .catch(() => {});
    },
    [client, activeVideo, streamSet, patchVideoAcrossLists],
  );

  const handleToggleWantToWatch = useCallback(
    async (video: VideoSummary, want: boolean) => {
      if (!client) return;
      setWantToWatchIds((prev) => {
        const next = new Set(prev);
        if (want) next.add(video.id);
        else next.delete(video.id);
        return next;
      });
      setWantToWatchVideos((prev) =>
        want ? [video, ...prev.filter((v) => v.id !== video.id)] : prev.filter((v) => v.id !== video.id),
      );
      const ids = await client.setWantToWatch(video, want).catch(() => null);
      if (ids) setWantToWatchIds(new Set(ids));
    },
    [client],
  );

  const handleToggleWatched = useCallback(
    async (video: VideoSummary, watched: boolean) => {
      if (!client) return;
      const prog = await client.markVideoWatched(
        video.id,
        video.channelId,
        video.durationSeconds ?? 0,
        watched,
      );
      patchVideoAcrossLists((list) =>
        list.map((v) => (v.id === video.id ? { ...v, percentWatched: prog.percent } : v)),
      );
    },
    [client, patchVideoAcrossLists],
  );

  const handleReportAi = useCallback(
    async (video: VideoSummary, report: -1 | 1) => {
      if (!client) return;
      const res = await client.reportVideoAi(video.id, report);
      patchVideoAcrossLists((list) =>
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
        ),
      );
      if (activeVideo?.id === video.id) {
        setActiveVideo((prev) =>
          prev
            ? {
                ...prev,
                isAiGenerated: res.isAiGenerated,
                aiScore: res.aiScore,
                aiReasons: res.aiReasons,
                userAiReport: res.userAiReport,
              }
            : prev,
        );
      }
    },
    [client, activeVideo?.id, patchVideoAcrossLists],
  );

  const handleMuteTopic = useCallback(
    (video: VideoSummary) => {
      if (!client) return;
      const suggested = video.title
        .replace(/[^\w\s]/g, " ")
        .trim()
        .split(/\s+/)
        .slice(0, 3)
        .join(" ");
      Alert.alert(
        "Mute this topic?",
        `Hide videos matching "${suggested}"?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Mute",
            style: "destructive",
            onPress: () => {
              void client.addMutedTopic(suggested, video.id).then(setMutedTopics);
            },
          },
        ],
      );
    },
    [client],
  );

  const resetAccountCaches = useCallback(() => {
    aiCheckedRef.current.clear();
    setHomeFeed(null);
    setSubsFeed(null);
    setGuideChannels([]);
    setHistoryGroups([]);
    setLibraryFeed(null);
    setSelectedChannelCache({});
    setChannelPage(null);
  }, []);

  const handleCreateLocal = useCallback(
    async (params: { displayName: string; handle: string | null; avatarUrl: string | null }) => {
      if (!client) return;
      setLocalCreating(true);
      setLocalError(null);
      try {
        const next = await client.createLocalAccount(params);
        setAuthState(next);
        setLocalModalOpen(false);
        resetAccountCaches();
        await hydrateAccountData(client, true);
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : String(err));
      } finally {
        setLocalCreating(false);
      }
    },
    [client, resetAccountCaches, hydrateAccountData],
  );

  const handleImportCookies = useCallback(
    async (cookieHeader: string) => {
      if (!client) return;
      setCookieImporting(true);
      setCookieError(null);
      try {
        const next = await client.importCookies(cookieHeader);
        setAuthState(next);
        setCookieModalOpen(false);
        resetAccountCaches();
        await hydrateAccountData(client, true);
      } catch (err) {
        setCookieError(err instanceof Error ? err.message : String(err));
      } finally {
        setCookieImporting(false);
      }
    },
    [client, resetAccountCaches, hydrateAccountData],
  );

  const handleSwitchAccount = useCallback(
    async (accountId: string) => {
      if (!client) return;
      const next = await client.switchAccount(accountId);
      setAuthState(next);
      resetAccountCaches();
      await hydrateAccountData(client, true);
    },
    [client, resetAccountCaches, hydrateAccountData],
  );

  const handleRemoveAccount = useCallback(
    async (accountId: string) => {
      if (!client) return;
      const next = await client.removeAccount(accountId);
      setAuthState(next);
      resetAccountCaches();
      if (next.isAuthenticated) {
        await hydrateAccountData(client, true);
      } else {
        setActiveVideo(null);
      }
    },
    [client, resetAccountCaches, hydrateAccountData],
  );

  const handleSignOut = useCallback(async () => {
    if (!client) return;
    const next = await client.signOut();
    setAuthState(next);
    setActiveVideo(null);
    resetAccountCaches();
  }, [client, resetAccountCaches]);

  const handleSelectTab = (tab: TabId) => {
    setSearchOpen(false);
    setChannelPage(null);
    setActiveTab(tab);
    if (activeVideo) setPlayerMode("mini");
    if (tab === "subscriptions" && !subsFeed) void fetchSubs(false);
    if (tab === "history") void fetchHistory();
    if (tab === "library") void fetchLibrary(libraryTab);
    if (tab === "stats") void fetchStats();
  };

  if (booting) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (serverUrl && client && lockStatus.enabled && !lockStatus.unlocked) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <LockScreen
          mode={lockStatus.mode}
          serverUrl={serverUrl}
          unlocking={unlocking}
          error={lockError}
          onUnlock={async (secret) => {
            setUnlocking(true);
            setLockError(null);
            try {
              const st = await client.unlockLock(secret);
              setLockStatus(st);
              const auth = await client.getAuth();
              setAuthState(auth);
              if (auth.isAuthenticated) {
                await hydrateAccountData(client, false);
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : "Unlock failed";
              setLockError(msg);
              throw err;
            } finally {
              setUnlocking(false);
            }
          }}
          onChangeServer={() => {
            setServerUrl(null);
            setLockStatus({
              enabled: false,
              unlocked: true,
              mode: "pin",
              autoLockMinutes: 0,
              envManaged: false,
            });
            setLockError(null);
            setConnectError(null);
          }}
        />
      </SafeAreaView>
    );
  }

  if (!serverUrl || !client || !authState.isAuthenticated) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <ConnectServerScreen
          mode={!serverUrl ? "server" : "account"}
          initialUrl={serverDraft}
          serverUrl={serverUrl}
          connecting={connecting}
          error={connectError}
          onConnectServer={(url) => void connectToServer(url).catch(() => {})}
          onCreateLocalAccount={() => {
            setLocalError(null);
            setLocalModalOpen(true);
          }}
          onImportCookies={() => {
            setCookieError(null);
            setCookieModalOpen(true);
          }}
          onChangeServer={() => {
            setServerUrl(null);
            setConnectError(null);
          }}
        />
        <CreateLocalAccountModal
          open={localModalOpen}
          loading={localCreating}
          error={localError}
          onClose={() => setLocalModalOpen(false)}
          onSubmit={(p) => void handleCreateLocal(p)}
        />
        <ImportCookiesModal
          open={cookieModalOpen}
          loading={cookieImporting}
          error={cookieError}
          onClose={() => setCookieModalOpen(false)}
          onSubmit={(c) => void handleImportCookies(c)}
        />
      </SafeAreaView>
    );
  }

  const hasMini = Boolean(activeVideo) && playerMode === "mini";
  const extraBottomPadding = hasMini ? 92 : 24;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.main}>
        {!searchOpen && !channelPage && (
          <TopBar
            account={authState.account}
            lockEnabled={lockStatus.enabled}
            onPressBrand={() => handleSelectTab("home")}
            onOpenSearch={() => setSearchOpen(true)}
            onLockNow={() => {
              void client.lockNow().then(setLockStatus).catch(() => {});
            }}
            onOpenAccountSwitcher={() => setSwitcherOpen(true)}
          />
        )}

        <View style={styles.body}>
          {searchOpen ? (
            <SearchScreen
              client={client}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              mutedTopics={mutedTopicStrings}
              wantToWatchIds={wantToWatchIds}
              cacheStatusMap={cacheStatusMap}
              extraBottomPadding={extraBottomPadding}
              onToggleHideAi={() => updatePrefs({ hideAiVideos: !prefs.hideAiVideos })}
              onBack={() => setSearchOpen(false)}
              onSelectVideo={handleSelectVideo}
              onOpenChannel={(id) => void openChannel(id)}
              onOpenVideoMenu={setMenuVideo}
            />
          ) : channelPage ? (
            <ChannelScreen
              client={client}
              page={channelPage}
              loading={channelLoading}
              loadingMore={loadingMoreChannel}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              mutedTopics={mutedTopicStrings}
              wantToWatchIds={wantToWatchIds}
              cacheStatusMap={cacheStatusMap}
              extraBottomPadding={extraBottomPadding}
              onToggleHideAi={() => updatePrefs({ hideAiVideos: !prefs.hideAiVideos })}
              onBack={() => setChannelPage(null)}
              onChangeTab={(tab) => void openChannel(channelPage.channel.id, tab)}
              onToggleSubscribe={(id, sub) => {
                void client.setChannelSubscription(id, sub).then(() => {
                  setChannelPage((prev) =>
                    prev ? { ...prev, channel: { ...prev.channel, isSubscribed: sub } } : prev,
                  );
                  setSubsFeed(null);
                  void client.getGuideChannels(true).then(setGuideChannels).catch(() => {});
                });
              }}
              onLoadMore={() => {
                if (!channelPage.continuation || loadingMoreChannel) return;
                setLoadingMoreChannel(true);
                void client
                  .getChannelPage(channelPage.channel.id, channelPage.tab, channelPage.continuation)
                  .then((next) => {
                    setChannelPage((prev) => {
                      if (!prev) return next;
                      const seen = new Set(prev.videos.map((v) => v.id));
                      return {
                        ...next,
                        channel: prev.channel,
                        videos: [...prev.videos, ...next.videos.filter((v) => !seen.has(v.id))],
                      };
                    });
                  })
                  .finally(() => setLoadingMoreChannel(false));
              }}
              onSelectVideo={handleSelectVideo}
              onPlayQueue={(q) => handlePlayQueue(q)}
              onOpenVideoMenu={setMenuVideo}
              onUpdateAiPlaylists={(list) =>
                setChannelPage((prev) => (prev ? { ...prev, aiPlaylists: list } : prev))
              }
            />
          ) : activeTab === "home" ? (
            <HomeScreen
              mode={homeMode}
              onChangeMode={(m) => {
                setHomeMode(m);
                void saveHomeMode(m);
              }}
              homeFeed={homeFeed}
              subsFeed={subsFeed}
              selectedChannelsVideos={selectedChannelsVideos}
              channels={guideChannels}
              selectedChannelIds={selectedChannelIds}
              onToggleChannelSelect={(id) => {
                setSelectedChannelIds((prev) => {
                  const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
                  void saveSelectedChannelIds(next);
                  return next;
                });
              }}
              loading={homeMode === "subscriptions" ? subsLoading : homeLoading}
              loadingMore={homeMode === "subscriptions" ? loadingMoreSubs : loadingMoreHome}
              error={homeError}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              hideShortsDefault={prefs.hideShortsDefault}
              mutedTopics={mutedTopicStrings}
              wantToWatchIds={wantToWatchIds}
              cacheStatusMap={cacheStatusMap}
              extraBottomPadding={extraBottomPadding}
              onToggleHideAi={() => updatePrefs({ hideAiVideos: !prefs.hideAiVideos })}
              onRefresh={() => {
                if (homeMode === "subscriptions") void fetchSubs(true);
                else void hydrateAccountData(client, true);
              }}
              onLoadMore={() => {
                if (homeMode === "for_you" && homeFeed?.continuation && !loadingMoreHome) {
                  setLoadingMoreHome(true);
                  void client
                    .loadMoreHomeFeed(homeFeed.continuation)
                    .then((next) => {
                      scanAiBatch(client, next.videos);
                      setHomeFeed((prev) => {
                        if (!prev) return next;
                        const seen = new Set(prev.videos.map((v) => v.id));
                        return {
                          ...next,
                          videos: [...prev.videos, ...next.videos.filter((v) => !seen.has(v.id))],
                        };
                      });
                    })
                    .finally(() => setLoadingMoreHome(false));
                } else if (
                  homeMode === "subscriptions" &&
                  subsFeed?.continuation &&
                  !loadingMoreSubs
                ) {
                  setLoadingMoreSubs(true);
                  void client
                    .loadMoreSubscriptionsFeed(subsFeed.continuation)
                    .then((next) => {
                      setSubsFeed((prev) => {
                        if (!prev) return next;
                        const seen = new Set(prev.videos.map((v) => v.id));
                        return {
                          ...next,
                          videos: [...prev.videos, ...next.videos.filter((v) => !seen.has(v.id))],
                        };
                      });
                    })
                    .finally(() => setLoadingMoreSubs(false));
                }
              }}
              onSelectVideo={handleSelectVideo}
              onOpenChannel={(id) => void openChannel(id)}
              onOpenVideoMenu={setMenuVideo}
            />
          ) : activeTab === "subscriptions" ? (
            <SubscriptionsScreen
              feed={subsFeed}
              channels={guideChannels}
              loading={subsLoading}
              loadingMore={loadingMoreSubs}
              hideAiVideos={prefs.hideAiVideos}
              strictAiKeywords={prefs.strictAiKeywords}
              mutedTopics={mutedTopicStrings}
              wantToWatchIds={wantToWatchIds}
              cacheStatusMap={cacheStatusMap}
              extraBottomPadding={extraBottomPadding}
              onToggleHideAi={() => updatePrefs({ hideAiVideos: !prefs.hideAiVideos })}
              onRefresh={() => void fetchSubs(true)}
              onLoadMore={() => {
                if (!subsFeed?.continuation || loadingMoreSubs) return;
                setLoadingMoreSubs(true);
                void client
                  .loadMoreSubscriptionsFeed(subsFeed.continuation)
                  .then((next) => {
                    setSubsFeed((prev) => {
                      if (!prev) return next;
                      const seen = new Set(prev.videos.map((v) => v.id));
                      return {
                        ...next,
                        videos: [...prev.videos, ...next.videos.filter((v) => !seen.has(v.id))],
                      };
                    });
                  })
                  .finally(() => setLoadingMoreSubs(false));
              }}
              onSelectVideo={handleSelectVideo}
              onOpenChannel={(id) => void openChannel(id)}
              onOpenVideoMenu={setMenuVideo}
            />
          ) : activeTab === "history" ? (
            <HistoryScreen
              groups={historyGroups}
              loading={historyLoading}
              wantToWatchIds={wantToWatchIds}
              cacheStatusMap={cacheStatusMap}
              extraBottomPadding={extraBottomPadding}
              onRefresh={() => void fetchHistory()}
              onSelectVideo={handleSelectVideo}
              onOpenChannel={(id) => void openChannel(id)}
              onOpenVideoMenu={setMenuVideo}
            />
          ) : activeTab === "library" ? (
            <LibraryScreen
              activeTab={libraryTab}
              wantToWatchVideos={wantToWatchVideos}
              wantToWatchIds={wantToWatchIds}
              playlistFeed={libraryFeed}
              smartCache={smartCache}
              cacheStatusMap={cacheStatusMap}
              loading={libraryLoading}
              runningAiDownload={runningAiDownload}
              extraBottomPadding={extraBottomPadding}
              onChangeTab={(t) => void fetchLibrary(t)}
              onRefresh={() => void fetchLibrary(libraryTab)}
              onSelectVideo={handleSelectVideo}
              onPlayQueue={handlePlayQueue}
              onOpenChannel={(id) => void openChannel(id)}
              onOpenVideoMenu={setMenuVideo}
              onRunSmartDownload={handleRunSmartDownload}
              onRetryDownload={(v) => handleToggleCacheVideo(v, false)}
              onDeleteDownload={(id) => {
                void client.deleteCachedVideo(id).then(setSmartCache);
              }}
              onClearDownloads={() => {
                void client.clearSmartCache().then(setSmartCache);
              }}
              onOpenSettings={() => {
                setSettingsSubTab("settings");
                setActiveTab("stats");
                void fetchStats();
              }}
            />
          ) : (
            <StatsAndSettingsScreen
              client={client}
              serverUrl={serverUrl}
              stats={userStats}
              bandwidth={bandwidth}
              lockStatus={lockStatus}
              smartCache={smartCache}
              loading={statsLoading}
              prefs={prefs}
              mutedTopics={mutedTopics}
              extraBottomPadding={extraBottomPadding}
              initialSubTab={settingsSubTab}
              onRefresh={() => void fetchStats()}
              onResetBandwidth={() => {
                void client.resetBandwidthStats().then(setBandwidth);
              }}
              onUpdatePrefs={updatePrefs}
              onSaveServerUrl={async (url) => {
                await connectToServer(url);
              }}
              onAddMutedTopic={(topic) => {
                void client.addMutedTopic(topic).then(setMutedTopics);
              }}
              onRemoveMutedTopic={(topic) => {
                void client.removeMutedTopic(topic).then(setMutedTopics);
              }}
              onClearServerCache={async () => {
                await client.clearCache();
                await hydrateAccountData(client, true);
              }}
              onLockStatusChange={setLockStatus}
              onSmartCacheUpdated={setSmartCache}
              onDataChanged={async () => {
                resetAccountCaches();
                await hydrateAccountData(client, true);
              }}
              onOpenChannel={(id) => void openChannel(id)}
            />
          )}
        </View>

        {/* Bottom Tab Bar */}
        <View style={styles.tabBar}>
          {(
            [
              ["home", "Home", Home],
              ["subscriptions", "Subs", TvMinimalPlay],
              ["history", "History", History],
              ["library", "Library", Library],
              ["stats", "Stats", BarChart3],
            ] as Array<[TabId, string, typeof Home]>
          ).map(([id, label, Icon]) => {
            const active = activeTab === id && !searchOpen && !channelPage;
            return (
              <Pressable key={id} style={styles.tabBtn} onPress={() => handleSelectTab(id)}>
                <Icon
                  size={20}
                  color={active ? colors.text : colors.textMuted}
                  strokeWidth={active ? 2.4 : 1.8}
                />
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Persistent Full ↔ Mini Player Host */}
        {activeVideo && (
          <PlayerHost
            mode={playerMode}
            video={activeVideo}
            embedUrl={client.embedUrl(activeVideo.id, resumeSeconds)}
            cachedStreamUrl={
              cacheStatusMap.get(activeVideo.id) === "ready"
                ? client.cachedVideoUrl(activeVideo.id)
                : null
            }
            cacheStatus={cacheStatusMap.get(activeVideo.id) ?? null}
            preferOffline={preferOffline}
            streamSet={streamSet}
            loading={playerLoading}
            error={playerError}
            rating={rating}
            isWantToWatch={wantToWatchIds.has(activeVideo.id)}
            comments={comments}
            commentsOpen={commentsOpen}
            recommendations={filteredRecommendations}
            recsLoading={recsLoading}
            recsHasMore={Boolean(recsContinuation)}
            queue={activeQueue}
            canPrev={
              Boolean(activeQueue && activeQueue.index > 0) || backStack.length > 0
            }
            canNext={
              Boolean(activeQueue && activeQueue.index + 1 < activeQueue.items.length) ||
              filteredRecommendations.length > 0
            }
            bottomInsetOffset={TAB_BAR_HEIGHT + Math.max(insets.bottom, 6) - insets.bottom}
            wantToWatchIds={wantToWatchIds}
            cacheStatusMap={cacheStatusMap}
            onMinimize={() => setPlayerMode("mini")}
            onExpand={() => setPlayerMode("full")}
            onClose={() => {
              setActiveVideo(null);
              setStreamSet(null);
              setActiveQueue(null);
            }}
            onPrev={handlePrevVideo}
            onNext={handleNextVideo}
            onEnded={() => {
              if (activeQueue && activeQueue.index + 1 < activeQueue.items.length) {
                handleNextVideo();
              }
            }}
            onJumpQueue={(idx) => {
              if (!activeQueue) return;
              const target = activeQueue.items[idx];
              if (!target) return;
              setActiveQueue({ ...activeQueue, index: idx });
              void openVideoNow(target, { pushHistory: false });
            }}
            onShuffleQueue={() => {
              if (!activeQueue || activeQueue.items.length < 2) return;
              const current = activeQueue.items[activeQueue.index];
              const rest = activeQueue.items.filter((_, i) => i !== activeQueue.index);
              for (let i = rest.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = rest[i];
                rest[i] = rest[j];
                rest[j] = tmp;
              }
              setActiveQueue({
                ...activeQueue,
                items: current ? [current, ...rest] : rest,
                index: 0,
              });
            }}
            onClearQueue={() => setActiveQueue(null)}
            onToggleOffline={setPreferOffline}
            onOpenChannel={(id) => void openChannel(id)}
            onRate={(r) => {
              setRating(r);
              void client.rateVideo(activeVideo.id, r).catch(() => {});
            }}
            onToggleComments={() => {
              const next = !commentsOpen;
              setCommentsOpen(next);
              if (next && comments.length === 0) {
                void client.getComments(activeVideo.id).then(setComments).catch(() => {});
              }
            }}
            onToggleWantToWatch={(v, want) => void handleToggleWantToWatch(v, want)}
            onToggleCacheVideo={handleToggleCacheVideo}
            onReportAi={(v, report) => void handleReportAi(v, report)}
            onMuteTopic={handleMuteTopic}
            onFlagChannelAi={(chId, chTitle) => {
              Alert.alert("Flag channel as AI?", `Hide all videos from "${chTitle}"?`, [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Flag AI",
                  style: "destructive",
                  onPress: () => {
                    void client.flagChannelAi(chId, chTitle, true).then(() => {
                      patchVideoAcrossLists((list) =>
                        list.map((v) =>
                          v.channelId === chId ? { ...v, isAiGenerated: true } : v,
                        ),
                      );
                    });
                  },
                },
              ]);
            }}
            onSelectVideo={handleSelectVideo}
            onOpenVideoMenu={setMenuVideo}
            onLoadMoreRecs={handleLoadMoreRecs}
            onReportProgress={handleReportProgress}
          />
        )}
      </View>

      {/* Modals */}
      <VideoActionSheet
        video={menuVideo}
        isWantToWatch={menuVideo ? wantToWatchIds.has(menuVideo.id) : false}
        cacheStatus={menuVideo ? (cacheStatusMap.get(menuVideo.id) ?? null) : null}
        canRemoveFromHistory={activeTab === "history"}
        onClose={() => setMenuVideo(null)}
        onToggleWantToWatch={(v, w) => void handleToggleWantToWatch(v, w)}
        onToggleWatched={(v, w) => void handleToggleWatched(v, w)}
        onToggleCacheVideo={handleToggleCacheVideo}
        onOpenChannel={(id) => void openChannel(id)}
        onMuteTopic={handleMuteTopic}
        onReportAi={(v, r) => void handleReportAi(v, r)}
        onRemoveHistory={(v) => {
          void client.removeHistoryItem(v.id).then(() => {
            setHistoryGroups((prev) =>
              prev
                .map((g) => ({ ...g, videos: g.videos.filter((item) => item.id !== v.id) }))
                .filter((g) => g.videos.length > 0),
            );
          });
        }}
      />

      <AccountSwitcherModal
        open={switcherOpen}
        serverUrl={serverUrl}
        account={authState.account}
        accounts={authState.accounts ?? []}
        onClose={() => setSwitcherOpen(false)}
        onSwitchAccount={(id) => void handleSwitchAccount(id)}
        onRemoveAccount={(id) => void handleRemoveAccount(id)}
        onCreateLocal={() => {
          setLocalError(null);
          setLocalModalOpen(true);
        }}
        onImportCookies={() => {
          setCookieError(null);
          setCookieModalOpen(true);
        }}
        onChangeServer={() => {
          setServerUrl(null);
          setConnectError(null);
        }}
        onSignOut={() => void handleSignOut()}
      />

      <CreateLocalAccountModal
        open={localModalOpen}
        loading={localCreating}
        error={localError}
        onClose={() => setLocalModalOpen(false)}
        onSubmit={(p) => void handleCreateLocal(p)}
      />

      <ImportCookiesModal
        open={cookieModalOpen}
        loading={cookieImporting}
        error={cookieError}
        onClose={() => setCookieModalOpen(false)}
        onSubmit={(c) => void handleImportCookies(c)}
      />

      <SwitchVideoModal
        currentVideo={pendingSwitchVideo ? activeVideo : null}
        nextVideo={pendingSwitchVideo}
        onCancel={() => {
          setPendingSwitchVideo(null);
          setPendingSwitchOffline(undefined);
        }}
        onConfirm={(dontAsk) => {
          const next = pendingSwitchVideo;
          const offline = pendingSwitchOffline;
          setPendingSwitchVideo(null);
          setPendingSwitchOffline(undefined);
          if (dontAsk) updatePrefs({ confirmBeforeSwitchVideo: false });
          if (next) {
            setActiveQueue(null);
            void openVideoNow(next, { preferOffline: offline });
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bgElevated,
  },
  boot: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  main: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  body: {
    flex: 1,
  },
  tabBar: {
    height: TAB_BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  tabBtn: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  tabLabel: {
    color: colors.textMuted,
    fontSize: 10.5,
    fontWeight: "500",
  },
  tabLabelActive: {
    color: colors.text,
    fontWeight: "700",
  },
});
