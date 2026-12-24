import { Activity, BarChart3, History, Home, Library, Settings, TvMinimalPlay } from "lucide-react";
import type { NavSection } from "../../types/app";

interface MobileBottomNavProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
}

const MOBILE_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "subscriptions", label: "Subs", icon: TvMinimalPlay },
  { id: "history", label: "History", icon: History },
  { id: "user_stats", label: "Stats", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "library", label: "Library", icon: Library },
  { id: "system", label: "Status", icon: Activity },
];

export function MobileBottomNav({ activeSection, onSelectSection }: MobileBottomNavProps) {
  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
      {MOBILE_ITEMS.map(({ id, label, icon: Icon }) => {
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
