import { useEffect, useMemo, useRef, useState } from "react";
import type { SvgIconComponent } from "@mui/icons-material";
import BarChartIcon from "@mui/icons-material/BarChart";
import CloseIcon from "@mui/icons-material/Close";
import DescriptionIcon from "@mui/icons-material/Description";
import DownloadIcon from "@mui/icons-material/Download";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HistoryIcon from "@mui/icons-material/History";
import HomeIcon from "@mui/icons-material/Home";
import MenuOpenIcon from "@mui/icons-material/MenuOpen";
import MonitorHeartIcon from "@mui/icons-material/MonitorHeart";
import PieChartIcon from "@mui/icons-material/PieChart";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import SearchIcon from "@mui/icons-material/Search";
import SettingsIcon from "@mui/icons-material/Settings";
import SubscriptionsIcon from "@mui/icons-material/Subscriptions";
import VideoLibraryIcon from "@mui/icons-material/VideoLibrary";
import ViewSidebarOutlinedIcon from "@mui/icons-material/ViewSidebarOutlined";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { handleWindowDragDoubleClick, handleWindowDragMouseDown } from "../../lib/windowDrag";
import type { Channel, NavSection } from "../../types/app";

interface SidebarProps {
  activeSection: NavSection;
  activeChannelId?: string | null;
  onSelectSection: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  channels: Channel[];
  onOpenChannel: (channelId: string) => void;
  developerMode: boolean;
  hiddenNavItems: NavSection[];
}

export const USER_NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: SvgIconComponent;
  pinned?: boolean;
}> = [
  { id: "home", label: "Home", icon: HomeIcon, pinned: true },
  { id: "subscriptions", label: "Subscriptions", icon: SubscriptionsIcon },
  { id: "history", label: "History", icon: HistoryIcon },
  { id: "library", label: "Library", icon: VideoLibraryIcon },
  { id: "downloads", label: "Downloads", icon: DownloadIcon },
  { id: "user_stats", label: "User Stats", icon: BarChartIcon },
  { id: "settings", label: "Settings", icon: SettingsIcon, pinned: true },
];

export const DEV_NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: SvgIconComponent;
}> = [
  { id: "changelog", label: "Changelog", icon: DescriptionIcon },
  { id: "code_stats", label: "Code Stats", icon: PieChartIcon },
  { id: "system", label: "Roadmap & Status", icon: MonitorHeartIcon },
];

const INITIAL_VISIBLE_CHANNELS = 8;
const CHANNELS_BATCH_SIZE = 30;
const DRAWER_WIDTH = 232;
const DRAWER_COLLAPSED_WIDTH = 74;

