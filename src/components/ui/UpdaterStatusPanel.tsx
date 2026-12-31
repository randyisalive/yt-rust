import { useCallback, useEffect, useState } from "react";
import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import ErrorOutlinedIcon from "@mui/icons-material/ErrorOutlined";
import MonitorHeartIcon from "@mui/icons-material/MonitorHeart";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import RefreshIcon from "@mui/icons-material/Refresh";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { checkUpdaterStatus } from "../../lib/ipc";
import { FONT_MONO } from "../../theme";
import type { UpdaterCheckHealth, UpdaterStatusReport } from "../../types/app";

interface UpdaterStatusPanelProps {
  autoRun?: boolean;
  compact?: boolean;
  triggerToken?: number;
}

function StatusIcon({ status, size = 16 }: { status: UpdaterCheckHealth; size?: number }) {
  if (status === "ok") return <CheckCircleOutlinedIcon sx={{ fontSize: size, color: "success.main" }} />;
  if (status === "warn") return <WarningAmberIcon sx={{ fontSize: size, color: "warning.main" }} />;
  return <ErrorOutlinedIcon sx={{ fontSize: size, color: "error.main" }} />;
}

function statusBadgeLabel(status: UpdaterCheckHealth): string {
  if (status === "ok") return "Working";
  if (status === "warn") return "Warning";
  return "Error";
}

function statusChipColor(status: UpdaterCheckHealth): "success" | "warning" | "error" {
  if (status === "ok") return "success";
  if (status === "warn") return "warning";
  return "error";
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
    <Paper
      variant="outlined"
      sx={{
        p: compact ? 1.5 : 2,
        bgcolor: "background.card",
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
      }}
    >
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <MonitorHeartIcon sx={{ fontSize: 16, color: "text.secondary" }} />
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            GitHub Auto-Updater Status
          </Typography>
          {report && !checking && (
            <Chip
              size="small"
              color={statusChipColor(report.overallStatus)}
              variant="outlined"
              icon={<StatusIcon status={report.overallStatus} size={13} />}
              label={statusBadgeLabel(report.overallStatus)}
              sx={{ height: 22 }}
            />
          )}
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          {report && (
            <Button
              size="small"
              variant="text"
              color="inherit"
              href={report.githubRepoUrl}
              target="_blank"
              rel="noreferrer"
              endIcon={<OpenInNewIcon sx={{ fontSize: 13 }} />}
            >
              Releases
            </Button>
          )}
          <Button
            size="small"
            variant="outlined"
            onClick={() => void runCheck()}
            disabled={checking}
            startIcon={
              checking ? <CircularProgress size={13} color="inherit" /> : <RefreshIcon fontSize="small" />
            }
          >
            {checking ? "Checking..." : report ? "Re-check Status" : "Check Status"}
          </Button>
        </Stack>
      </Stack>

      {error && <Alert severity="error">Status check failed: {error}</Alert>}

      {!report && !error && !checking && (
        <Typography variant="body2" color="text.secondary">
          Run a live check against the GitHub Releases API, <code>latest.json</code> manifest, and
          Tauri&apos;s signed updater plugin to verify whether auto-updates are working.
        </Typography>
      )}

      {report && (
        <>
          <Alert
            severity={statusChipColor(report.overallStatus)}
            icon={<StatusIcon status={report.overallStatus} size={18} />}
            sx={{ py: 0.5 }}
          >
            <Stack
              direction="row"
              sx={{
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 1,
                width: "100%",
              }}
            >
              <Typography variant="body2">{report.summary}</Typography>
              <Typography variant="caption" color="text.secondary">
                Checked {formatCheckedAt(report.checkedAt)}
              </Typography>
            </Stack>
          </Alert>

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
              gap: 1,
              fontFamily: FONT_MONO,
            }}
          >
            {[
              { label: "App", value: `v${report.currentVersion}` },
              {
                label: "Manifest",
                value: report.latestManifestVersion ? `v${report.latestManifestVersion}` : "missing",
              },
              { label: "GitHub Tag", value: report.latestGithubTag ?? "none" },
              { label: "Platform", value: report.currentPlatformKey },
            ].map((meta) => (
              <Paper
                key={meta.label}
                variant="outlined"
                sx={{ p: 1, bgcolor: "background.default", display: "flex", flexDirection: "column" }}
              >
                <Typography variant="caption" color="text.secondary">
                  {meta.label}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, fontFamily: FONT_MONO }}>
                  {meta.value}
                </Typography>
              </Paper>
            ))}
          </Box>

          <Stack spacing={1}>
            {report.steps.map((step) => (
              <Paper
                key={step.id}
                variant="outlined"
                sx={{ p: 1.25, bgcolor: "background.default" }}
              >
                <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", gap: 1 }}>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                    <StatusIcon status={step.status} size={15} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {step.label}
                    </Typography>
                  </Stack>
                  <Stack direction="row" spacing={0.5}>
                    {step.httpStatus != null && (
                      <Chip
                        size="small"
                        label={`HTTP ${step.httpStatus}`}
                        sx={{ height: 20, fontSize: 11, fontFamily: FONT_MONO }}
                      />
                    )}
                    <Chip
                      size="small"
                      label={`${step.latencyMs} ms`}
                      sx={{ height: 20, fontSize: 11, fontFamily: FONT_MONO }}
                    />
                  </Stack>
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  {step.summary}
                </Typography>
                {step.detail && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block", mt: 0.5, fontFamily: FONT_MONO, wordBreak: "break-word" }}
                  >
                    {step.detail}
                  </Typography>
                )}
              </Paper>
            ))}
          </Stack>

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ fontFamily: FONT_MONO, wordBreak: "break-all" }}
          >
            Endpoint: {report.endpointUrl}
          </Typography>
        </>
      )}
    </Paper>
  );
}
