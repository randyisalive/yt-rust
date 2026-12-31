import { useCallback, useEffect, useMemo, useState } from "react";
import PieChartIcon from "@mui/icons-material/PieChart";
import RefreshIcon from "@mui/icons-material/Refresh";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { getCodeStats } from "../../lib/ipc";
import { FONT_MONO } from "../../theme";
import type { CodeStats, LanguageStat } from "../../types/app";

type MetricMode = "lines" | "bytes" | "files";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function describeArcSlice(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startAngle));
  const y1 = cy + r * Math.sin(rad(startAngle));
  const x2 = cx + r * Math.cos(rad(endAngle));
  const y2 = cy + r * Math.sin(rad(endAngle));
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
}

export function CodeStatsView() {
  const muiTheme = useTheme();
  const [stats, setStats] = useState<CodeStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [metric, setMetric] = useState<MetricMode>("lines");
  const [hovered, setHovered] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getCodeStats();
      setStats(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    if (!stats || stats.languages.length === 0) return [];
    const total = stats.languages.reduce((sum, l) => sum + l[metric], 0);
    if (total === 0) return [];

    let angle = 0;
    return [...stats.languages]
      .sort((a, b) => b[metric] - a[metric])
      .map((lang) => {
        const value = lang[metric];
        const share = value / total;
        const pct = Math.round(share * 1000) / 10;
        const startAngle = angle;
        const sweep = share * 360;
        const endAngle = startAngle + (sweep >= 359.99 ? 359.99 : sweep);
        angle += sweep;
        return {
          ...lang,
          metricValue: value,
          metricPercent: pct,
          startAngle,
          endAngle,
        };
      });
  }, [stats, metric]);

  const activeItem: (LanguageStat & { metricValue: number; metricPercent: number }) | null =
    hovered ? rows.find((r) => r.name === hovered) ?? null : rows[0] ?? null;

  const formatMetric = (val: number) => {
    if (metric === "bytes") return formatBytes(val);
    if (metric === "files") return `${val} file${val === 1 ? "" : "s"}`;
    return `${val.toLocaleString()} lines`;
  };

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 1120, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <PieChartIcon color="primary" />
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            Code Stats
          </Typography>
          {stats && (
            <Chip
              size="small"
              variant="outlined"
              label={`${stats.totalFiles} files · ${stats.totalLines.toLocaleString()} lines · ${formatBytes(stats.totalBytes)}`}
            />
          )}
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={metric}
            onChange={(_, next) => {
              if (next) setMetric(next as MetricMode);
            }}
            aria-label="Chart metric"
          >
            <ToggleButton value="lines" sx={{ textTransform: "none", py: 0.4, px: 1.5 }}>
              Lines
            </ToggleButton>
            <ToggleButton value="bytes" sx={{ textTransform: "none", py: 0.4, px: 1.5 }}>
              Size
            </ToggleButton>
            <ToggleButton value="files" sx={{ textTransform: "none", py: 0.4, px: 1.5 }}>
              Files
            </ToggleButton>
          </ToggleButtonGroup>

          <Button
            size="small"
            variant="contained"
            color="primary"
            onClick={() => void load()}
            disabled={loading}
            startIcon={
              loading ? <CircularProgress size={14} color="inherit" /> : <RefreshIcon fontSize="small" />
            }
          >
            {loading ? "Scanning..." : "Refresh"}
          </Button>
        </Stack>
      </Stack>

      {rows.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            {loading ? "Scanning workspace source files..." : "No source files found"}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {stats?.scannedRoot}
          </Typography>
        </Paper>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "340px 1fr" },
            gap: 2,
          }}
        >
          <Paper
            variant="outlined"
            sx={{
              p: 3,
              bgcolor: "background.card",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 2,
            }}
          >
            <Box
              component="svg"
              viewBox="0 0 260 260"
              role="img"
              aria-label="Code percentage pie chart"
              sx={{ width: 240, height: 240, display: "block" }}
            >
              {rows.map((slice) => {
                const isActive = hovered === slice.name;
                const path = describeArcSlice(
                  130,
                  130,
                  isActive ? 116 : 108,
                  slice.startAngle,
                  slice.endAngle,
                );
                return (
                  <path
                    key={slice.name}
                    d={path}
                    fill={slice.color}
                    stroke={muiTheme.palette.background.paper}
                    strokeWidth="2"
                    style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                    onMouseEnter={() => setHovered(slice.name)}
                    onMouseLeave={() => setHovered(null)}
                  >
                    <title>{`${slice.name}: ${slice.metricPercent}% (${formatMetric(slice.metricValue)})`}</title>
                  </path>
                );
              })}
              <circle cx="130" cy="130" r="56" fill={muiTheme.palette.background.default} />
              {activeItem && (
                <>
                  <text
                    x="130"
                    y="124"
                    textAnchor="middle"
                    fill={muiTheme.palette.text.primary}
                    fontSize="24"
                    fontWeight="700"
                  >
                    {activeItem.metricPercent}%
                  </text>
                  <text
                    x="130"
                    y="144"
                    textAnchor="middle"
                    fill={muiTheme.palette.text.secondary}
                    fontSize="12"
                    fontWeight="600"
                  >
                    {activeItem.name}
                  </text>
                </>
              )}
            </Box>

            {activeItem && (
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <Box
                  sx={{
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    bgcolor: activeItem.color,
                  }}
                />
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {activeItem.name}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {formatMetric(activeItem.metricValue)}
                </Typography>
              </Stack>
            )}
          </Paper>

          <Paper variant="outlined" sx={{ p: 2.5, bgcolor: "background.card" }}>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 2 }}>
              Language Breakdown
            </Typography>
            <Stack spacing={1.25}>
              {rows.map((lang) => (
                <Box
                  key={lang.name}
                  onMouseEnter={() => setHovered(lang.name)}
                  onMouseLeave={() => setHovered(null)}
                  sx={{
                    p: 1,
                    borderRadius: 2,
                    bgcolor: hovered === lang.name ? "action.hover" : "transparent",
                    transition: "background-color 120ms ease",
                  }}
                >
                  <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 0.75 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: lang.color }} />
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {lang.name}
                      </Typography>
                    </Stack>
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center", fontFamily: FONT_MONO }}>
                      <Typography variant="body2" sx={{ fontWeight: 700, fontFamily: FONT_MONO }}>
                        {lang.metricPercent}%
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: FONT_MONO }}>
                        {formatMetric(lang.metricValue)}
                      </Typography>
                    </Stack>
                  </Stack>
                  <LinearProgress
                    variant="determinate"
                    value={Math.min(100, lang.metricPercent)}
                    sx={{
                      height: 6,
                      borderRadius: 99,
                      bgcolor: "action.hover",
                      "& .MuiLinearProgress-bar": {
                        borderRadius: 99,
                        bgcolor: lang.color,
                      },
                    }}
                  />
                </Box>
              ))}
            </Stack>
            {stats && (
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 2, fontFamily: FONT_MONO }}>
                Scanned: {stats.scannedRoot}
              </Typography>
            )}
          </Paper>
        </Box>
      )}
    </Stack>
  );
}
