import { useCallback, useEffect, useState } from "react";
import { HomeFeedView } from "./components/feed/HomeFeedView";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { AboutModal } from "./components/modals/AboutModal";
import { CommandPalette } from "./components/modals/CommandPalette";
import { OnboardingView } from "./components/onboarding/OnboardingView";
import { VideoPlayerView } from "./components/player/VideoPlayerView";
import { ChannelView } from "./components/views/ChannelView";
import { ChangelogView } from "./components/views/ChangelogView";
import { FoundationHome } from "./components/views/FoundationHome";
import { HistoryView } from "./components/views/HistoryView";
import { LibraryView } from "./components/views/LibraryView";
import { SearchView } from "./components/views/SearchView";
import { SubscriptionsView } from "./components/views/SubscriptionsView";
import {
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
  getWatchHistory,
  loadMoreHomeFeed,
  markVideoWatched,
  onAuthStateChanged,
  onHomeFeedUpdated,
  rateVideo,
  refreshAccount,
  removeHistoryItem,
  reportWatchProgress,
  resolveVideoPlayer,
  searchYouTube,
  setChannelSubscription,
  signOut,
  startGoogleSignIn,
} from "./lib/ipc";
import type {
  AppInfo,
  AuthState,
  CacheStats,
  Channel,
  ChannelPageResponse,
  CommentItem,
  DbHealth,
  FeedResponse,
  HistoryGroup,
  NavSection,
  PlaybackStreamSet,
  VideoSummary,
} from "./types/app";

