import { useCallback, useEffect, useState } from "react";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { AboutModal } from "./components/modals/AboutModal";
import { FoundationHome } from "./components/views/FoundationHome";
import { getAppInfo, getCacheStats, getDbHealth } from "./lib/ipc";
import type { AppInfo, CacheStats, DbHealth, NavSection } from "./types/app";

export function App() {
  const [activeSection, setActiveSection] = useState<NavSection>("home");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [dbHealth, setDbHealth] = useState<DbHealth | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [ipcLatencyMs, setIpcLatencyMs] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refreshDiagnostics = useCallback(async () => {
    setRefreshing(true);
    const start = performance.now();
    try {
      const [info, health, stats] = await Promise.all([
        getAppInfo(),
        getDbHealth(),
        getCacheStats(),
      ]);
      const elapsed = performance.now() - start;
      setAppInfo(info);
      setDbHealth(health);
      setCacheStats(stats);
      setIpcLatencyMs(elapsed);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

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
          onOpenAbout={() => setAboutOpen(true)}
          onRefreshDiagnostics={() => void refreshDiagnostics()}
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
