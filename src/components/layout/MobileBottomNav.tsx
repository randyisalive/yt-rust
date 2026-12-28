import { useMemo } from "react";
import { Activity, BarChart3, Download, History, Home, Library, Settings, TvMinimalPlay } from "lucide-react";
import type { NavSection } from "../../types/app";

interface MobileBottomNavProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  developerMode: boolean;
  hiddenNavItems: NavSection[];
}

const MOBILE_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Home;
  pinned?: boolean;
  devOnly?: boolean;
}> = [
  { id: "home", label: "Home", icon: Home, pinned: true },
  { id: "subscriptions", label: "Subs", icon: TvMinimalPlay },
  { id: "history", label: "History", icon: History },
  { id: "user_stats", label: "Stats", icon: BarChart3 },
  { id: "library", label: "Library", icon: Library },
  { id: "downloads", label: "Downloads", icon: Download },
  { id: "settings", label: "Settings", icon: Settings, pinned: true },
  { id: "system", label: "Status", icon: Activity, devOnly: true },
];

export function MobileBottomNav({
  activeSection,
  onSelectSection,
  developerMode,
  hiddenNavItems,
}: MobileBottomNavProps) {
  const visibleItems = useMemo(() => {
    const hidden = new Set(hiddenNavItems);
    return MOBILE_ITEMS.filter((item) => {
      if (item.devOnly && !developerMode) return false;
      if (item.pinned) return true;
      return !hidden.has(item.id);
    });
  }, [developerMode, hiddenNavItems]);

  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
      {visibleItems.map(({ id, label, icon: Icon }) => {
        const active = activeSection === id;
        return (
          <button
            key={id}
            type="button"
            className={`mobile-nav-btn ${active ? "mobile-nav-btn-active" : ""}`}
            onClick={() => onSelectSection(id)}
          >
            <Icon size={18} strokeWidth={active ? 2.3 : 1.8} />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
