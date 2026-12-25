import { useCallback, useEffect, useMemo, useState } from "react";
import { PieChart, RefreshCw } from "lucide-react";
import { getCodeStats } from "../../lib/ipc";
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
    <div className="content-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>
            <PieChart size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
            Code Stats
          </h1>
          {stats && (
            <span className="pill-muted">
              {stats.totalFiles} files · {stats.totalLines.toLocaleString()} lines ·{" "}
              {formatBytes(stats.totalBytes)}
            </span>
          )}
        </div>

        <div className="feed-toolbar-right">
          <div className="mode-segmented" role="group" aria-label="Chart metric">
            {(
              [
                ["lines", "Lines"],
                ["bytes", "Size"],
                ["files", "Files"],
              ] as Array<[MetricMode, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`mode-seg-btn ${metric === id ? "mode-seg-btn-active" : ""}`}
                onClick={() => setMetric(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <button className="primary-btn compact-btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            <span>{loading ? "Scanning..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state-card">
          <h2>{loading ? "Scanning workspace source files..." : "No source files found"}</h2>
          <p className="muted-text">{stats?.scannedRoot}</p>
        </div>
      ) : (
        <div className="code-stats-layout">
          <section className="code-pie-card">
            <div className="code-pie-wrap">
              <svg viewBox="0 0 260 260" className="code-pie-svg" role="img" aria-label="Code percentage pie chart">
                {rows.map((slice) => {
                  const isActive = hovered === slice.name;
                  const path = describeArcSlice(130, 130, isActive ? 116 : 108, slice.startAngle, slice.endAngle);
                  return (
                    <path
                      key={slice.name}
                      d={path}
                      fill={slice.color}
                      stroke="#161616"
                      strokeWidth="2"
                      className="code-pie-slice"
                      onMouseEnter={() => setHovered(slice.name)}
                      onMouseLeave={() => setHovered(null)}
                    >
                      <title>{`${slice.name}: ${slice.metricPercent}% (${formatMetric(slice.metricValue)})`}</title>
                    </path>
                  );
                })}
                {/* Inner circle for crisp donut center readout */}
                <circle cx="130" cy="130" r="56" fill="#1b1b1b" />
                {activeItem && (
                  <>
                    <text
                      x="130"
                      y="124"
                      textAnchor="middle"
                      fill="#f1f1f1"
                      fontSize="24"
                      fontWeight="700"
                    >
                      {activeItem.metricPercent}%
                    </text>
                    <text
                      x="130"
                      y="144"
                      textAnchor="middle"
                      fill="#a1a1a1"
                      fontSize="12"
                      fontWeight="600"
                    >
                      {activeItem.name}
                    </text>
                  </>
                )}
              </svg>
            </div>

            {activeItem && (
              <div className="code-pie-caption">
                <span
                  className="code-lang-dot"
                  style={{ backgroundColor: activeItem.color }}
                />
                <strong>{activeItem.name}</strong>
                <span className="muted-text">{formatMetric(activeItem.metricValue)}</span>
              </div>
            )}
          </section>

          <section className="code-legend-card">
            <h2>Language Breakdown</h2>
            <div className="code-legend-list">
              {rows.map((lang) => (
                <div
                  key={lang.name}
                  className={`code-legend-row ${hovered === lang.name ? "code-legend-row-active" : ""}`}
                  onMouseEnter={() => setHovered(lang.name)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <div className="code-legend-top">
                    <div className="code-legend-name">
                      <span
                        className="code-lang-dot"
                        style={{ backgroundColor: lang.color }}
                      />
                      <span>{lang.name}</span>
                    </div>
                    <div className="code-legend-meta mono">
                      <strong>{lang.metricPercent}%</strong>
                      <span className="muted-text">{formatMetric(lang.metricValue)}</span>
                    </div>
                  </div>
                  <div className="code-bar-track">
                    <div
                      className="code-bar-fill"
                      style={{
                        width: `${Math.min(100, lang.metricPercent)}%`,
                        backgroundColor: lang.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            {stats && (
              <p className="code-stats-root mono">Scanned: {stats.scannedRoot}</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
