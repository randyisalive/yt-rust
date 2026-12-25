import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Clock,
  Crown,
  Info,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  User,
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
  onOpenMobileMenu: () => void;
  onOpenAbout: () => void;
  onOpenSignIn: () => void;
  onSignOut: () => void;
  onRefreshAccount: () => void;
  onSearch: (query: string) => void;
  onOpenPalette: () => void;
}

export function TopBar({
  appInfo,
  account,
  onOpenMobileMenu,
  onOpenAbout,
  onOpenSignIn,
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
          className="icon-button mobile-only-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open menu and subscriptions"
        >
          <Menu size={19} />
        </button>

        {mobileSearchOpen && (
          <button
            type="button"
            className="icon-button mobile-only-btn"
            onClick={() => setMobileSearchOpen(false)}
            aria-label="Close search"
          >
            <ArrowLeft size={18} />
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
          <Search size={16} className="search-icon" />
          <input
            className="search-input"
            type="text"
            placeholder="Search YouTube..."
            value={query}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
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
            type="button"
            className="search-kbd"
            onClick={onOpenPalette}
            title="Open Command Palette (Cmd+K)"
          >
            ⌘K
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
          className="icon-button mobile-search-trigger"
          onClick={() => setMobileSearchOpen(true)}
          aria-label="Search YouTube"
        >
          <Search size={18} />
        </button>

        {account ? (
          <div className="account-pill">
            {account.avatarUrl ? (
              <img
                className="account-avatar"
                src={account.avatarUrl}
                alt={account.displayName}
                decoding="async"
              />
            ) : (
              <span className="account-avatar account-avatar-fallback">
                <User size={13} />
              </span>
            )}
            <span className="account-name">{account.displayName}</span>
            {account.isPremium && (
              <span className="premium-badge" title="YouTube Premium detected">
                <Crown size={11} />
                <span className="premium-badge-text">Premium</span>
              </span>
            )}
            <button
              className="icon-button-xs"
              onClick={onRefreshAccount}
              title="Refresh account & Premium status"
              aria-label="Refresh account"
            >
              <RefreshCw size={13} />
            </button>
            <button
              className="icon-button-xs"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={13} />
            </button>
          </div>
        ) : (
          <button className="chip-button" onClick={onOpenSignIn}>
            <User size={14} />
            <span className="signin-btn-label">Sign in</span>
          </button>
        )}

        <button
          className="icon-button topbar-info-btn"
          onClick={onOpenAbout}
          title="About & Build Info"
          aria-label="About & Build Info"
        >
          <Info size={18} />
          <span className="topbar-ver">{appInfo ? `v${appInfo.version}` : "v0.8.10"}</span>
        </button>
      </div>
    </header>
  );
}
