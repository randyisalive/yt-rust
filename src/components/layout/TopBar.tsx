import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import InstallDesktopOutlinedIcon from "@mui/icons-material/InstallDesktopOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import MenuIcon from "@mui/icons-material/Menu";
import PersonIcon from "@mui/icons-material/Person";
import PersonAddOutlinedIcon from "@mui/icons-material/PersonAddOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RefreshIcon from "@mui/icons-material/Refresh";
import SearchIcon from "@mui/icons-material/Search";
import WorkspacePremiumIcon from "@mui/icons-material/WorkspacePremium";
import AppBar from "@mui/material/AppBar";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import { useColorScheme } from "@mui/material/styles";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { getSearchSuggestions } from "../../lib/ipc";
import { canInstallPwa, promptPwaInstall, subscribePwaInstall } from "../../lib/pwa";
import { handleWindowDragDoubleClick, handleWindowDragMouseDown } from "../../lib/windowDrag";
import type { Account, AppInfo } from "../../types/app";

const STORAGE_SEARCH_HISTORY = "yt-rust:search-history";
const MAX_HISTORY_ITEMS = 20;

function loadSearchHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_SEARCH_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(items: string[]) {
  try {
    window.localStorage.setItem(STORAGE_SEARCH_HISTORY, JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // ignore storage quota errors
  }
}

interface TopBarProps {
  appInfo: AppInfo | null;
  account: Account | null;
  accounts: Account[];
  onOpenMobileMenu: () => void;
  onGoHome: () => void;
  onOpenAbout: () => void;
  onOpenSignIn: () => void;
  onCreateLocalAccount: () => void;
  onAddAccount: () => void;
  onSwitchAccount: (accountId: string) => void;
  onRemoveAccount: (accountId: string) => void;
  onSignOut: () => void;
  onRefreshAccount: () => void;
  onSearch: (query: string) => void;
  onOpenPalette: () => void;
  lockEnabled?: boolean;
  onLockNow?: () => void;
  elevated?: boolean;
}

export function TopBar({
  appInfo,
  account,
  accounts,
  onOpenMobileMenu,
  onGoHome,
  onOpenAbout,
  onOpenSignIn,
  onCreateLocalAccount,
  onAddAccount,
  onSwitchAccount,
  onRemoveAccount,
  onSignOut,
  onRefreshAccount,
  onSearch,
  onOpenPalette,
  lockEnabled = false,
  onLockNow,
  elevated = false,
}: TopBarProps) {
  const { mode, systemMode, setMode } = useColorScheme();
  const effectiveMode = mode === "system" ? systemMode : mode;
  const isDark = effectiveMode !== "light";

  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<string[]>(() => loadSearchHistory());
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [accountAnchorEl, setAccountAnchorEl] = useState<HTMLElement | null>(null);
  const accountMenuOpen = Boolean(accountAnchorEl);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!mobileSearchOpen) return;
    const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [mobileSearchOpen]);

  // Live YouTube search recommendations (debounced to save network & CPU).
  useEffect(() => {
    const q = query.trim();
    if (!q || !focused) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getSearchSuggestions(q)
        .then((res) => {
          if (!cancelled) setSuggestions(res);
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, focused]);

  const matchingHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history.slice(0, 6);
    return history.filter((item) => item.toLowerCase().includes(q)).slice(0, 5);
  }, [history, query]);

  const filteredSuggestions = useMemo(() => {
    const seen = new Set(matchingHistory.map((h) => h.toLowerCase()));
    return suggestions.filter((s) => !seen.has(s.toLowerCase())).slice(0, 7);
  }, [suggestions, matchingHistory]);

  const combinedItems = useMemo(
    () => [
      ...matchingHistory.map((text) => ({ text, kind: "history" as const })),
      ...filteredSuggestions.map((text) => ({ text, kind: "suggestion" as const })),
    ],
    [matchingHistory, filteredSuggestions],
  );

  useEffect(() => {
    setActiveIndex(-1);
  }, [query, focused]);

  const submitSearch = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setHistory((prev) => {
        const next = [trimmed, ...prev.filter((i) => i.toLowerCase() !== trimmed.toLowerCase())].slice(
          0,
          MAX_HISTORY_ITEMS,
        );
        saveSearchHistory(next);
        return next;
      });
      setQuery(trimmed);
      setSuggestions([]);
      setFocused(false);
      setActiveIndex(-1);
      setMobileSearchOpen(false);
      onSearch(trimmed);
    },
    [onSearch],
  );

  const removeHistoryItem = (item: string) => {
    setHistory((prev) => {
      const next = prev.filter((x) => x !== item);
      saveSearchHistory(next);
      return next;
    });
  };

  const clearHistory = () => {
    setHistory([]);
    saveSearchHistory([]);
  };

  const toggleThemeMode = () => {
    setMode(isDark ? "light" : "dark");
  };

  const [pwaInstallable, setPwaInstallable] = useState(() => canInstallPwa());
  useEffect(() => subscribePwaInstall(() => setPwaInstallable(canInstallPwa())), []);

  const showDropdown = focused && combinedItems.length > 0;
  const savedAccounts = accounts.length > 0 ? accounts : account ? [account] : [];

  return (
    <AppBar
      position="sticky"
      elevation={0}
      color="transparent"
      className={`topbar ${elevated ? "topbar-scrolled" : ""}`}
      data-tauri-drag-region
      onMouseDown={handleWindowDragMouseDown}
      onDoubleClick={handleWindowDragDoubleClick}
      sx={(t) => ({
        top: 0,
        bgcolor: elevated ? "rgba(22, 22, 22, 0.84)" : "background.default",
        borderBottom: 1,
        borderColor: elevated ? "divider" : "transparent",
        color: "text.primary",
        zIndex: t.zIndex.appBar,
        flexShrink: 0,
        boxShadow: elevated ? "0 6px 20px rgba(0, 0, 0, 0.34)" : "none",
        backdropFilter: elevated ? "saturate(160%) blur(16px)" : "none",
        WebkitBackdropFilter: elevated ? "saturate(160%) blur(16px)" : "none",
        transition: "background-color 180ms ease, border-color 180ms ease, box-shadow 180ms ease",
        ...t.applyStyles("light", {
          bgcolor: elevated ? "rgba(255, 255, 255, 0.86)" : "background.default",
          boxShadow: elevated ? "0 4px 16px rgba(15, 15, 15, 0.08)" : "none",
        }),
      })}
    >
      <Toolbar
        variant="dense"
        sx={{
          minHeight: 56,
          px: { xs: 1.5, md: 3 },
          gap: { xs: 0.75, md: 2 },
          justifyContent: "space-between",
        }}
      >
        {/* Left: mobile menu + brand */}
        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", display: { xs: "flex", md: "none" } }}>
          <IconButton onClick={onOpenMobileMenu} aria-label="Open menu and subscriptions" size="small">
            <MenuIcon fontSize="small" />
          </IconButton>

          {mobileSearchOpen ? (
            <IconButton onClick={() => setMobileSearchOpen(false)} aria-label="Close search" size="small">
              <ArrowBackIcon fontSize="small" />
            </IconButton>
          ) : (
            <Button
              color="inherit"
              onClick={onGoHome}
              aria-label="yt-rust Home"
              sx={{ minWidth: 0, px: 0.5, gap: 0.75 }}
            >
              <Box
                sx={{
                  width: 24,
                  height: 17,
                  borderRadius: 1,
                  bgcolor: "primary.main",
                  color: "primary.contrastText",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <PlayArrowIcon sx={{ fontSize: 14 }} />
              </Box>
              <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700 }}>
                yt-rust
              </Typography>
            </Button>
          )}
        </Stack>

        {/* Center: Search bar + live suggestions */}
        <Box
          className="search-container"
          sx={{
            position: "relative",
            flex: 1,
            maxWidth: 620,
            display: { xs: mobileSearchOpen ? "block" : "none", md: "block" },
          }}
        >
          <Paper
            component="form"
            variant="outlined"
            onSubmit={(e) => {
              e.preventDefault();
              const picked = activeIndex >= 0 ? combinedItems[activeIndex]?.text : null;
              submitSearch(picked ?? query);
            }}
            sx={(t) => ({
              display: "flex",
              alignItems: "center",
              height: 38,
              px: 1.25,
              gap: 0.75,
              borderRadius: 99,
              bgcolor: elevated ? "background.default" : "background.paper",
              borderColor: focused ? "rgba(255, 255, 255, 0.42)" : "divider",
              boxShadow: focused ? "0 0 0 3px rgba(255, 255, 255, 0.07)" : "none",
              transition: "border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease",
              "&:hover": {
                borderColor: focused
                  ? "rgba(255, 255, 255, 0.42)"
                  : "rgba(255, 255, 255, 0.24)",
              },
              ...t.applyStyles("light", {
                bgcolor: elevated
                  ? focused
                    ? "#ffffff"
                    : "background.default"
                  : "background.paper",
                borderColor: focused ? "rgba(15, 15, 15, 0.42)" : "divider",
                boxShadow: focused ? "0 0 0 3px rgba(15, 15, 15, 0.06)" : "none",
                "&:hover": {
                  borderColor: focused
                    ? "rgba(15, 15, 15, 0.42)"
                    : "rgba(0, 0, 0, 0.24)",
                },
              }),
            })}
          >
            <SearchIcon sx={{ fontSize: 18, color: "text.secondary", flexShrink: 0 }} />
            <InputBase
              inputRef={searchInputRef}
              placeholder="Search YouTube..."
              value={query}
              fullWidth
              inputProps={{
                autoComplete: "off",
                autoCorrect: "off",
                autoCapitalize: "off",
                spellCheck: false,
                "aria-label": "Search YouTube",
              }}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => window.setTimeout(() => setFocused(false), 160)}
              onKeyDown={(e) => {
                if (!showDropdown) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActiveIndex((prev) => (prev + 1) % combinedItems.length);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActiveIndex((prev) => (prev <= 0 ? combinedItems.length - 1 : prev - 1));
                } else if (e.key === "Escape") {
                  setFocused(false);
                  setActiveIndex(-1);
                }
              }}
              sx={{ fontSize: 14 }}
            />
            {query && (
              <IconButton
                size="small"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setQuery("");
                  setSuggestions([]);
                }}
                aria-label="Clear search"
                sx={{ p: 0.35 }}
              >
                <CloseIcon sx={{ fontSize: 15 }} />
              </IconButton>
            )}
            <Chip
              label="⌘K"
              size="small"
              onClick={onOpenPalette}
              title="Open Command Palette (Cmd+K)"
              sx={{
                display: { xs: "none", sm: "inline-flex" },
                height: 22,
                fontSize: 11,
                borderRadius: 1.5,
                cursor: "pointer",
              }}
            />
          </Paper>

          {showDropdown && (
            <Paper
              className="suggestions-dropdown"
              role="listbox"
              aria-label="Search suggestions"
              elevation={8}
              sx={{
                position: "absolute",
                top: "calc(100% + 6px)",
                left: 0,
                right: 0,
                zIndex: (t) => t.zIndex.modal,
                border: 1,
                borderColor: "divider",
                borderRadius: 3,
                overflow: "hidden",
                maxHeight: 400,
                overflowY: "auto",
                py: 0.75,
                bgcolor: "background.paper",
              }}
            >
              {matchingHistory.length > 0 && (
                <>
                  <Stack
                    direction="row"
                    sx={{ alignItems: "center", justifyContent: "space-between", px: 1.75, py: 0.5 }}
                  >
                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                      Recent searches
                    </Typography>
                    <Button
                      size="small"
                      sx={{ minWidth: 0, py: 0, px: 0.75, fontSize: 11.5 }}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        clearHistory();
                      }}
                    >
                      Clear
                    </Button>
                  </Stack>
                  {matchingHistory.map((item, idx) => (
                    <Stack
                      key={`h-${item}`}
                      direction="row"
                      role="option"
                      aria-selected={activeIndex === idx}
                      sx={{
                        alignItems: "center",
                        px: 0.75,
                        bgcolor: activeIndex === idx ? "action.hover" : "transparent",
                        "&:hover": { bgcolor: "action.hover" },
                      }}
                    >
                      <Button
                        fullWidth
                        color="inherit"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          submitSearch(item);
                        }}
                        startIcon={<AccessTimeIcon sx={{ fontSize: 16, color: "text.secondary" }} />}
                        sx={{ justifyContent: "flex-start", fontWeight: 400, py: 0.65, px: 1 }}
                      >
                        <Typography variant="body2" noWrap>
                          {item}
                        </Typography>
                      </Button>
                      <IconButton
                        size="small"
                        title="Remove from search history"
                        aria-label={`Remove ${item}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          removeHistoryItem(item);
                        }}
                      >
                        <CloseIcon sx={{ fontSize: 14 }} />
                      </IconButton>
                    </Stack>
                  ))}
                </>
              )}

              {filteredSuggestions.length > 0 && (
                <>
                  {matchingHistory.length > 0 && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ fontWeight: 600, px: 1.75, pt: 1, pb: 0.5, display: "block" }}
                    >
                      Suggestions
                    </Typography>
                  )}
                  {filteredSuggestions.map((s, idx) => {
                    const combinedIdx = matchingHistory.length + idx;
                    return (
                      <Box
                        key={`s-${s}`}
                        role="option"
                        aria-selected={activeIndex === combinedIdx}
                        sx={{
                          px: 0.75,
                          bgcolor: activeIndex === combinedIdx ? "action.hover" : "transparent",
                          "&:hover": { bgcolor: "action.hover" },
                        }}
                      >
                        <Button
                          fullWidth
                          color="inherit"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            submitSearch(s);
                          }}
                          startIcon={<SearchIcon sx={{ fontSize: 16, color: "text.secondary" }} />}
                          sx={{ justifyContent: "flex-start", fontWeight: 400, py: 0.65, px: 1 }}
                        >
                          <Typography variant="body2" noWrap>
                            {s}
                          </Typography>
                        </Button>
                      </Box>
                    );
                  })}
                </>
              )}
            </Paper>
          )}
        </Box>

        {/* Right: Actions */}
        <Stack
          direction="row"
          spacing={0.75}
          sx={{ alignItems: "center", display: { xs: mobileSearchOpen ? "none" : "flex", md: "flex" } }}
        >
          <IconButton
            size="small"
            onClick={() => setMobileSearchOpen(true)}
            aria-label="Search YouTube"
            sx={{ display: { xs: "inline-flex", md: "none" } }}
          >
            <SearchIcon fontSize="small" />
          </IconButton>

          <Tooltip title={isDark ? "Switch to Light mode" : "Switch to Dark mode"}>
            <IconButton
              size="small"
              onClick={toggleThemeMode}
              aria-label={isDark ? "Switch to Light mode" : "Switch to Dark mode"}
            >
              {isDark ? (
                <LightModeOutlinedIcon fontSize="small" />
              ) : (
                <DarkModeOutlinedIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>

          {pwaInstallable && (
            <Tooltip title="Install yt-rust app">
              <IconButton
                size="small"
                color="primary"
                onClick={() => void promptPwaInstall()}
                aria-label="Install yt-rust app"
              >
                <InstallDesktopOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          {account ? (
            <>
              <Button
                className="account-pill"
                variant="outlined"
                color="inherit"
                size="small"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                onClick={(e) => setAccountAnchorEl(e.currentTarget)}
                title="Switch account or manage profile"
                endIcon={<ExpandMoreIcon sx={{ fontSize: 16 }} />}
                sx={{
                  borderRadius: 99,
                  borderColor: "divider",
                  pl: 0.6,
                  pr: 1,
                  py: 0.35,
                  gap: 0.75,
                  minWidth: 0,
                  maxWidth: 260,
                }}
              >
                <Avatar
                  src={account.avatarUrl ?? undefined}
                  alt={account.displayName}
                  sx={{ width: 24, height: 24, fontSize: 12 }}
                >
                  <PersonIcon sx={{ fontSize: 15 }} />
                </Avatar>
                <Typography
                  variant="body2"
                  noWrap
                  sx={{ fontWeight: 600, display: { xs: "none", sm: "inline" }, maxWidth: 120 }}
                >
                  {account.displayName}
                </Typography>
                {account.isLocal && (
                  <Chip
                    size="small"
                    label="Local"
                    sx={{
                      display: { xs: "none", sm: "inline-flex" },
                      height: 18,
                      fontSize: 10,
                      "& .MuiChip-label": { px: 0.6 },
                    }}
                  />
                )}
                {account.isPremium && (
                  <Chip
                    size="small"
                    color="warning"
                    icon={<WorkspacePremiumIcon sx={{ fontSize: 12 }} />}
                    label="Premium"
                    sx={{
                      display: { xs: "none", lg: "inline-flex" },
                      height: 18,
                      fontSize: 10,
                      "& .MuiChip-label": { px: 0.6 },
                    }}
                  />
                )}
                {savedAccounts.length > 1 && (
                  <Chip
                    size="small"
                    label={savedAccounts.length}
                    sx={{ height: 18, fontSize: 10, minWidth: 18, "& .MuiChip-label": { px: 0.6 } }}
                  />
                )}
              </Button>

              <Menu
                anchorEl={accountAnchorEl}
                open={accountMenuOpen}
                onClose={() => setAccountAnchorEl(null)}
                slotProps={{ paper: { sx: { width: 280, mt: 0.75 } } }}
              >
                <Box sx={{ px: 2, py: 0.75 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                    Accounts ({savedAccounts.length})
                  </Typography>
                </Box>

                {savedAccounts.map((acc) => {
                  const isActive = acc.id === account.id;
                  return (
                    <MenuItem
                      key={acc.id}
                      selected={isActive}
                      onClick={() => {
                        setAccountAnchorEl(null);
                        if (!isActive) onSwitchAccount(acc.id);
                      }}
                      sx={{ gap: 1, pr: savedAccounts.length > 1 ? 0.5 : 2 }}
                    >
                      <Avatar
                        src={acc.avatarUrl ?? undefined}
                        alt={acc.displayName}
                        sx={{ width: 28, height: 28 }}
                      >
                        <PersonIcon sx={{ fontSize: 16 }} />
                      </Avatar>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                          <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                            {acc.displayName}
                          </Typography>
                          {acc.isLocal && (
                            <Chip
                              size="small"
                              label="Local"
                              sx={{ height: 16, fontSize: 9.5, "& .MuiChip-label": { px: 0.5 } }}
                            />
                          )}
                          {acc.isPremium && (
                            <WorkspacePremiumIcon sx={{ fontSize: 14, color: "warning.main" }} />
                          )}
                        </Stack>
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
                          {acc.handle ?? acc.id}
                        </Typography>
                      </Box>
                      {isActive && <CheckIcon fontSize="small" color="success" />}
                      {savedAccounts.length > 1 && (
                        <IconButton
                          size="small"
                          title={`Remove ${acc.displayName}`}
                          aria-label={`Remove ${acc.displayName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setAccountAnchorEl(null);
                            onRemoveAccount(acc.id);
                          }}
                        >
                          <DeleteOutlinedIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                    </MenuItem>
                  );
                })}

                <Divider sx={{ my: 0.5 }} />

                <MenuItem
                  onClick={() => {
                    setAccountAnchorEl(null);
                    onCreateLocalAccount();
                  }}
                >
                  <ListItemIcon>
                    <PersonAddOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Create local account</ListItemText>
                </MenuItem>

                <MenuItem
                  onClick={() => {
                    setAccountAnchorEl(null);
                    onAddAccount();
                  }}
                >
                  <ListItemIcon>
                    <PersonAddOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Add Google account</ListItemText>
                </MenuItem>

                {!account.isLocal && (
                  <MenuItem
                    onClick={() => {
                      setAccountAnchorEl(null);
                      onRefreshAccount();
                    }}
                  >
                    <ListItemIcon>
                      <RefreshIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>Refresh profile &amp; Premium</ListItemText>
                  </MenuItem>
                )}

                <MenuItem
                  onClick={() => {
                    setAccountAnchorEl(null);
                    onSignOut();
                  }}
                  sx={{ color: "error.main" }}
                >
                  <ListItemIcon sx={{ color: "error.main" }}>
                    <LogoutIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Sign out of all accounts</ListItemText>
                </MenuItem>
              </Menu>
            </>
          ) : (
            <Button
              variant="outlined"
              color="inherit"
              size="small"
              onClick={onOpenSignIn}
              startIcon={<PersonIcon fontSize="small" />}
              sx={{ borderRadius: 99, borderColor: "divider" }}
            >
              Sign in
            </Button>
          )}

          {lockEnabled && onLockNow && (
            <Tooltip title="Lock yt-rust">
              <IconButton size="small" onClick={onLockNow} aria-label="Lock yt-rust">
                <LockOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          <Tooltip title="About & Build Info">
            <Button
              color="inherit"
              size="small"
              onClick={onOpenAbout}
              aria-label="About & Build Info"
              startIcon={<InfoOutlinedIcon fontSize="small" />}
              sx={{
                borderRadius: 99,
                minWidth: 0,
                px: 1,
                color: "text.secondary",
                fontSize: 12,
              }}
            >
              <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
                {appInfo ? `v${appInfo.version}` : "v0.9.1"}
              </Box>
            </Button>
          </Tooltip>
        </Stack>
      </Toolbar>
    </AppBar>
  );
}