export function App() {
  const [activeSection, setActiveSection] = useState<NavSection>("home");
  const [prevSection, setPrevSection] = useState<NavSection>("home");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [dbHealth, setDbHealth] = useState<DbHealth | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [ipcLatencyMs, setIpcLatencyMs] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [authState, setAuthState] = useState<AuthState>({
    isAuthenticated: false,
    account: null,
    hasKeychainSession: false,
  });
  const [authReady, setAuthReady] = useState(false);
  const [skipOnboarding, setSkipOnboarding] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Home feed
  const [homeFeed, setHomeFeed] = useState<FeedResponse | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Player (v0.4.0)
  const [activeVideo, setActiveVideo] = useState<VideoSummary | null>(null);
  const [streamSet, setStreamSet] = useState<PlaybackStreamSet | null>(null);
  const [playerLoading, setPlayerLoading] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [resumeSeconds, setResumeSeconds] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);

  // Subscriptions & Channels (v0.5.0)
  const [subsFeed, setSubsFeed] = useState<FeedResponse | null>(null);
  const [subsLoading, setSubsLoading] = useState(false);
  const [guideChannels, setGuideChannels] = useState<Channel[]>([]);
  const [channelPage, setChannelPage] = useState<ChannelPageResponse | null>(null);
  const [channelLoading, setChannelLoading] = useState(false);

  // History (v0.6.0)
  const [historyGroups, setHistoryGroups] = useState<HistoryGroup[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Library & Search (v0.7.0)
  const [activePlaylist, setActivePlaylist] = useState<"WL" | "LL">("WL");
  const [libraryFeed, setLibraryFeed] = useState<FeedResponse | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFeed, setSearchFeed] = useState<FeedResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);

  const navigate = useCallback(
    (next: NavSection) => {
      if (next !== "player" && activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setActiveSection(next);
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

  const fetchHome = useCallback(async (forceRefresh = false) => {
    setFeedLoading(true);
    setFeedError(null);
    try {
      const resp = await getHomeFeed(forceRefresh);
      setHomeFeed(resp);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : String(err));
    } finally {
      setFeedLoading(false);
    }
  }, []);

  const fetchSubscriptions = useCallback(async (forceRefresh = false) => {
    setSubsLoading(true);
    try {
      const [feed, channels] = await Promise.all([
        getSubscriptionsFeed(forceRefresh),
        getGuideChannels(forceRefresh),
      ]);
      setSubsFeed(feed);
      setGuideChannels(channels);
    } finally {
      setSubsLoading(false);
    }
  }, []);

  const fetchHistory = useCallback(async (forceRefresh = false) => {
    setHistoryLoading(true);
    try {
      const groups = await getWatchHistory(forceRefresh);
      setHistoryGroups(groups);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const fetchLibrary = useCallback(async (playlistId: "WL" | "LL") => {
    setActivePlaylist(playlistId);
    setLibraryLoading(true);
    try {
      const feed = await getLibraryPlaylist(playlistId);
      setLibraryFeed(feed);
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  const openChannel = useCallback(
    async (channelId: string, tab = "videos") => {
      if (activeSection !== "channel" && activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setActiveSection("channel");
      setChannelLoading(true);
      try {
        const page = await getChannelPage(channelId, tab);
        setChannelPage(page);
      } finally {
        setChannelLoading(false);
      }
    },
    [activeSection],
  );

  const openVideo = useCallback(
    async (video: VideoSummary) => {
      if (activeSection !== "player") {
        setPrevSection(activeSection);
      }
      setActiveVideo(video);
      setStreamSet(null);
      setPlayerError(null);
      setCommentsOpen(false);
      setComments([]);
      setPlayerLoading(true);
      setActiveSection("player");

      try {
        const [resolved, progress] = await Promise.all([
          resolveVideoPlayer(video.id, false),
          getVideoProgress(video.id),
        ]);
        setStreamSet(resolved);
        setResumeSeconds(progress?.watchedSeconds ?? 0);
      } catch (err) {
        setPlayerError(err instanceof Error ? err.message : String(err));
      } finally {
        setPlayerLoading(false);
      }
    },
    [activeSection],
  );

  const runSearch = useCallback(
    async (query: string, filterParams: string | null = null) => {
      setSearchQuery(query);
      setSearchLoading(true);
      setActiveSection("search");
      try {
        const res = await searchYouTube(query, filterParams);
        setSearchFeed(res);
      } finally {
        setSearchLoading(false);
      }
    },
    [],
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
  }, []);

  const handleLoadMore = useCallback(async () => {
    if (!homeFeed?.continuation || loadingMore) return;
    setLoadingMore(true);
    setFeedError(null);
    try {
      const next = await loadMoreHomeFeed(homeFeed.continuation);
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
      setLoadingMore(false);
    }
  }, [homeFeed?.continuation, loadingMore]);

  // Global Cmd+K / Ctrl+K shortcut & online/offline listeners.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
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
      if (section === "history" && historyGroups.length === 0) void fetchHistory(false);
      if (section === "library" && !libraryFeed) void fetchLibrary(activePlaylist);
    },
    [navigate, subsFeed, fetchSubscriptions, historyGroups.length, fetchHistory, libraryFeed, fetchLibrary, activePlaylist],
  );

  const handleSignIn = useCallback(async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await startGoogleSignIn();
    } catch (err) {
      setSigningIn(false);
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    const next = await signOut();
    setAuthState(next);
    setHomeFeed(null);
    setSubsFeed(null);
    setGuideChannels([]);
    setHistoryGroups([]);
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

  if (authReady && !authState.isAuthenticated && !skipOnboarding) {
    return (
      <>
        <OnboardingView
          appInfo={appInfo}
          signingIn={signingIn}
          error={authError}
          onSignIn={() => void handleSignIn()}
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
      </>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        appInfo={appInfo}
        channels={guideChannels}
        onOpenChannel={(id) => void openChannel(id)}
        onOpenAbout={() => setAboutOpen(true)}
      />

      <div className="main-column">
        <TopBar
          appInfo={appInfo}
          account={authState.account}
          onOpenAbout={() => setAboutOpen(true)}
          onOpenSignIn={() => {
            setSkipOnboarding(false);
            void handleSignIn();
          }}
          onSignOut={() => void handleSignOut()}
          onRefreshAccount={() => void handleRefreshAccount()}
          onSearch={(q) => void runSearch(q)}
          onOpenPalette={() => setPaletteOpen(true)}
        />

        {!isOnline && (
          <div className="offline-banner">
            Offline mode — browsing cached Home, Subscriptions &amp; Watch History from SQLite WAL.
          </div>
        )}

        <main className="main-scroll">
          {activeSection === "home" && (
            <HomeFeedView
              feed={homeFeed}
              loading={feedLoading}
              loadingMore={loadingMore}
              error={feedError}
              isAuthenticated={authState.isAuthenticated}
              onRefresh={() => void fetchHome(true)}
              onLoadMore={() => void handleLoadMore()}
              onSignIn={() => {
                setSkipOnboarding(false);
                void handleSignIn();
              }}
              onOpenSystem={() => navigate("system")}
              onSelectVideo={(v) => void openVideo(v)}
            />
          )}

          {activeSection === "player" && activeVideo && (
            <VideoPlayerView
              video={activeVideo}
              streamSet={streamSet}
              loading={playerLoading}
              error={playerError}
              resumeSeconds={resumeSeconds}
              onBack={() => navigate(prevSection)}
              onOpenChannel={(id) => void openChannel(id)}
              onReportProgress={(watched, duration, isFinal) => {
                void reportWatchProgress({
                  videoId: activeVideo.id,
                  channelId: activeVideo.channelId,
                  watchedSeconds: watched,
                  durationSeconds: duration,
                  watchtimeUrl: streamSet?.tracking.watchtimeUrl ?? null,
                  isFinal,
                });
              }}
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
            />
          )}

          {activeSection === "subscriptions" && (
            <SubscriptionsView
              feed={subsFeed}
              loading={subsLoading}
              onRefresh={() => void fetchSubscriptions(true)}
              onSelectVideo={(v) => void openVideo(v)}
              onOpenChannel={(id) => void openChannel(id)}
              onToggleWatched={(v, w) => void handleToggleWatched(v, w)}
            />
          )}

          {activeSection === "channel" && (
            <ChannelView
              page={channelPage}
              loading={channelLoading}
              onBack={() => navigate(prevSection)}
              onChangeTab={(tab) => {
                if (channelPage) void openChannel(channelPage.channel.id, tab);
              }}
              onToggleSubscribe={(id, subscribe) => {
                void setChannelSubscription(id, subscribe).then(() => {
                  setChannelPage((prev) =>
                    prev ? { ...prev, channel: { ...prev.channel, isSubscribed: subscribe } } : prev,
                  );
                });
              }}
              onSelectVideo={(v) => void openVideo(v)}
              onToggleWatched={(v, w) => void handleToggleWatched(v, w)}
            />
          )}

          {activeSection === "history" && (
            <HistoryView
              groups={historyGroups}
              loading={historyLoading}
              onRefresh={() => void fetchHistory(true)}
              onSelectVideo={(v) => void openVideo(v)}
              onOpenChannel={(id) => void openChannel(id)}
              onRemoveItem={(v) => {
                void removeHistoryItem(v.id).then(() => {
                  setHistoryGroups((prev) =>
                    prev
                      .map((g) => ({ ...g, videos: g.videos.filter((item) => item.id !== v.id) }))
                      .filter((g) => g.videos.length > 0),
                  );
                });
              }}
            />
          )}

          {activeSection === "library" && (
            <LibraryView
              activePlaylist={activePlaylist}
              onChangePlaylist={(id) => void fetchLibrary(id)}
              feed={libraryFeed}
              loading={libraryLoading}
              onRefresh={() => void fetchLibrary(activePlaylist)}
              onSelectVideo={(v) => void openVideo(v)}
              onOpenChannel={(id) => void openChannel(id)}
            />
          )}

          {activeSection === "search" && (
            <SearchView
              query={searchQuery}
              feed={searchFeed}
              loading={searchLoading}
              onFilter={(p) => void runSearch(searchQuery, p)}
              onSelectVideo={(v) => void openVideo(v)}
              onOpenChannel={(id) => void openChannel(id)}
            />
          )}

          {activeSection === "changelog" && <ChangelogView appInfo={appInfo} />}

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
        onNavigate={handleSelectSection}
        onSearch={(q) => void runSearch(q)}
        onOpenChannel={(id) => void openChannel(id)}
      />
    </div>
  );
}

export default App;
