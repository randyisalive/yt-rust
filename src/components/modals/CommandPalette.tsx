import { useEffect, useMemo, useState } from "react";
import BarChartIcon from "@mui/icons-material/BarChart";
import CloseIcon from "@mui/icons-material/Close";
import DescriptionIcon from "@mui/icons-material/Description";
import DownloadIcon from "@mui/icons-material/Download";
import HistoryIcon from "@mui/icons-material/History";
import HomeIcon from "@mui/icons-material/Home";
import MonitorHeartIcon from "@mui/icons-material/MonitorHeart";
import PieChartIcon from "@mui/icons-material/PieChart";
import SearchIcon from "@mui/icons-material/Search";
import SettingsIcon from "@mui/icons-material/Settings";
import SubscriptionsIcon from "@mui/icons-material/Subscriptions";
import VideoLibraryIcon from "@mui/icons-material/VideoLibrary";
import Avatar from "@mui/material/Avatar";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { Channel, NavSection } from "../../types/app";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  channels: Channel[];
  developerMode: boolean;
  onNavigate: (section: NavSection) => void;
  onSearch: (query: string) => void;
  onOpenChannel: (channelId: string) => void;
}

const NAV_COMMANDS = [
  { id: "home" as NavSection, label: "Home Feed", icon: HomeIcon, devOnly: false },
  { id: "subscriptions" as NavSection, label: "Subscriptions", icon: SubscriptionsIcon, devOnly: false },
  { id: "history" as NavSection, label: "Watch History", icon: HistoryIcon, devOnly: false },
  { id: "library" as NavSection, label: "Library & Playlists", icon: VideoLibraryIcon, devOnly: false },
  { id: "downloads" as NavSection, label: "Smart Downloads", icon: DownloadIcon, devOnly: false },
  { id: "user_stats" as NavSection, label: "User Stats", icon: BarChartIcon, devOnly: false },
  { id: "settings" as NavSection, label: "Settings", icon: SettingsIcon, devOnly: false },
  { id: "changelog" as NavSection, label: "Changelog", icon: DescriptionIcon, devOnly: true },
  { id: "code_stats" as NavSection, label: "Code Stats (Pie Chart)", icon: PieChartIcon, devOnly: true },
  { id: "system" as NavSection, label: "Roadmap & Status", icon: MonitorHeartIcon, devOnly: true },
];

export function CommandPalette({
  open,
  onClose,
  channels,
  developerMode,
  onNavigate,
  onSearch,
  onOpenChannel,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const matchedChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? channels.filter((c) => c.title.toLowerCase().includes(q))
      : channels.slice(0, 5);
    return list.slice(0, 6);
  }, [channels, query]);

  const visibleNav = useMemo(
    () => NAV_COMMANDS.filter((item) => !item.devOnly || developerMode),
    [developerMode],
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      slotProps={{
        paper: {
          sx: {
            alignSelf: "flex-start",
            mt: "10vh",
            overflow: "hidden",
          },
        },
      }}
    >
      <TextField
        autoFocus
        fullWidth
        variant="standard"
        placeholder="Search YouTube, jump to a channel, or navigate..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && query.trim()) {
            onSearch(query.trim());
            onClose();
          }
        }}
        slotProps={{
          input: {
            disableUnderline: true,
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="action" />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                <IconButton size="small" onClick={onClose} aria-label="Close palette">
                  <CloseIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
        sx={{ px: 2, py: 1.5 }}
      />
      <Divider />

      <List dense sx={{ maxHeight: 420, overflowY: "auto", py: 1, px: 1 }}>
        {query.trim() && (
          <ListItemButton
            onClick={() => {
              onSearch(query.trim());
              onClose();
            }}
            sx={{ borderRadius: 2 }}
          >
            <ListItemIcon sx={{ minWidth: 34 }}>
              <SearchIcon fontSize="small" color="primary" />
            </ListItemIcon>
            <ListItemText primary={`Search YouTube for “${query.trim()}”`} />
          </ListItemButton>
        )}

        <Typography
          variant="caption"
          color="text.secondary"
          sx={{
            display: "block",
            px: 1.5,
            pt: 1,
            pb: 0.5,
            fontWeight: 600,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
          }}
        >
          Navigate
        </Typography>

        {visibleNav.map(({ id, label, icon: Icon }) => (
          <ListItemButton
            key={id}
            onClick={() => {
              onNavigate(id);
              onClose();
            }}
            sx={{ borderRadius: 2 }}
          >
            <ListItemIcon sx={{ minWidth: 34, color: "text.secondary" }}>
              <Icon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary={label} />
          </ListItemButton>
        ))}

        {matchedChannels.length > 0 && (
          <>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{
                display: "block",
                px: 1.5,
                pt: 1.5,
                pb: 0.5,
                fontWeight: 600,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
              }}
            >
              Subscribed Channels
            </Typography>
            {matchedChannels.map((ch) => (
              <ListItemButton
                key={ch.id}
                onClick={() => {
                  onOpenChannel(ch.id);
                  onClose();
                }}
                sx={{ borderRadius: 2 }}
              >
                <ListItemIcon sx={{ minWidth: 34 }}>
                  <Avatar
                    src={ch.avatarUrl ?? undefined}
                    alt={ch.title}
                    sx={{ width: 22, height: 22, fontSize: 11 }}
                  >
                    {ch.title.slice(0, 1).toUpperCase()}
                  </Avatar>
                </ListItemIcon>
                <ListItemText primary={ch.title} />
                {ch.isLive && (
                  <Chip
                    size="small"
                    color="primary"
                    label="LIVE"
                    sx={{ height: 18, fontSize: 10, fontWeight: 700 }}
                  />
                )}
              </ListItemButton>
            ))}
          </>
        )}
      </List>
    </Dialog>
  );
}
