import { useCallback, useEffect, useState } from "react";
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
  onAuthStateChanged,
  refreshAccount,
  signOut,
  startGoogleSignIn,
} from "./lib/ipc";
import type { AppInfo, AuthState, CacheStats, DbHealth, NavSection } from "./types/app";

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

  useEffect(() => {
    void refreshDiagnostics();

    let unlisten: (() => void) | undefined;
    void onAuthStateChanged((next) => {
      setAuthState(next);
      setSigningIn(false);
      setAuthError(null);
      if (next.isAuthenticated) {
        setSkipOnboarding(false);
      }
      void refreshDiagnostics();
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [refreshDiagnostics]);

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

  // Show minimal 1-click onboarding screen on first run until authenticated (or user clicks preview).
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
          <FoundationHome
            activeSection={activeSection}
            appInfo={appInfo}
            dbHealth={dbHealth}
            cacheStats={cacheStats}
            ipcLatencyMs={ipcLatencyMs}
            refreshing={refreshing}
            onRefresh={() => void refreshDiagnostics()}
          />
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
