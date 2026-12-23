import { Crown, Info, LogOut, RefreshCw, Search, User } from "lucide-react";
import type { Account, AppInfo } from "../../types/app";

interface TopBarProps {
  appInfo: AppInfo | null;
  account: Account | null;
  onOpenAbout: () => void;
  onOpenSignIn: () => void;
  onSignOut: () => void;
  onRefreshAccount: () => void;
}

export function TopBar({
  appInfo,
  account,
  onOpenAbout,
  onOpenSignIn,
  onSignOut,
  onRefreshAccount,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="search-wrap" title="Instant search arrives in v0.7.0">
        <Search size={16} className="search-icon" />
        <input
          className="search-input"
          type="text"
          placeholder="Search YouTube (coming in v0.7.0)..."
          disabled
        />
        <kbd className="search-kbd">⌘K</kbd>
      </div>

      <div className="topbar-actions">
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
                Premium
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
            <span>Sign in with Google</span>
          </button>
        )}

        <button
          className="icon-button topbar-info-btn"
          onClick={onOpenAbout}
          title="About & Build Info"
          aria-label="About & Build Info"
        >
          <Info size={18} />
          <span className="topbar-ver">{appInfo ? `v${appInfo.version}` : "v0.2.0"}</span>
        </button>
      </div>
    </header>
  );
}