export function Sidebar({
  activeSection,
  activeChannelId,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  channels,
  onOpenChannel,
  developerMode,
  hiddenNavItems,
}: SidebarProps) {
  const [channelFilter, setChannelFilter] = useState("");
  const [channelsExpanded, setChannelsExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(CHANNELS_BATCH_SIZE);
  const scrollRegionRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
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
    const showLabels = !collapsed || mobileOpen;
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
  }, [collapsed, mobileOpen, channelsExpanded, isFiltering, remainingCount, filteredChannels.length]);

  const renderContent = (isMobile: boolean) => {
    const showLabels = isMobile || !collapsed;
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          height: "100%",
          width: "100%",
          overflow: "hidden",
        }}
      >
        {/* macOS overlay titlebar drag strip */}
        <Box
          className="sidebar-drag-strip"
          data-tauri-drag-region
          onMouseDown={handleWindowDragMouseDown}
          onDoubleClick={handleWindowDragDoubleClick}
        />

        <Stack
          direction={showLabels ? "row" : "column"}
          spacing={showLabels ? 0.5 : 1}
          data-tauri-drag-region
          onMouseDown={handleWindowDragMouseDown}
          onDoubleClick={handleWindowDragDoubleClick}
          sx={{
            alignItems: "center",
            justifyContent: showLabels ? "space-between" : "center",
            px: showLabels ? 1.5 : 0.5,
            py: 1,
            flexShrink: 0,
          }}
        >
          <Button
            color="inherit"
            onClick={() => {
              onSelectSection("home");
              onCloseMobile();
            }}
            title="yt-rust home"
            sx={{
              minWidth: 0,
              px: showLabels ? 0.75 : 0.5,
              py: 0.5,
              gap: 1,
              borderRadius: 2,
              justifyContent: showLabels ? "flex-start" : "center",
            }}
          >
            <Box
              sx={{
                width: 26,
                height: 19,
                borderRadius: 1.5,
                bgcolor: "primary.main",
                color: "primary.contrastText",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <PlayArrowIcon sx={{ fontSize: 15 }} />
            </Box>
            {showLabels && (
              <Typography variant="subtitle1" noWrap sx={{ fontWeight: 700, letterSpacing: "-0.02em" }}>
                yt-rust
              </Typography>
            )}
          </Button>

          {isMobile ? (
            <IconButton size="small" onClick={onCloseMobile} aria-label="Close navigation menu">
              <CloseIcon fontSize="small" />
            </IconButton>
          ) : (
            <Tooltip title={collapsed ? "Expand sidebar" : "Collapse sidebar"} placement="right">
              <IconButton
                size="small"
                onClick={onToggleCollapse}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {collapsed ? (
                  <ViewSidebarOutlinedIcon sx={{ fontSize: 18 }} />
                ) : (
                  <MenuOpenIcon sx={{ fontSize: 19 }} />
                )}
              </IconButton>
            </Tooltip>
          )}
        </Stack>

        <Box
          ref={isMobile ? undefined : scrollRegionRef}
          sx={{
            flex: 1,
            overflowY: "auto",
            overflowX: "hidden",
            px: 1,
            pb: 2,
          }}
        >
          <List component="nav" aria-label="Main navigation" dense disablePadding>
            {visibleUserItems.map(({ id, label, icon: Icon }) => {
              const isActive = activeSection === id;
              const btn = (
                <ListItemButton
                  key={id}
                  selected={isActive}
                  onClick={() => {
                    onSelectSection(id);
                    onCloseMobile();
                  }}
                  sx={{
                    borderRadius: 2,
                    mb: 0.25,
                    minHeight: 38,
                    px: showLabels ? 1.25 : 0,
                    justifyContent: showLabels ? "flex-start" : "center",
                    "&.Mui-selected": {
                      bgcolor: "action.selected",
                      color: "text.primary",
                      "&:hover": { bgcolor: "action.selected" },
                    },
                  }}
                >
                  <ListItemIcon
                    sx={{
                      minWidth: showLabels ? 34 : 0,
                      justifyContent: "center",
                      color: isActive ? "primary.main" : "text.secondary",
                    }}
                  >
                    <Icon sx={{ fontSize: 20 }} />
                  </ListItemIcon>
                  {showLabels && (
                    <ListItemText
                      primary={label}
                      slotProps={{
                        primary: {
                          variant: "body2",
                          noWrap: true,
                          sx: { fontWeight: isActive ? 600 : 500 },
                        },
                      }}
                    />
                  )}
                </ListItemButton>
              );

              return showLabels ? (
                btn
              ) : (
                <Tooltip key={id} title={label} placement="right">
                  {btn}
                </Tooltip>
              );
            })}
          </List>

          {visibleDevItems.length > 0 && (
            <Box sx={{ mt: 1 }}>
              <Divider sx={{ my: 1 }} />
              {showLabels && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{
                    fontWeight: 600,
                    px: 1.25,
                    pb: 0.5,
                    display: "block",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Developer
                </Typography>
              )}
              <List dense disablePadding>
                {visibleDevItems.map(({ id, label, icon: Icon }) => {
                  const isActive = activeSection === id;
                  const btn = (
                    <ListItemButton
                      key={id}
                      selected={isActive}
                      onClick={() => {
                        onSelectSection(id);
                        onCloseMobile();
                      }}
                      sx={{
                        borderRadius: 2,
                        mb: 0.25,
                        minHeight: 36,
                        px: showLabels ? 1.25 : 0,
                        justifyContent: showLabels ? "flex-start" : "center",
                      }}
                    >
                      <ListItemIcon
                        sx={{
                          minWidth: showLabels ? 34 : 0,
                          justifyContent: "center",
                          color: isActive ? "primary.main" : "text.secondary",
                        }}
                      >
                        <Icon sx={{ fontSize: 19 }} />
                      </ListItemIcon>
                      {showLabels && (
                        <ListItemText
                          primary={label}
                          slotProps={{
                            primary: {
                              variant: "body2",
                              noWrap: true,
                              sx: { fontWeight: isActive ? 600 : 500 },
                            },
                          }}
                        />
                      )}
                    </ListItemButton>
                  );
                  return showLabels ? (
                    btn
                  ) : (
                    <Tooltip key={id} title={label} placement="right">
                      {btn}
                    </Tooltip>
                  );
                })}
              </List>
            </Box>
          )}

          {showLabels && channels.length > 0 && (
            <Box sx={{ mt: 1.5 }}>
              <Divider sx={{ mb: 1.25 }} />
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{
                  fontWeight: 600,
                  px: 1.25,
                  pb: 0.75,
                  display: "block",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                Subscriptions ({channels.length})
              </Typography>
              <Box sx={{ px: 0.5, mb: 0.75 }}>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Filter channels..."
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value)}
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start" sx={{ mr: 0.5 }}>
                          <SearchIcon sx={{ fontSize: 15, color: "text.secondary" }} />
                        </InputAdornment>
                      ),
                      endAdornment: channelFilter ? (
                        <InputAdornment position="end" sx={{ ml: 0.25 }}>
                          <IconButton
                            size="small"
                            aria-label="Clear channel filter"
                            onClick={() => setChannelFilter("")}
                            sx={{ p: 0.25 }}
                          >
                            <CloseIcon sx={{ fontSize: 14 }} />
                          </IconButton>
                        </InputAdornment>
                      ) : null,
                    },
                  }}
                  sx={{
                    "& .MuiInputBase-root": {
                      borderRadius: "10px",
                      fontSize: 12.5,
                      height: 34,
                      px: 1,
                    },
                  }}
                />
              </Box>
              <List dense disablePadding>
                {visibleChannels.map((ch) => {
                  const isCurrentChannel =
                    activeSection === "channel" && activeChannelId === ch.id;
                  return (
                    <ListItemButton
                      key={ch.id}
                      selected={isCurrentChannel}
                      onClick={() => {
                        onOpenChannel(ch.id);
                        onCloseMobile();
                      }}
                      title={ch.title}
                      sx={{ borderRadius: 2, mb: 0.25, px: 1, minHeight: 34 }}
                    >
                      <ListItemIcon sx={{ minWidth: 32 }}>
                        <Avatar
                          src={ch.avatarUrl ?? undefined}
                          alt={ch.title}
                          sx={{ width: 22, height: 22, fontSize: 11 }}
                        >
                          {ch.title.slice(0, 1).toUpperCase()}
                        </Avatar>
                      </ListItemIcon>
                      <ListItemText
                        primary={ch.title}
                        slotProps={{
                          primary: {
                            variant: "body2",
                            noWrap: true,
                            sx: {
                              fontSize: 13,
                              fontWeight: isCurrentChannel ? 600 : 400,
                            },
                          },
                        }}
                      />
                      {ch.isLive ? (
                        <Chip
                          size="small"
                          label="LIVE"
                          color="primary"
                          sx={{ height: 18, fontSize: 9.5, fontWeight: 700, "& .MuiChip-label": { px: 0.75 } }}
                        />
                      ) : (
                        ch.hasNewContent && (
                          <Box
                            sx={{
                              width: 7,
                              height: 7,
                              borderRadius: "50%",
                              bgcolor: "info.main",
                              flexShrink: 0,
                              ml: 0.5,
                            }}
                          />
                        )
                      )}
                    </ListItemButton>
                  );
                })}

                {isFiltering && filteredChannels.length === 0 && (
                  <Typography variant="caption" color="text.secondary" sx={{ px: 1.25, py: 1, display: "block" }}>
                    No matching channels
                  </Typography>
                )}

                {!isFiltering && !channelsExpanded && remainingCount > 0 && (
                  <ListItemButton
                    onClick={() => {
                      setChannelsExpanded(true);
                      setVisibleCount(CHANNELS_BATCH_SIZE);
                    }}
                    sx={{ borderRadius: 2, px: 1, minHeight: 34 }}
                  >
                    <ListItemIcon sx={{ minWidth: 32, color: "text.secondary" }}>
                      <ExpandMoreIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText
                      primary={`Show ${remainingCount} more`}
                      slotProps={{ primary: { variant: "body2", color: "text.secondary", sx: { fontSize: 12.5 } } }}
                    />
                  </ListItemButton>
                )}

                {(channelsExpanded || isFiltering) && remainingCount > 0 && (
                  <Box ref={isMobile ? undefined : loadMoreSentinelRef} sx={{ px: 0.5, py: 0.5 }}>
                    <Button
                      size="small"
                      fullWidth
                      color="inherit"
                      onClick={() =>
                        setVisibleCount((prev) =>
                          Math.min(prev + CHANNELS_BATCH_SIZE, filteredChannels.length),
                        )
                      }
                      sx={{ fontSize: 11.5, color: "text.secondary" }}
                    >
                      Showing {visibleChannels.length} of {filteredChannels.length} · Load more
                    </Button>
                  </Box>
                )}

                {!isFiltering &&
                  channelsExpanded &&
                  filteredChannels.length > INITIAL_VISIBLE_CHANNELS && (
                    <ListItemButton
                      onClick={() => {
                        setChannelsExpanded(false);
                        setVisibleCount(CHANNELS_BATCH_SIZE);
                      }}
                      sx={{ borderRadius: 2, px: 1, minHeight: 34 }}
                    >
                      <ListItemIcon sx={{ minWidth: 32, color: "text.secondary" }}>
                        <ExpandLessIcon fontSize="small" />
                      </ListItemIcon>
                      <ListItemText
                        primary="Show less"
                        slotProps={{ primary: { variant: "body2", color: "text.secondary", sx: { fontSize: 12.5 } } }}
                      />
                    </ListItemButton>
                  )}
              </List>
            </Box>
          )}
        </Box>
      </Box>
    );
  };

  return (
    <>
      {/* Mobile temporary drawer */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={onCloseMobile}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: "block", md: "none" },
          "& .MuiDrawer-paper": {
            width: DRAWER_WIDTH,
            maxWidth: "82vw",
            bgcolor: "background.paper",
            borderRight: 1,
            borderColor: "divider",
          },
        }}
      >
        {renderContent(true)}
      </Drawer>

      {/* Desktop collapsible sidebar */}
      <Box
        component="aside"
        className={`sidebar ${collapsed ? "sidebar-collapsed" : ""}`}
        sx={{
          display: { xs: "none", md: "flex" },
          flexDirection: "column",
          width: collapsed ? DRAWER_COLLAPSED_WIDTH : DRAWER_WIDTH,
          flexShrink: 0,
          borderRight: 1,
          borderColor: "divider",
          bgcolor: "background.elevated",
          transition: "width 160ms ease",
          p: 0,
        }}
      >
        {renderContent(false)}
      </Box>
    </>
  );
}
