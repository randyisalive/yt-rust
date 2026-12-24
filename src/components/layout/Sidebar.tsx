import { useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  FileText,
  History,
  Home,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  PieChart,
  Play,
  Settings,
  TvMinimalPlay,
  X,
} from "lucide-react";
import { handleWindowDragDoubleClick, handleWindowDragMouseDown } from "../../lib/windowDrag";
import type { AppInfo, Channel, NavSection } from "../../types/app";

interface SidebarProps {
  activeSection: NavSection;
  activeChannelId?: string | null;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  appInfo: AppInfo | null;
  channels: Channel[];
  onOpenChannel: (channelId: string) => void;
  onOpenAbout: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "subscriptions", label: "Subscriptions", icon: TvMinimalPlay },
  { id: "history", label: "History", icon: History },
  { id: "library", label: "Library", icon: Library },
  { id: "changelog", label: "Changelog", icon: FileText },
  { id: "code_stats", label: "Code Stats", icon: PieChart },
  { id: "user_stats", label: "User Stats", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "system", label: "Roadmap & Status", icon: Activity },
];

export function Sidebar({
  activeSection,
  activeChannelId,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  appInfo,
  channels,
  onOpenChannel,
  onOpenAbout,
}: SidebarProps) {
  const [channelFilter, setChannelFilter] = useState("");
  const showLabels = !collapsed || mobileOpen;

  const filteredChannels = useMemo(() => {
    const q = channelFilter.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter((c) => c.title.toLowerCase().includes(q));
  }, [channels, channelFilter]);

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-mobile-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`sidebar ${collapsed ? "sidebar-collapsed" : ""} ${
          mobileOpen ? "sidebar-mobile-open" : ""
        }`}
      >
        <div
          className="sidebar-drag-strip"
          data-tauri-drag-region
          onMouseDown={handleWindowDragMouseDown}
          onDoubleClick={handleWindowDragDoubleClick}
        />

        <div
          className="sidebar-brand"
          data-tauri-drag-region
          onMouseDown={handleWindowDragMouseDown}
          onDoubleClick={handleWindowDragDoubleClick}
        >
          <button
            className="brand-button"
            onClick={() => {
              onSelectSection("home");
              onCloseMobile();
            }}
            title="yt-rust home"
          >
            <span className="brand-logo" aria-hidden="true">
              <Play size={14} fill="currentColor" strokeWidth={0} />
            </span>
            {showLabels && <span className="brand-name">yt-rust</span>}
          </button>

          <button
            className="icon-button desktop-only-btn"
            onClick={onToggleCollapse}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>

          <button
            className="icon-button mobile-only-btn"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-scroll-region">
          <nav className="sidebar-nav" aria-label="Main navigation">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeSection === id;
              return (
                <button
                  key={id}
                  className={`nav-item ${isActive ? "nav-item-active" : ""}`}
                  onClick={() => {
                    onSelectSection(id);
                    onCloseMobile();
                  }}
                  title={label}
                >
                  <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} />
                  {showLabels && <span className="nav-label">{label}</span>}
                </button>
              );
            })}
          </nav>

          {showLabels && channels.length > 0 && (
            <div className="sidebar-channels">
              <div className="sidebar-section-header">
                <span>Subscriptions ({channels.length})</span>
              </div>
              <input
                className="sidebar-filter-input"
                placeholder="Filter channels..."
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
              />
              <div className="sidebar-channels-list">
                {filteredChannels.map((ch) => {
                  const isCurrentChannel =
                    activeSection === "channel" && activeChannelId === ch.id;
                  return (
                    <button
                      key={ch.id}
                      className={`sidebar-channel-item ${
                        isCurrentChannel ? "sidebar-channel-item-active" : ""
                      }`}
                      onClick={() => {
                        onOpenChannel(ch.id);
                        onCloseMobile();
                      }}
                      title={ch.title}
                    >
                      {ch.avatarUrl ? (
                        <img src={ch.avatarUrl} alt={ch.title} className="sidebar-ch-avatar" />
                      ) : (
                        <span className="sidebar-ch-avatar video-avatar-fallback">
                          {ch.title.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span className="sidebar-ch-name">{ch.title}</span>
                      {ch.isLive ? (
                        <span className="live-dot-sm">LIVE</span>
                      ) : (
                        ch.hasNewContent && <span className="new-content-dot" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="sidebar-footer">
          <button
            className="version-pill"
            onClick={() => {
              onOpenAbout();
              onCloseMobile();
            }}
            title="View version, build metadata & roadmap progress"
          >
            <span className="status-dot" />
            {showLabels ? (
              <span className="version-text">
                {appInfo ? `${appInfo.displayVersion} (${appInfo.gitSha})` : "v1.1.0"}
              </span>
            ) : (
              <span className="version-text-short">v1.1</span>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
