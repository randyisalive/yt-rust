import { useMemo, useState } from "react";
import {
  Activity,
  FileText,
  History,
  Home,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  TvMinimalPlay,
} from "lucide-react";
import type { AppInfo, Channel, NavSection } from "../../types/app";

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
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
  { id: "system", label: "Roadmap & Status", icon: Activity },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  appInfo,
  channels,
  onOpenChannel,
  onOpenAbout,
}: SidebarProps) {
  const [channelFilter, setChannelFilter] = useState("");

  const filteredChannels = useMemo(() => {
    const q = channelFilter.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter((c) => c.title.toLowerCase().includes(q));
  }, [channels, channelFilter]);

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
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeSection === id;
          return (
            <button
              key={id}
              className={`nav-item ${isActive ? "nav-item-active" : ""}`}
              onClick={() => onSelectSection(id)}
              title={label}
            >
              <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} />
              {!collapsed && <span className="nav-label">{label}</span>}
            </button>
          );
        })}

        {!collapsed && channels.length > 0 && (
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
            <div className="sidebar-channels-scroll">
              {filteredChannels.map((ch) => (
                <button
                  key={ch.id}
                  className="sidebar-channel-item"
                  onClick={() => onOpenChannel(ch.id)}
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
              ))}
            </div>
          </div>
        )}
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
              {appInfo ? `${appInfo.displayVersion} (${appInfo.gitSha})` : "v1.0.0"}
            </span>
          ) : (
            <span className="version-text-short">v1.0</span>
          )}
        </button>
      </div>
    </aside>
  );
}
