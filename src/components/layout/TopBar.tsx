import { Info, Search, Sparkles } from "lucide-react";
import type { AppInfo } from "../../types/app";

interface TopBarProps {
  appInfo: AppInfo | null;
  onOpenAbout: () => void;
  onRefreshDiagnostics: () => void;
}

export function TopBar({ appInfo, onOpenAbout, onRefreshDiagnostics }: TopBarProps) {
  return (
    <header className="topbar">
      <div className="search-wrap" title="Instant search arrives in v0.7.0">
        <Search size={16} className="search-icon" />
        <input
          className="search-input"
          type="text"
          placeholder="Search YouTube (coming in v0.7.0)..."
          disabled
        />
        <kbd className="search-kbd">⌘K</kbd>
      </div>

      <div className="topbar-actions">
        <button
          className="chip-button"
          onClick={onRefreshDiagnostics}
          title="Re-query Rust backend health & cache stats"
        >
          <Sparkles size={14} />
          <span>Google Auth · v0.2.0</span>
        </button>
        <button
          className="icon-button topbar-info-btn"
          onClick={onOpenAbout}
          title="About & Build Info"
          aria-label="About & Build Info"
        >
          <Info size={18} />
          <span className="topbar-ver">{appInfo ? `v${appInfo.version}` : "v0.1.0"}</span>
        </button>
      </div>
    </header>
  );
}
