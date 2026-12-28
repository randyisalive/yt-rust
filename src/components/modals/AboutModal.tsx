import { useEffect, useState } from "react";
import {
  ArrowDownCircle,
  CheckCircle2,
  Cpu,
  Database,
  FolderOpen,
  RefreshCw,
  X,
} from "lucide-react";
import { checkForUpdates, isTauriRuntime, ROADMAP_MILESTONES } from "../../lib/ipc";
import { UpdaterStatusPanel } from "../ui/UpdaterStatusPanel";
import type {
  AppInfo,
  CacheStats,
  DbHealth,
  UpdateCheckResult,
  UpdateProgress,
} from "../../types/app";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  appInfo: AppInfo | null;
  dbHealth: DbHealth | null;
  cacheStats: CacheStats | null;
  onOpenChangelog?: () => void;
  autoCheckToken?: number;
  availableUpdate?: UpdateCheckResult | null;
  installingUpdate?: boolean;
  updateProgress?: UpdateProgress | null;
  updateError?: string | null;
  onUpdateFound?: (info: UpdateCheckResult) => void;
  onInstallUpdate?: () => void;
}

export function AboutModal({
  open,
  onClose,
  appInfo,
  dbHealth,
  cacheStats,
  onOpenChangelog,
  autoCheckToken = 0,
  availableUpdate = null,
  installingUpdate = false,
  updateProgress = null,
  updateError = null,
  onUpdateFound,
  onInstallUpdate,
}: AboutModalProps) {
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(availableUpdate);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [statusTriggerToken, setStatusTriggerToken] = useState(0);

  useEffect(() => {
    if (availableUpdate) setUpdateInfo(availableUpdate);
  }, [availableUpdate]);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setCheckError(null);
    setStatusTriggerToken((n) => n + 1);
    try {
      const result = await checkForUpdates();
      setUpdateInfo(result);
      if (result.hasUpdate) onUpdateFound?.(result);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    if (!open || autoCheckToken === 0) return;
    void handleCheckUpdate();
  }, [open, autoCheckToken]);

  if (!open) return null;

  const runtimeLabel = isTauriRuntime() ? "Tauri v2 Native Desktop" : "Web Preview Mode";
  const canSelfUpdate = isTauriRuntime() && Boolean(onInstallUpdate);

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>About yt-rust</h2>
            <p className="muted-text">
              {appInfo?.displayVersion ?? "v0.8.14"} · {runtimeLabel}
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-section">
          <div className="update-row">
            <button
              className="chip-button"
              onClick={() => void handleCheckUpdate()}
              disabled={checkingUpdate || installingUpdate}
            >
              <RefreshCw size={13} className={checkingUpdate ? "spin" : ""} />
              <span>{checkingUpdate ? "Checking..." : "Check for Updates"}</span>
            </button>
            {canSelfUpdate && updateInfo?.hasUpdate && (
              <button
                className="primary-btn compact-btn"
                onClick={() => onInstallUpdate?.()}
                disabled={installingUpdate}
              >
                <ArrowDownCircle size={13} />
                <span>
                  {installingUpdate
                    ? updateProgress?.phase === "installing"
                      ? "Restarting..."
                      : `Downloading${updateProgress?.percent != null ? ` ${updateProgress.percent}%` : "..."}`
                    : `Install v${updateInfo.latestVersion} & Restart`}
                </span>
              </button>
            )}
            {onOpenChangelog && (
              <button
                className="ghost-toolbar-btn"
                onClick={() => {
                  onClose();
                  onOpenChangelog();
                }}
              >
                View Changelog
              </button>
            )}
            {updateInfo && !installingUpdate && (
              <span className="muted-text">
                {updateInfo.hasUpdate
                  ? `v${updateInfo.latestVersion} available!`
                  : `Up to date (v${updateInfo.currentVersion})`}
              </span>
            )}
          </div>

          {installingUpdate && (
            <div className="update-progress-track update-progress-modal">
              <div
                className="update-progress-fill"
                style={{ width: updateProgress?.percent != null ? `${updateProgress.percent}%` : "40%" }}
              />
            </div>
          )}

          {(updateError || checkError) && (
            <p className="update-error-text">{updateError ?? checkError}</p>
          )}

          {updateInfo?.hasUpdate && updateInfo.releaseNotes && (
            <pre className="update-notes-box">{updateInfo.releaseNotes}</pre>
          )}

          <UpdaterStatusPanel compact triggerToken={statusTriggerToken} />
        </div>

        <div className="modal-section">
          <h3>
            <Cpu size={14} /> Build Metadata
          </h3>
          <dl className="kv-grid">
            <dt>SemVer</dt>
            <dd>{appInfo?.version ?? "0.8.12"}</dd>
            <dt>Git Commit</dt>
            <dd className="mono">{appInfo?.gitSha ?? "dev"}</dd>
            <dt>Build Profile</dt>
            <dd>{appInfo?.buildProfile ?? "unknown"}</dd>
            <dt>Build Date</dt>
            <dd>{appInfo?.buildDate ?? "-"}</dd>
            <dt>Target</dt>
            <dd className="mono">{appInfo?.target ?? "-"}</dd>
          </dl>
        </div>

        <div className="modal-section">
          <h3>
            <Database size={14} /> Two-Tier Local Cache
          </h3>
          <dl className="kv-grid">
            <dt>L1 Memory (moka)</dt>
            <dd>
              {cacheStats
                ? `${cacheStats.feedEntries} feeds / ${cacheStats.playerEntries} players (${cacheStats.hitRatePercent}% hit)`
                : "Unavailable"}
            </dd>
            <dt>L2 Disk (SQLite)</dt>
            <dd>
              {dbHealth ? `${dbHealth.journalMode} · sync=${dbHealth.synchronousMode}` : "Unavailable"}
            </dd>
            <dt>Schema Version</dt>
            <dd>v{dbHealth?.schemaVersion ?? appInfo?.schemaVersion ?? 1}</dd>
            <dt>DB Health</dt>
            <dd className="status-inline">
              <CheckCircle2 size={13} className="text-green" />
              {dbHealth?.isHealthy ? "Healthy" : "Pending"}
            </dd>
          </dl>
        </div>

        <div className="modal-section">
          <h3>
            <FolderOpen size={14} /> Local Paths
          </h3>
          <div className="path-row">
            <span className="path-label">Data</span>
            <code className="path-value">{appInfo?.dataDir ?? "-"}</code>
          </div>
          <div className="path-row">
            <span className="path-label">Logs</span>
            <code className="path-value">{appInfo?.logDir ?? "-"}</code>
          </div>
        </div>

        <div className="modal-section">
          <h3>
            Roadmap Progress ({ROADMAP_MILESTONES.filter((m) => m.status === "done").length} /{" "}
            {ROADMAP_MILESTONES.length} Shipped)
          </h3>
          <div className="milestone-mini-list">
            {ROADMAP_MILESTONES.map((m) => (
              <div key={m.version} className="milestone-mini-row">
                <span className="mono version-chip">{m.version}</span>
                <span className="milestone-mini-title">{m.title}</span>
                <span className={`badge badge-${m.status}`}>
                  {m.status === "done"
                    ? "Done"
                    : m.status === "in_progress"
                      ? "Active"
                      : "Planned"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
