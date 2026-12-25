import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  History,
  Home,
  Info,
  Library,
  PieChart,
  Play,
  Settings,
  TvMinimalPlay,
  X,
} from "lucide-react";
import type { AppInfo, Channel, NavSection } from "../../types/app";

interface SidebarProps {
  collapseLocked?: boolean;
  activeSection: NavSection;
  activeLibraryTab?: string;
  activeChannelId?: string | null;
  onSelectSection: (section: NavSection) => void;
  onOpenWatchLater: () => void;
  wantToWatchCount: number;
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
  collapseLocked = false,
  activeSection,
  activeLibraryTab,
  activeChannelId,
  onSelectSection,
  onOpenWatchLater,
  wantToWatchCount,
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

  const primaryItems = useMemo(() => {
    const items: Array<{
      key: string;
      label: string;
      icon: typeof Home;
      isActive: boolean;
      onClick: () => void;
    }> = [
      {
        key: "home",
        label: "Home",
        icon: Home,
        isActive: activeSection === "home",
        onClick: () => onSelectSection("home"),
      },
    ];

    if (!hiddenSet.has("subscriptions")) {
      items.push({
        key: "subscriptions",
        label: "Subscriptions",
        icon: TvMinimalPlay,
        isActive: activeSection === "subscriptions",
        onClick: () => onSelectSection("subscriptions"),
      });
    }

    if (!hiddenSet.has("library")) {
      items.push({
        key: "library",
        label: "Library",
        icon: Library,
        isActive: activeSection === "library" && activeLibraryTab !== "WTW",
        onClick: () => onSelectSection("library"),
      });
    }

    if (!hiddenSet.has("history")) {
      items.push({
        key: "history",
        label: "History",
        icon: History,
        isActive: activeSection === "history",
        onClick: () => onSelectSection("history"),
      });
    }

    if (!hiddenSet.has("library")) {
      items.push({
        key: "watch_later",
        label: "Watch later",
        icon: Clock,
        isActive: activeSection === "library" && activeLibraryTab === "WTW",
        onClick: onOpenWatchLater,
      });
    }

    return items;
  }, [activeSection, activeLibraryTab, hiddenSet, onSelectSection, onOpenWatchLater]);

  const moreLinks = useMemo(() => {
    const links: Array<{
      key: string;
      label: string;
      icon: typeof Home;
      isActive: boolean;
      onClick: () => void;
    }> = [];

    if (!hiddenSet.has("user_stats")) {
      links.push({
        key: "user_stats",
        label: "User Stats",
        icon: BarChart3,
        isActive: activeSection === "user_stats",
        onClick: () => onSelectSection("user_stats"),
      });
    }

    links.push({
      key: "settings",
      label: "Settings",
      icon: Settings,
      isActive: activeSection === "settings",
      onClick: () => onSelectSection("settings"),
    });

    if (developerMode) {
      for (const dev of DEV_NAV_ITEMS) {
        if (!hiddenSet.has(dev.id)) {
          links.push({
            key: dev.id,
            label: dev.label,
            icon: dev.icon,
            isActive: activeSection === dev.id,
            onClick: () => onSelectSection(dev.id),
          });
        }
      }
    }

    links.push({
      key: "about",
      label: appInfo ? `About · v${appInfo.version}` : "About · v0.8.12",
      icon: Info,
      isActive: false,
      onClick: onOpenAbout,
    });

    return links;
  }, [activeSection, hiddenSet, developerMode, appInfo, onSelectSection, onOpenAbout]);

