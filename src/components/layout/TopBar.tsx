import { useEffect, useState } from "react";
import { ArrowLeft, Crown, Info, LogOut, Menu, RefreshCw, Search, User } from "lucide-react";
import { getSearchSuggestions } from "../../lib/ipc";
import { handleWindowDragDoubleClick, handleWindowDragMouseDown } from "../../lib/windowDrag";
import type { Account, AppInfo } from "../../types/app";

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
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (!q || !focused) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void getSearchSuggestions(q).then(setSuggestions).catch(() => setSuggestions([]));
    }, 160);
    return () => window.clearTimeout(timer);
  }, [query, focused]);

  const submitSearch = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setQuery(trimmed);
    setSuggestions([]);
    setFocused(false);
    setMobileSearchOpen(false);
    onSearch(trimmed);
  };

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
            submitSearch(query);
          }}
        >
          <Search size={16} className="search-icon" />
          <input
            className="search-input"
            type="text"
            placeholder="Search YouTube..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => window.setTimeout(() => setFocused(false), 140)}
          />
          <button
            type="button"
            className="search-kbd"
            onClick={onOpenPalette}
            title="Open Command Palette (Cmd+K)"
          >
            ⌘K
          </button>
        </form>

        {focused && suggestions.length > 0 && (
          <div className="suggestions-dropdown">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                className="suggestion-item"
                onMouseDown={() => submitSearch(s)}
              >
                <Search size={13} className="search-icon" />
                <span>{s}</span>
              </button>
            ))}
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
              <img className="account-avatar" src={account.avatarUrl} alt={account.displayName} />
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
          <span className="topbar-ver">{appInfo ? `v${appInfo.version}` : "v1.1.0"}</span>
        </button>
      </div>
    </header>
  );
}
