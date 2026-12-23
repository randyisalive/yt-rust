import {
  Activity,
  History,
  Home,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  TvMinimalPlay,
} from "lucide-react";
import type { AppInfo, NavSection } from "../../types/app";

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  appInfo: AppInfo | null;
  onOpenAbout: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home; tag?: string }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "subscriptions", label: "Subscriptions", icon: TvMinimalPlay, tag: "v0.5" },
  { id: "history", label: "History", icon: History, tag: "v0.6" },
  { id: "library", label: "Library", icon: Library, tag: "v0.7" },
  { id: "system", label: "Roadmap & Status", icon: Activity },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  appInfo,
  onOpenAbout,
}: SidebarProps) {
  return (
    <aside className={`sidebar ${collapsed ? "sidebar-collapsed" : ""}`}>
      <div className="sidebar-brand">
        <button
          className="brand-button"
          onClick={() => onSelectSection("home")}
          title="yt-rust home"
        >
          <span className="brand-logo" aria-hidden="true">
            <Play size={14} fill="currentColor" strokeWidth={0} />
          </span>
          {!collapsed && <span className="brand-name">yt-rust</span>}
        </button>
        <button
          className="icon-button"
          onClick={onToggleCollapse}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Main navigation">
        {NAV_ITEMS.map(({ id, label, icon: Icon, tag }) => {
          const isActive = activeSection === id;
          return (
            <button
              key={id}
              className={`nav-item ${isActive ? "nav-item-active" : ""}`}
              onClick={() => onSelectSection(id)}
              title={label}
            >
              <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} />
              {!collapsed && (
                <>
                  <span className="nav-label">{label}</span>
                  {tag && <span className="nav-tag">{tag}</span>}
                </>
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <button
          className="version-pill"
          onClick={onOpenAbout}
          title="View version, build metadata & roadmap progress"
        >
          <span className="status-dot" />
          {!collapsed ? (
            <span className="version-text">
              {appInfo ? `${appInfo.displayVersion} (${appInfo.gitSha})` : "v0.3.0"}
            </span>
          ) : (
            <span className="version-text-short">v0.3</span>
          )}
        </button>
      </div>
    </aside>
  );
}
