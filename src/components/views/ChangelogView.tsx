import { useEffect, useMemo, useState } from "react";
import { FileText, Search, Tag } from "lucide-react";
import { getChangelog } from "../../lib/ipc";
import type { AppInfo } from "../../types/app";

interface ChangelogViewProps {
  appInfo: AppInfo | null;
}

interface ChangelogSection {
  heading: string;
  items: string[];
}

interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  sections: ChangelogSection[];
}

function parseChangelog(markdown: string): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  let currentRelease: ChangelogRelease | null = null;
  let currentSection: ChangelogSection | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (line.startsWith("## [")) {
      // e.g. ## [1.0.3] - 2026-12-24 — Title
      const match = line.match(/^## \[([^\]]+)\](?:\s*-\s*([^\s—]+))?(?:\s*[—-]\s*(.+))?$/);
      if (!match) continue;
      const [, version, date = "", title = ""] = match;
      if (version.toLowerCase() === "unreleased") continue;
      currentRelease = {
        version,
        date,
        title,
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

  return releases;
}

function renderInlineMarkdown(text: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**")) {
      return <strong key={idx}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith("`") && token.endsWith("`")) {
      return (
        <code key={idx} className="cl-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{token}</span>;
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

  useEffect(() => {
    void getChangelog().then(setRaw);
  }, []);

  const releases = useMemo(() => parseChangelog(raw), [raw]);

  const filteredReleases = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return releases;
    return releases.filter(
      (r) =>
        r.version.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.sections.some(
          (s) =>
            s.heading.toLowerCase().includes(q) ||
            s.items.some((item) => item.toLowerCase().includes(q)),
        ),
    );
  }, [releases, query]);

  const currentVersion = appInfo?.version ?? "";

  return (
    <div className="content-container">
      <div className="feed-toolbar">
        <div className="feed-toolbar-left">
          <h1>
            <FileText size={20} style={{ verticalAlign: "text-bottom", marginRight: 8 }} />
            Changelog
          </h1>
          <span className="pill-muted">{releases.length} releases</span>
          {currentVersion && (
            <span className="pill-accent mono">Running v{currentVersion}</span>
          )}
        </div>

        <div className="cl-search-wrap">
          <Search size={14} className="search-icon" />
          <input
            className="cl-search-input"
            placeholder="Filter versions or changes..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {filteredReleases.length === 0 ? (
        <div className="empty-state-card">
          <h2>No matching releases</h2>
          <p className="muted-text">Try clearing your filter query.</p>
        </div>
      ) : (
        <div className="cl-timeline">
          {filteredReleases.map((release) => {
            const isCurrent = currentVersion === release.version;
            return (
              <article
                key={release.version}
                className={`cl-card ${isCurrent ? "cl-card-current" : ""}`}
              >
                <div className="cl-card-header">
                  <div className="cl-version-row">
                    <span className="cl-version-tag mono">
                      <Tag size={12} />
                      v{release.version}
                    </span>
                    {isCurrent && <span className="badge badge-done">Current</span>}
                    {release.title && <h2 className="cl-release-title">{release.title}</h2>}
                  </div>
                  {release.date && <span className="muted-text mono">{release.date}</span>}
                </div>

                <div className="cl-sections">
                  {release.sections.map((section) => (
                    <div key={section.heading} className="cl-section">
                      <span className={sectionBadgeClass(section.heading)}>
                        {section.heading}
                      </span>
                      <ul className="cl-list">
                        {section.items.map((item, idx) => (
                          <li key={idx}>{renderInlineMarkdown(item)}</li>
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
