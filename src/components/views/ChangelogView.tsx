import { useEffect, useMemo, useState } from "react";
import { FileText, Search, Tag, X } from "lucide-react";
import { getChangelog } from "../../lib/ipc";
import type { AppInfo } from "../../types/app";
import { ScrollableBar } from "../ui/ScrollableBar";

interface ChangelogViewProps {
  appInfo: AppInfo | null;
}

type ChangeCategory = "all" | "added" | "fixed" | "changed" | "removed";

interface ChangelogSection {
  heading: string;
  items: string[];
}

interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  isUnreleased: boolean;
  sections: ChangelogSection[];
}

const CATEGORY_OPTIONS: Array<{ id: ChangeCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "added", label: "Added" },
  { id: "fixed", label: "Fixed" },
  { id: "changed", label: "Changed" },
  { id: "removed", label: "Removed" },
];

function normalizeCategory(heading: string): ChangeCategory {
  const lower = heading.toLowerCase();
  if (lower.includes("fix")) return "fixed";
  if (lower.includes("add")) return "added";
  if (lower.includes("remove") || lower.includes("deprecat")) return "removed";
  return "changed";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightText(text: string, query: string, keyPrefix: string) {
  const q = query.trim();
  if (!q) return text;
  const regex = new RegExp(`(${escapeRegExp(q)})`, "ig");
  const parts = text.split(regex);
  if (parts.length === 1) return text;
  const lowerQ = q.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQ ? (
      <mark key={`${keyPrefix}-${idx}`} className="cl-highlight">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function parseChangelog(markdown: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  let currentRelease: ChangelogRelease | null = null;
  let currentSection: ChangelogSection | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (line.startsWith("## [")) {
      // e.g. ## [1.0.3] - 2026-12-24 — Title or ## [Unreleased]
      const match = line.match(/^## \[([^\]]+)\](?:\s*-\s*([^\s—]+))?(?:\s*[—-]\s*(.+))?$/);
      if (!match) continue;
      const [, version, date = "", title = ""] = match;
      const isUnreleased = version.toLowerCase() === "unreleased";
      currentRelease = {
        version,
        date,
        title,
        isUnreleased,
        sections: [],
      };
      currentSection = null;
      releases.push(currentRelease);
      continue;
    }

    if (line.startsWith("### ") && currentRelease) {
      currentSection = {
        heading: line.slice(4).trim(),
        items: [],
      };
      currentRelease.sections.push(currentSection);
      continue;
    }

    if (line.startsWith("- ") && currentSection) {
      const content = line.slice(2).trim();
      if (rawLine.startsWith("  - ") && currentSection.items.length > 0) {
        currentSection.items[currentSection.items.length - 1] += ` — ${content}`;
      } else {
        currentSection.items.push(content);
      }
    }
  }

  return releases.filter((r) => !r.isUnreleased || r.sections.some((s) => s.items.length > 0));
}

function renderInlineMarkdown(text: string, query: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**")) {
      return (
        <strong key={idx}>
          {highlightText(token.slice(2, -2), query, `b-${idx}`)}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`")) {
      return (
        <code key={idx} className="cl-inline-code">
          {highlightText(token.slice(1, -1), query, `c-${idx}`)}
        </code>
      );
    }
    return <span key={idx}>{highlightText(token, query, `t-${idx}`)}</span>;
  });
}

function sectionBadgeClass(heading: string): string {
  const lower = heading.toLowerCase();
  if (lower.includes("fix")) return "cl-sec-badge cl-sec-fixed";
  if (lower.includes("add")) return "cl-sec-badge cl-sec-added";
  if (lower.includes("remove") || lower.includes("deprecat")) return "cl-sec-badge cl-sec-removed";
  return "cl-sec-badge";
}

export function ChangelogView({ appInfo }: ChangelogViewProps) {
  const [raw, setRaw] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ChangeCategory>("all");
  const [selectedVersion, setSelectedVersion] = useState("all");

  useEffect(() => {
    void getChangelog().then(setRaw);
  }, []);

  const releases = useMemo(() => parseChangelog(raw), [raw]);
  const hasUnreleased = releases.some((r) => r.isUnreleased);
  const releasedCount = releases.filter((r) => !r.isUnreleased).length;

  const categoryCounts = useMemo(() => {
    const counts: Record<ChangeCategory, number> = {
      all: 0,
      added: 0,
      fixed: 0,
      changed: 0,
      removed: 0,
    };
    const scoped =
      selectedVersion === "all"
        ? releases
        : releases.filter((r) => r.version === selectedVersion);
    for (const rel of scoped) {
      for (const sec of rel.sections) {
        const cat = normalizeCategory(sec.heading);
        counts[cat] += sec.items.length;
        counts.all += sec.items.length;
      }
    }
    return counts;
  }, [releases, selectedVersion]);

  const filteredReleases = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: ChangelogRelease[] = [];

    for (const release of releases) {
      if (selectedVersion !== "all" && release.version !== selectedVersion) continue;

      const catSections =
        category === "all"
          ? release.sections
          : release.sections.filter((s) => normalizeCategory(s.heading) === category);

      if (catSections.length === 0) continue;

      if (!q) {
        out.push({ ...release, sections: catSections });
        continue;
      }

      const headerMatches =
        release.version.toLowerCase().includes(q) ||
        release.date.toLowerCase().includes(q) ||
        release.title.toLowerCase().includes(q);

      if (headerMatches) {
        out.push({ ...release, sections: catSections });
        continue;
      }

      const matchedSections = catSections
        .map((sec) => {
          if (sec.heading.toLowerCase().includes(q)) return sec;
          const items = sec.items.filter((item) => item.toLowerCase().includes(q));
          return items.length > 0 ? { ...sec, items } : null;
        })
        .filter((s): s is ChangelogSection => s !== null);

      if (matchedSections.length > 0) {
        out.push({ ...release, sections: matchedSections });
      }
    }

    return out;
  }, [releases, query, category, selectedVersion]);

  const matchingItemCount = useMemo(
    () =>
      filteredReleases.reduce(
        (sum, r) => sum + r.sections.reduce((s, sec) => s + sec.items.length, 0),
        0,
      ),
    [filteredReleases],
  );

  const hasActiveFilters =
    Boolean(query.trim()) || category !== "all" || selectedVersion !== "all";

  const clearFilters = () => {
    setQuery("");
    setCategory("all");
    setSelectedVersion("all");
  };

  const currentVersion = appInfo?.version ?? "";

  return (
    <div className="content-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>
            <FileText size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
            Changelog
          </h1>
          <span className="pill-muted">
            {releasedCount} releases{hasUnreleased ? " + Unreleased" : ""}
          </span>
          {currentVersion && (
            <span className="pill-accent mono">Running v{currentVersion}</span>
          )}
        </div>

        <div className="cl-search-wrap">
          <Search size={14} className="search-icon" />
          <input
            className="cl-search-input"
            placeholder="Search versions, features, fixes..."
            value={query}
            aria-label="Search changelog"
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="cl-clear-search-btn"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="cl-controls-bar">
        <ScrollableBar ariaLabel="Filter changelog by category">
          {CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`chip-button ${category === opt.id ? "chip-active" : ""}`}
              onClick={() => setCategory(opt.id)}
            >
              <span>{opt.label}</span>
              <span className="settings-tab-badge">{categoryCounts[opt.id]}</span>
            </button>
          ))}
        </ScrollableBar>

        <select
          className="settings-select cl-version-select"
          value={selectedVersion}
          aria-label="Filter changelog by version"
          onChange={(e) => setSelectedVersion(e.target.value)}
        >
          <option value="all">All versions ({releases.length})</option>
          {releases.map((r) => (
            <option key={r.version} value={r.version}>
              {r.isUnreleased ? "Unreleased" : `v${r.version}`}
              {r.date ? ` (${r.date})` : ""}
            </option>
          ))}
        </select>
      </div>

      {hasActiveFilters && (
        <div className="cl-filter-summary">
          <span className="muted-text">
            Showing {filteredReleases.length} release{filteredReleases.length === 1 ? "" : "s"} ·{" "}
            {matchingItemCount} matching change{matchingItemCount === 1 ? "" : "s"}
          </span>
          <button type="button" className="ghost-toolbar-btn" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      )}

      {filteredReleases.length === 0 ? (
        <div className="empty-state-card">
          <h2>No matching releases</h2>
          <p className="muted-text">Try adjusting your category, version, or search query.</p>
          {hasActiveFilters && (
            <button
              type="button"
              className="chip-button"
              style={{ marginTop: 10 }}
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="cl-timeline">
          {filteredReleases.map((release) => {
            const isCurrent = !release.isUnreleased && currentVersion === release.version;
            return (
              <article
                key={release.version}
                className={`cl-card ${isCurrent ? "cl-card-current" : ""}`}
              >
                <div className="cl-card-header">
                  <div className="cl-version-row">
                    <span className="cl-version-tag mono">
                      <Tag size={12} />
                      {release.isUnreleased
                        ? highlightText("Unreleased", query, `v-${release.version}`)
                        : highlightText(`v${release.version}`, query, `v-${release.version}`)}
                    </span>
                    {release.isUnreleased && <span className="badge badge-in_progress">Upcoming</span>}
                    {isCurrent && <span className="badge badge-done">Current</span>}
                    {release.title && (
                      <h2 className="cl-release-title">
                        {highlightText(release.title, query, `rt-${release.version}`)}
                      </h2>
                    )}
                  </div>
                  {release.date && (
                    <span className="muted-text mono">
                      {highlightText(release.date, query, `d-${release.version}`)}
                    </span>
                  )}
                </div>

                <div className="cl-sections">
                  {release.sections.map((section) => (
                    <div key={section.heading} className="cl-section">
                      <span className={sectionBadgeClass(section.heading)}>
                        {section.heading}
                      </span>
                      <ul className="cl-list">
                        {section.items.map((item, idx) => (
                          <li key={idx}>{renderInlineMarkdown(item, query)}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
