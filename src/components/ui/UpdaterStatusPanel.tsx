import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { checkUpdaterStatus } from "../../lib/ipc";
import type { UpdaterCheckHealth, UpdaterStatusReport } from "../../types/app";

interface UpdaterStatusPanelProps {
  autoRun?: boolean;
  compact?: boolean;
  triggerToken?: number;
}

function StatusIcon({ status, size = 14 }: { status: UpdaterCheckHealth; size?: number }) {
  if (status === "ok") return <CheckCircle2 size={size} className="updater-icon-ok" />;
  if (status === "warn") return <AlertTriangle size={size} className="updater-icon-warn" />;
  return <XCircle size={size} className="updater-icon-error" />;
}

function statusBadgeLabel(status: UpdaterCheckHealth): string {
  if (status === "ok") return "Working";
  if (status === "warn") return "Warning";
  return "Error";
}

function formatCheckedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function UpdaterStatusPanel({
  autoRun = false,
  compact = false,
  triggerToken = 0,
}: UpdaterStatusPanelProps) {
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<UpdaterStatusReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const result = await checkUpdaterStatus();
      setReport(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (autoRun) void runCheck();
  }, [autoRun, runCheck]);

  useEffect(() => {
    if (triggerToken > 0) void runCheck();
  }, [triggerToken, runCheck]);

  return (
    <div className={`updater-status-panel ${compact ? "updater-status-compact" : ""}`}>
      <div className="updater-status-header">
        <div className="updater-status-title-group">
          <Activity size={13} />
          <span className="updater-status-title">GitHub Auto-Updater Status</span>
          {report && !checking && (
            <span className={`updater-pill updater-pill-${report.overallStatus}`}>
              <StatusIcon status={report.overallStatus} size={11} />
              <span>{statusBadgeLabel(report.overallStatus)}</span>
            </span>
          )}
        </div>

        <div className="updater-status-actions">
          {report && (
            <a
              className="ghost-toolbar-btn updater-link-btn"
              href={report.githubRepoUrl}
              target="_blank"
              rel="noreferrer"
            >
              <span>Releases</span>
              <ExternalLink size={11} />
            </a>
          )}
          <button
            type="button"
            className="chip-button"
            onClick={() => void runCheck()}
            disabled={checking}
          >
            <RefreshCw size={12} className={checking ? "spin" : ""} />
            <span>{checking ? "Checking..." : report ? "Re-check Status" : "Check Status"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="updater-overall updater-overall-error">
          <XCircle size={14} className="updater-icon-error" />
          <span>Status check failed: {error}</span>
        </div>
      )}

      {!report && !error && !checking && (
        <p className="updater-empty-hint">
          Run a live check against the GitHub Releases API, <code>latest.json</code> manifest, and
          Tauri&apos;s signed updater plugin to verify whether auto-updates are working.
        </p>
      )}

      {report && (
        <>
          <div className={`updater-overall updater-overall-${report.overallStatus}`}>
            <StatusIcon status={report.overallStatus} size={14} />
            <span className="updater-overall-text">{report.summary}</span>
            <span className="updater-checked-time">Checked {formatCheckedAt(report.checkedAt)}</span>
          </div>

          <div className="updater-meta-grid mono">
            <div>
              <span>App</span>
              <strong>v{report.currentVersion}</strong>
            </div>
            <div>
              <span>Manifest</span>
              <strong>
                {report.latestManifestVersion ? `v${report.latestManifestVersion}` : "missing"}
              </strong>
            </div>
            <div>
              <span>GitHub Tag</span>
              <strong>{report.latestGithubTag ?? "none"}</strong>
            </div>
            <div>
              <span>Platform</span>
              <strong>{report.currentPlatformKey}</strong>
            </div>
          </div>

          <div className="updater-step-list">
            {report.steps.map((step) => (
              <div key={step.id} className={`updater-step-row updater-step-${step.status}`}>
                <div className="updater-step-head">
                  <div className="updater-step-label-wrap">
                    <StatusIcon status={step.status} size={13} />
                    <span className="updater-step-label">{step.label}</span>
                  </div>
                  <div className="updater-step-badges mono">
                    {step.httpStatus != null && (
                      <span className="updater-meta-badge">HTTP {step.httpStatus}</span>
                    )}
                    <span className="updater-meta-badge">{step.latencyMs} ms</span>
                  </div>
                </div>
                <div className="updater-step-summary">{step.summary}</div>
                {step.detail && <div className="updater-step-detail mono">{step.detail}</div>}
              </div>
            ))}
          </div>

          <div className="updater-endpoint-row mono">
            <span>Endpoint:</span>
            <code>{report.endpointUrl}</code>
          </div>
        </>
      )}
    </div>
  );
}
