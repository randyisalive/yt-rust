import { useMemo } from "react";
import type { SvgIconComponent } from "@mui/icons-material";
import BarChartIcon from "@mui/icons-material/BarChart";
import DownloadIcon from "@mui/icons-material/Download";
import HistoryIcon from "@mui/icons-material/History";
import HomeIcon from "@mui/icons-material/Home";
import MonitorHeartIcon from "@mui/icons-material/MonitorHeart";
import SettingsIcon from "@mui/icons-material/Settings";
import SubscriptionsIcon from "@mui/icons-material/Subscriptions";
import VideoLibraryIcon from "@mui/icons-material/VideoLibrary";
import BottomNavigation from "@mui/material/BottomNavigation";
import BottomNavigationAction from "@mui/material/BottomNavigationAction";
import Paper from "@mui/material/Paper";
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
  icon: SvgIconComponent;
  pinned?: boolean;
  devOnly?: boolean;
}> = [
  { id: "home", label: "Home", icon: HomeIcon, pinned: true },
  { id: "subscriptions", label: "Subs", icon: SubscriptionsIcon },
  { id: "history", label: "History", icon: HistoryIcon },
  { id: "user_stats", label: "Stats", icon: BarChartIcon },
  { id: "library", label: "Library", icon: VideoLibraryIcon },
  { id: "downloads", label: "Downloads", icon: DownloadIcon },
  { id: "settings", label: "Settings", icon: SettingsIcon, pinned: true },
  { id: "system", label: "Status", icon: MonitorHeartIcon, devOnly: true },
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
    <Paper
      component="nav"
      className="mobile-bottom-nav"
      aria-label="Mobile navigation"
      sx={{
        display: { xs: "block", md: "none" },
        position: "fixed",
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: (t) => t.zIndex.appBar,
        borderTop: 1,
        borderColor: "divider",
        pb: "env(safe-area-inset-bottom, 0px)",
        bgcolor: "background.paper",
      }}
    >
      <BottomNavigation
        value={activeSection}
        onChange={(_, next) => onSelectSection(next as NavSection)}
        showLabels
        sx={{
          height: 58,
          bgcolor: "transparent",
          overflowX: "auto",
          justifyContent: visibleItems.length <= 6 ? "space-around" : "flex-start",
          "& .MuiBottomNavigationAction-root": {
            minWidth: 56,
            px: 0.75,
            py: 0.5,
            "&.Mui-selected": {
              color: "primary.main",
            },
          },
          "& .MuiBottomNavigationAction-label": {
            fontSize: 10.5,
            "&.Mui-selected": {
              fontSize: 10.5,
              fontWeight: 600,
            },
          },
        }}
      >
        {visibleItems.map(({ id, label, icon: Icon }) => (
          <BottomNavigationAction
            key={id}
            value={id}
            label={label}
            icon={<Icon sx={{ fontSize: 20 }} />}
          />
        ))}
      </BottomNavigation>
    </Paper>
  );
}
