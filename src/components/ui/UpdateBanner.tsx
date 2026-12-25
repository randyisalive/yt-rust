import { ArrowDownCircle, Loader2, X } from "lucide-react";
import type { UpdateCheckResult, UpdateProgress } from "../../types/app";

interface UpdateBannerProps {
  update: UpdateCheckResult;
  installing: boolean;
  progress: UpdateProgress | null;
  error: string | null;
  onInstall: () => void;
  onOpenDetails: () => void;
  onDismiss: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateBanner({
  update,
  installing,
  progress,
  error,
  onInstall,
  onOpenDetails,
  onDismiss,
}: UpdateBannerProps) {
  const pct = progress?.percent ?? null;
  const label = installing
    ? progress?.phase === "installing"
      ? `Installing v${update.latestVersion} and restarting…`
      : progress?.total
        ? `Downloading v${update.latestVersion}… ${formatMb(progress.downloaded)} / ${formatMb(progress.total)}`
        : `Downloading v${update.latestVersion}…`
    : `yt-rust v${update.latestVersion} is ready (you have v${update.currentVersion})`;

  return (
    <div className="update-banner" role="status">
      <div className="update-banner-main">
        {installing ? (
          <Loader2 size={15} className="spin update-banner-icon" />
        ) : (
          <ArrowDownCircle size={15} className="update-banner-icon" />
        )}
        <span className="update-banner-text">{label}</span>
        {error && <span className="update-error-text">{error}</span>}
      </div>

      <div className="update-banner-actions">
        {!installing && (
          <>
            <button type="button" className="ghost-toolbar-btn" onClick={onOpenDetails}>
              Notes
            </button>
            <button type="button" className="primary-btn compact-btn" onClick={onInstall}>
              Update &amp; Restart
            </button>
            <button
              type="button"
              className="icon-button-xs"
              onClick={onDismiss}
              aria-label="Dismiss update notification"
              title="Dismiss"
            >
              <X size={14} />
            </button>
          </>
        )}
      </div>

      {installing && (
        <div className="update-progress-track">
          <div
            className="update-progress-fill"
            style={{ width: pct !== null ? `${pct}%` : "40%" }}
          />
        </div>
      )}
    </div>
  );
}
