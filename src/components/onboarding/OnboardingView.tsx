import { Lock, Play, ShieldCheck, UserPlus } from "lucide-react";
import type { AppInfo } from "../../types/app";

interface OnboardingViewProps {
  appInfo: AppInfo | null;
  signingIn: boolean;
  error: string | null;
  onSignIn: () => void;
  onCreateLocalAccount: () => void;
  onContinuePreview: () => void;
  onOpenAbout: () => void;
}

export function OnboardingView({
  appInfo,
  signingIn,
  error,
  onSignIn,
  onCreateLocalAccount,
  onContinuePreview,
  onOpenAbout,
}: OnboardingViewProps) {
  return (
    <div className="onboarding-shell">
      <div className="onboarding-card">
        <div className="onboarding-logo" aria-hidden="true">
          <Play size={22} fill="currentColor" strokeWidth={0} />
        </div>

        <h1>Welcome to yt-rust</h1>
        <p className="onboarding-subtitle">
          A blazingly fast desktop YouTube client built with Rust. Sign in once with Google to
          load your subscriptions, YouTube Premium quality, and synced watch history.
        </p>

        {error && <div className="onboarding-error">{error}</div>}

        <button
          className="google-btn"
          onClick={onSignIn}
          disabled={signingIn}
        >
          <span className="google-g" aria-hidden="true">
            G
          </span>
          <span>
            {signingIn ? "Waiting for Google Sign-In..." : "Continue with Google"}
          </span>
        </button>

        <button
          type="button"
          className="local-account-btn"
          onClick={onCreateLocalAccount}
          disabled={signingIn}
        >
          <UserPlus size={16} />
          <span>Create Local Account</span>
        </button>

        <button className="ghost-link-btn" onClick={onContinuePreview}>
          Explore dashboard without signing in
        </button>

        <div className="onboarding-privacy">
          <div className="privacy-row">
            <Lock size={13} />
            <span>Session stays private on your device (no password prompts)</span>
          </div>
          <div className="privacy-row">
            <ShieldCheck size={13} />
            <span>No API keys, no Google Cloud setup, no external servers</span>
          </div>
        </div>
      </div>

      <footer className="onboarding-footer">
        <button className="version-pill version-pill-inline" onClick={onOpenAbout}>
          <span className="status-dot" />
          <span>
            {appInfo ? `${appInfo.displayVersion} (${appInfo.gitSha})` : "v0.2.0"}
          </span>
        </button>
      </footer>
    </div>
  );
}
