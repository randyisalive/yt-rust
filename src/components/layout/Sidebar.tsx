import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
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
  developerMode: boolean;
  hiddenNavItems: NavSection[];
}

export const USER_NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Home;
  pinned?: boolean;
}> = [
  { id: "home", label: "Home", icon: Home, pinned: true },
  { id: "subscriptions", label: "Subscriptions", icon: TvMinimalPlay },
  { id: "history", label: "History", icon: History },
  { id: "library", label: "Library", icon: Library },
  { id: "downloads", label: "Downloads", icon: Download },
  { id: "user_stats", label: "User Stats", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings, pinned: true },
];

export const DEV_NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: "changelog", label: "Changelog", icon: FileText },
  { id: "code_stats", label: "Code Stats", icon: PieChart },
  { id: "system", label: "Roadmap & Status", icon: Activity },
];

const INITIAL_VISIBLE_CHANNELS = 8;
const CHANNELS_BATCH_SIZE = 30;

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
  developerMode,
  hiddenNavItems,
}: SidebarProps) {
  const [channelFilter, setChannelFilter] = useState("");
  const [channelsExpanded, setChannelsExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(CHANNELS_BATCH_SIZE);
  const scrollRegionRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const showLabels = !collapsed || mobileOpen;
  const isFiltering = channelFilter.trim().length > 0;

  const hiddenSet = useMemo(() => new Set(hiddenNavItems), [hiddenNavItems]);

  const visibleUserItems = useMemo(
    () => USER_NAV_ITEMS.filter((item) => item.pinned || !hiddenSet.has(item.id)),
    [hiddenSet],
  );

  const visibleDevItems = useMemo(
    () => (developerMode ? DEV_NAV_ITEMS.filter((item) => !hiddenSet.has(item.id)) : []),
    [developerMode, hiddenSet],
  );

  const filteredChannels = useMemo(() => {
    const q = channelFilter.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter((c) => c.title.toLowerCase().includes(q));
  }, [channels, channelFilter]);

  useEffect(() => {
    setVisibleCount(CHANNELS_BATCH_SIZE);
  }, [channelFilter]);

  const effectiveLimit = !isFiltering && !channelsExpanded ? INITIAL_VISIBLE_CHANNELS : visibleCount;
  const visibleChannels = useMemo(
    () => filteredChannels.slice(0, effectiveLimit),
    [filteredChannels, effectiveLimit],
  );
  const remainingCount = Math.max(0, filteredChannels.length - visibleChannels.length);

  useEffect(() => {
    if (!showLabels || (!channelsExpanded && !isFiltering) || remainingCount <= 0) return;
    const sentinel = loadMoreSentinelRef.current;
    const root = scrollRegionRef.current;
    if (!sentinel || !root || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + CHANNELS_BATCH_SIZE, filteredChannels.length));
        }
      },
      { root, rootMargin: "140px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [showLabels, mobileOpen, channelsExpanded, isFiltering, remainingCount, filteredChannels.length]);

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

        <div ref={scrollRegionRef} className="sidebar-scroll-region">
          <nav className="sidebar-nav" aria-label="Main navigation">
            {visibleUserItems.map(({ id, label, icon: Icon }) => {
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

            {visibleDevItems.length > 0 && (
              <div className="sidebar-dev-section">
                {showLabels ? (
                  <div className="sidebar-section-header sidebar-group-header">
                    <span>Developer</span>
                  </div>
                ) : (
                  <div className="sidebar-group-divider" aria-hidden="true" />
                )}
                {visibleDevItems.map(({ id, label, icon: Icon }) => {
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
              </div>
            )}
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
                {visibleChannels.map((ch) => {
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
                        <img
                          src={ch.avatarUrl}
                          alt={ch.title}
                          className="sidebar-ch-avatar"
                          loading="lazy"
                          decoding="async"
                        />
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

                {isFiltering && filteredChannels.length === 0 && (
                  <div className="sidebar-channels-empty">No matching channels</div>
                )}

                {!isFiltering && !channelsExpanded && remainingCount > 0 && (
                  <button
                    type="button"
                    className="sidebar-channel-item sidebar-channels-toggle"
                    onClick={() => {
                      setChannelsExpanded(true);
                      setVisibleCount(CHANNELS_BATCH_SIZE);
                    }}
                  >
                    <ChevronDown size={15} />
                    <span>Show {remainingCount} more</span>
                  </button>
                )}

                {(channelsExpanded || isFiltering) && remainingCount > 0 && (
                  <div ref={loadMoreSentinelRef} className="sidebar-channels-sentinel">
                    <button
                      type="button"
                      className="sidebar-channels-load-btn"
                      onClick={() =>
                        setVisibleCount((prev) =>
                          Math.min(prev + CHANNELS_BATCH_SIZE, filteredChannels.length),
                        )
                      }
                    >
                      Showing {visibleChannels.length} of {filteredChannels.length} · Load more
                    </button>
                  </div>
                )}

                {!isFiltering &&
                  channelsExpanded &&
                  filteredChannels.length > INITIAL_VISIBLE_CHANNELS && (
                    <button
                      type="button"
                      className="sidebar-channel-item sidebar-channels-toggle"
                      onClick={() => {
                        setChannelsExpanded(false);
                        setVisibleCount(CHANNELS_BATCH_SIZE);
                      }}
                    >
                      <ChevronUp size={15} />
                      <span>Show less</span>
                    </button>
                  )}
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
            title="View version & build metadata"
          >
            <span className="status-dot" />
            {showLabels ? (
              <span className="version-text">
                {appInfo ? `${appInfo.displayVersion} (${appInfo.gitSha})` : "v0.8.12"}
              </span>
            ) : (
              <span className="version-text-short">
                {appInfo ? `v${appInfo.version.split(".").slice(0, 2).join(".")}` : "v0.8"}
              </span>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