  const newContentCount = useMemo(
    () => channels.filter((c) => c.hasNewContent).length,
    [channels],
  );
  const liveCount = useMemo(
    () => channels.filter((c) => c.isLive).length,
    [channels],
  );
  const secondaryBadgeCount = liveCount > 0 ? liveCount : wantToWatchCount;
  const secondaryBadgeTitle =
    liveCount > 0 ? `${liveCount} live now` : `${wantToWatchCount} saved to Watch later`;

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
    if (!mobileOpen || (!channelsExpanded && !isFiltering) || remainingCount <= 0) return;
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
  }, [mobileOpen, channelsExpanded, isFiltering, remainingCount, filteredChannels.length]);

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
        <button
          type="button"
          className="sidebar-edge-toggle desktop-only-btn"
          hidden={collapseLocked}
          onClick={onToggleCollapse}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight size={14} strokeWidth={2.2} /> : <ChevronLeft size={14} strokeWidth={2.2} />}
        </button>

        <div className="sidebar-mobile-header mobile-only-btn">
          <button
            type="button"
            className="brand-button"
            onClick={() => {
              onSelectSection("home");
              onCloseMobile();
            }}
          >
            <span className="brand-logo" aria-hidden="true">
              <Play size={13} fill="currentColor" strokeWidth={0} />
            </span>
            <span className="brand-name">yt-rust</span>
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <div ref={scrollRegionRef} className="sidebar-scroll-region">
          <nav className="sidebar-nav" aria-label="Main navigation">
            {primaryItems.map(({ key, label, icon: Icon, isActive, onClick }) => (
              <button
                key={key}
                type="button"
                aria-current={isActive ? "page" : undefined}
                className={`nav-item ${isActive ? "nav-item-active" : ""}`}
                onClick={() => {
                  onClick();
                  onCloseMobile();
                }}
                title={label}
              >
                <span className="nav-icon-wrap" aria-hidden="true">
                  <Icon
                    size={18}
                    strokeWidth={isActive ? 2.2 : 1.7}
                    fill={isActive && key === "home" ? "currentColor" : "none"}
                  />
                </span>
                {showLabels && <span className="nav-label">{label}</span>}
              </button>
            ))}
          </nav>

          {showLabels ? (
            <div className="sidebar-more-section">
              <div className="sidebar-more-heading">More</div>
              <div className="sidebar-more-links">
                {moreLinks.map((link) => (
                  <button
                    key={link.key}
                    type="button"
                    aria-current={link.isActive ? "page" : undefined}
                    className={`sidebar-more-link ${link.isActive ? "sidebar-more-link-active" : ""}`}
                    onClick={() => {
                      link.onClick();
                      onCloseMobile();
                    }}
                  >
                    {link.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <nav className="sidebar-nav sidebar-more-icons" aria-label="More navigation">
              <div className="sidebar-collapsed-divider" aria-hidden="true" />
              {moreLinks.map(({ key, label, icon: Icon, isActive, onClick }) => (
                <button
                  key={key}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  aria-label={label}
                  title={label}
                  className={`nav-item ${isActive ? "nav-item-active" : ""}`}
                  onClick={() => {
                    onClick();
                    onCloseMobile();
                  }}
                >
                  <span className="nav-icon-wrap" aria-hidden="true">
                    <Icon size={18} strokeWidth={isActive ? 2.2 : 1.7} />
                  </span>
                </button>
              ))}
            </nav>
          )}

          {/* Mobile drawer keeps full searchable/infinite-scroll subscriptions list */}
          {mobileOpen && channels.length > 0 && (
            <div className="sidebar-channels sidebar-channels-mobile-only">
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
                      type="button"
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
            type="button"
            className="sidebar-bell-btn"
            onClick={() => {
              onSelectSection("subscriptions");
              onCloseMobile();
            }}
            title={`${newContentCount} channels with new videos · ${secondaryBadgeTitle}`}
            aria-label="Open subscriptions updates"
          >
            <Bell size={18} strokeWidth={1.9} fill="currentColor" />
            {showLabels && (
              <span className="sidebar-bell-badges">
                <span className="sidebar-badge sidebar-badge-red" title={`${newContentCount} new`}>
                  {newContentCount}
                </span>
                <span className="sidebar-badge sidebar-badge-blue" title={secondaryBadgeTitle}>
                  {secondaryBadgeCount}
                </span>
              </span>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
