import { useCallback, useEffect, useState } from "react";
import { HomeFeedView } from "./components/feed/HomeFeedView";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { AboutModal } from "./components/modals/AboutModal";
import { OnboardingView } from "./components/onboarding/OnboardingView";
import { FoundationHome } from "./components/views/FoundationHome";
import {
  getAppInfo,
  getAuthState,
  getCacheStats,
  getDbHealth,
  getHomeFeed,
  loadMoreHomeFeed,
  onAuthStateChanged,
  onHomeFeedUpdated,
  refreshAccount,
  signOut,
  startGoogleSignIn,
} from "./lib/ipc";
import type {
  AppInfo,
  AuthState,
  CacheStats,
  DbHealth,
  FeedResponse,
  NavSection,
  VideoSummary,
} from "./types/app";

export function App() {
  const [activeSection, setActiveSection] = useState<NavSection>("home");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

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

  const [homeFeed, setHomeFeed] = useState<FeedResponse | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [playerNotice, setPlayerNotice] = useState<VideoSummary | null>(null);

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

  const handleLoadMore = useCallback(async () => {
    if (!homeFeed?.continuation || loadingMore) return;
    setLoadingMore(true);
    setFeedError(null);
    try {
      const next = await loadMoreHomeFeed(homeFeed.continuation);
      setHomeFeed((prev) => {
        if (!prev) return next;
        const existing = new Set(prev.videos.map((v) => v.id));
        const merged = [...prev.videos, ...next.videos.filter((v) => !existing.has(v.id))];
        return {
          ...next,
          videos: merged,
        };
      });
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMore(false);
    }
  }, [homeFeed?.continuation, loadingMore]);

  useEffect(() => {
    void refreshDiagnostics();
    void fetchHome(false);

    let unlistenAuth: (() => void) | undefined;
    let unlistenFeed: (() => void) | undefined;

    void onAuthStateChanged((next) => {
      setAuthState(next);
      setSigningIn(false);
      setAuthError(next.error ?? null);
      if (next.isAuthenticated) {
        setSkipOnboarding(false);
        void fetchHome(true);
      } else {
        setHomeFeed(null);
      }
      void refreshDiagnostics();
    }).then((fn) => {
      unlistenAuth = fn;
    });

    void onHomeFeedUpdated((updated) => {
      setHomeFeed(updated);
    }).then((fn) => {
      unlistenFeed = fn;
    });

    return () => {
      unlistenAuth?.();
      unlistenFeed?.();
    };
  }, [refreshDiagnostics, fetchHome]);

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
        onSelectSection={setActiveSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        appInfo={appInfo}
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
        />

        <main className="main-scroll">
          {playerNotice && (
            <div className="player-toast">
              <span>
                <strong>{playerNotice.title}</strong> — Fast Rust Premium MSE player ships in{" "}
                <code>v0.4.0</code>.
              </span>
              <button className="ghost-toolbar-btn" onClick={() => setPlayerNotice(null)}>
                Dismiss
              </button>
            </div>
          )}

          {activeSection === "home" ? (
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
              onOpenSystem={() => setActiveSection("system")}
              onSelectVideo={(video) => setPlayerNotice(video)}
            />
          ) : (
            <FoundationHome
              activeSection={activeSection}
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
      />
    </div>
  );
}

export default App;
