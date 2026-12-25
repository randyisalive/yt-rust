import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Clock,
  Crown,
  Info,
  LayoutGrid,
  LogOut,
  Menu,
  Play,
  RefreshCw,
  Search,
  Trash2,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { getSearchSuggestions } from "../../lib/ipc";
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
  onToggleSidebar: () => void;
  sidebarLocked?: boolean;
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
}

export function TopBar({
  appInfo,
  account,
  accounts,
  onToggleSidebar,
  sidebarLocked = false,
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
}: TopBarProps) {
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState<string[]>(() => loadSearchHistory());
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!mobileSearchOpen) return;
    const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [mobileSearchOpen]);

  // Close account switcher dropdown on outside click / Escape.
  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountMenuOpen]);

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

  const showDropdown = focused && combinedItems.length > 0;
  const savedAccounts = accounts.length > 0 ? accounts : account ? [account] : [];

  return (
    <header
      className={`topbar ${mobileSearchOpen ? "topbar-mobile-search" : ""}`}
      data-tauri-drag-region
      onMouseDown={handleWindowDragMouseDown}
      onDoubleClick={handleWindowDragDoubleClick}
    >
      <div className="topbar-left">
        <button
          type="button"
          className="icon-button topbar-menu-btn desktop-only-btn"
          hidden={sidebarLocked}
          onClick={onToggleSidebar}
          aria-label="Toggle sidebar"
          title="Toggle sidebar"
        >
          <Menu size={20} strokeWidth={1.9} />
        </button>

        <button
          type="button"
          className="icon-button mobile-only-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open menu and subscriptions"
        >
          <Menu size={20} strokeWidth={1.9} />
        </button>

        {mobileSearchOpen ? (
          <button
            type="button"
            className="icon-button mobile-only-btn"
            onClick={() => setMobileSearchOpen(false)}
            aria-label="Close search"
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <button
            type="button"
            className="brand-button topbar-brand-btn"
            onClick={onGoHome}
            aria-label="yt-rust Home"
            title="yt-rust Home"
          >
            <span className="brand-logo" aria-hidden="true">
              <Play size={13} fill="currentColor" strokeWidth={0} />
            </span>
            <span className="brand-name">yt-rust</span>
          </button>
        )}
      </div>

      <div className="search-container">
        <form
          className="search-wrap"
          onSubmit={(e) => {
            e.preventDefault();
            const picked = activeIndex >= 0 ? combinedItems[activeIndex]?.text : null;
            submitSearch(picked ?? query);
          }}
        >
          <input
            ref={searchInputRef}
            className="search-input"
            type="text"
            placeholder="Search ( / )"
            aria-label="Search YouTube"
            aria-keyshortcuts="/"
            value={query}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => window.setTimeout(() => setFocused(false), 160)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setFocused(false);
                setActiveIndex(-1);
                searchInputRef.current?.blur();
                return;
              }
              if (!showDropdown) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((prev) => (prev + 1) % combinedItems.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((prev) => (prev <= 0 ? combinedItems.length - 1 : prev - 1));
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-button-xs"
              onMouseDown={(e) => {
                e.preventDefault();
                setQuery("");
                setSuggestions([]);
              }}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
          <button
            type="submit"
            className="search-submit-btn"
            aria-label="Search"
            title="Search"
          >
            <Search size={16} strokeWidth={2} />
          </button>
        </form>

        {showDropdown && (
          <div className="suggestions-dropdown" role="listbox" aria-label="Search suggestions">
            {matchingHistory.length > 0 && (
              <>
                <div className="suggestions-section-header">
                  <span>Recent searches</span>
                  <button
                    type="button"
                    className="suggestions-clear-btn"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      clearHistory();
                    }}
                  >
                    Clear
                  </button>
                </div>
                {matchingHistory.map((item, idx) => (
                  <div
                    key={`h-${item}`}
                    className={`suggestion-item ${activeIndex === idx ? "suggestion-item-active" : ""}`}
                    role="option"
                    aria-selected={activeIndex === idx}
                  >
                    <button
                      type="button"
                      className="suggestion-main-btn"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        submitSearch(item);
                      }}
                    >
                      <Clock size={13} className="search-icon" />
                      <span>{item}</span>
                    </button>
                    <button
                      type="button"
                      className="suggestion-remove-btn"
                      title="Remove from search history"
                      aria-label={`Remove ${item}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        removeHistoryItem(item);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </>
            )}

            {filteredSuggestions.length > 0 && (
              <>
                {matchingHistory.length > 0 && (
                  <div className="suggestions-section-header">
                    <span>Suggestions</span>
                  </div>
                )}
                {filteredSuggestions.map((s, idx) => {
                  const combinedIdx = matchingHistory.length + idx;
                  return (
                    <div
                      key={`s-${s}`}
                      className={`suggestion-item ${activeIndex === combinedIdx ? "suggestion-item-active" : ""}`}
                      role="option"
                      aria-selected={activeIndex === combinedIdx}
                    >
                      <button
                        type="button"
                        className="suggestion-main-btn"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          submitSearch(s);
                        }}
                      >
                        <Search size={13} className="search-icon" />
                        <span>{s}</span>
                      </button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className="topbar-circle-btn mobile-search-trigger"
          onClick={() => setMobileSearchOpen(true)}
          aria-label="Search YouTube"
        >
          <Search size={18} />
        </button>

        <button
          type="button"
          className="topbar-circle-btn desktop-only-btn"
          onClick={onOpenPalette}
          title="Quick jump & commands (⌘K)"
          aria-label="Open Command Palette"
        >
          <LayoutGrid size={17} strokeWidth={1.85} />
        </button>

        {account ? (
          <div className="account-switcher-wrap" ref={accountMenuRef}>
            <button
              type="button"
              className={`topbar-avatar-btn ${account.isPremium ? "topbar-avatar-premium" : ""}`}
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              onClick={() => setAccountMenuOpen((v) => !v)}
              title={`${account.displayName} — Switch account or manage profile`}
            >
              {account.avatarUrl ? (
                <img
                  className="topbar-avatar-img"
                  src={account.avatarUrl}
                  alt={account.displayName}
                  decoding="async"
                />
              ) : (
                <span className="topbar-avatar-img topbar-avatar-fallback">
                  {account.displayName ? (
                    account.displayName.slice(0, 1).toUpperCase()
                  ) : (
                    <User size={16} />
                  )}
                </span>
              )}
              {account.isLocal && (
                <span className="topbar-avatar-dot topbar-avatar-dot-blue" aria-hidden="true" />
              )}
              {account.isPremium && !account.isLocal && (
                <span className="topbar-avatar-dot topbar-avatar-dot-red" aria-hidden="true" />
              )}
            </button>

            {accountMenuOpen && (
              <div className="account-dropdown" role="menu" aria-label="Accounts">
                <div className="account-dropdown-header">
                  <span>Accounts ({savedAccounts.length})</span>
                  <span className="account-dropdown-ver">
                    {appInfo ? `v${appInfo.version}` : "v0.8.12"}
                  </span>
                </div>

                <div className="account-dropdown-list">
                  {savedAccounts.map((acc) => {
                    const isActive = acc.id === account.id;
                    return (
                      <div
                        key={acc.id}
                        className={`account-dropdown-item ${isActive ? "account-dropdown-item-active" : ""}`}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          className="account-dropdown-main"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            if (!isActive) onSwitchAccount(acc.id);
                          }}
                        >
                          {acc.avatarUrl ? (
                            <img src={acc.avatarUrl} alt={acc.displayName} className="account-avatar" />
                          ) : (
                            <span className="account-avatar account-avatar-fallback">
                              <User size={13} />
                            </span>
                          )}
                          <span className="account-dropdown-meta">
                            <span className="account-dropdown-name">
                              {acc.displayName}
                              {acc.isLocal && <span className="local-badge">Local</span>}
                              {acc.isPremium && (
                                <Crown size={11} className="account-premium-inline" />
                              )}
                            </span>
                            <span className="account-dropdown-handle">{acc.handle ?? acc.id}</span>
                          </span>
                          {isActive && <Check size={14} className="text-green" />}
                        </button>
                        {savedAccounts.length > 1 && (
                          <button
                            type="button"
                            className="suggestion-remove-btn"
                            title={`Remove ${acc.displayName}`}
                            aria-label={`Remove ${acc.displayName}`}
                            onClick={() => {
                              setAccountMenuOpen(false);
                              onRemoveAccount(acc.id);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="account-dropdown-divider" />

                <button
                  type="button"
                  role="menuitem"
                  className="video-action-item"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onCreateLocalAccount();
                  }}
                >
                  <UserPlus size={14} />
                  <span>Create local account</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="video-action-item"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onAddAccount();
                  }}
                >
                  <UserPlus size={14} />
                  <span>Add Google account</span>
                </button>
                {!account.isLocal && (
                  <button
                    type="button"
                    role="menuitem"
                    className="video-action-item"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onRefreshAccount();
                    }}
                  >
                    <RefreshCw size={14} />
                    <span>Refresh profile &amp; Premium</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="video-action-item"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onOpenAbout();
                  }}
                >
                  <Info size={14} />
                  <span>About &amp; Build Info</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="video-action-item video-action-danger"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onSignOut();
                  }}
                >
                  <LogOut size={14} />
                  <span>Sign out of all accounts</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <button type="button" className="topbar-signin-btn" onClick={onOpenSignIn}>
            <User size={14} />
            <span className="signin-btn-label">Sign in</span>
          </button>
        )}
      </div>
    </header>
  );
}
