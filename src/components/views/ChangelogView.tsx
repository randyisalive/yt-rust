import { useEffect, useMemo, useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import LocalOfferOutlinedIcon from "@mui/icons-material/LocalOfferOutlined";
import SearchIcon from "@mui/icons-material/Search";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { getChangelog } from "../../lib/ipc";
import { FONT_MONO } from "../../theme";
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
      <Box
        component="mark"
        key={`${keyPrefix}-${idx}`}
        sx={{ bgcolor: "warning.main", color: "#111", px: 0.25, borderRadius: 0.5 }}
      >
        {part}
      </Box>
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
        <Box
          component="code"
          key={idx}
          sx={{
            fontFamily: FONT_MONO,
            fontSize: "0.88em",
            px: 0.6,
            py: 0.1,
            borderRadius: 1,
            bgcolor: "action.hover",
          }}
        >
          {highlightText(token.slice(1, -1), query, `c-${idx}`)}
        </Box>
      );
    }
    return <span key={idx}>{highlightText(token, query, `t-${idx}`)}</span>;
  });
}

function sectionBadgeColor(heading: string): "success" | "info" | "error" | "warning" {
  const lower = heading.toLowerCase();
  if (lower.includes("fix")) return "info";
  if (lower.includes("add")) return "success";
  if (lower.includes("remove") || lower.includes("deprecat")) return "error";
  return "warning";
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
    <Stack spacing={2.5} sx={{ maxWidth: 1080, mx: "auto", width: "100%" }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <DescriptionOutlinedIcon color="primary" />
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            Changelog
          </Typography>
          <Chip
            size="small"
            variant="outlined"
            label={`${releasedCount} releases${hasUnreleased ? " + Unreleased" : ""}`}
          />
          {currentVersion && (
            <Chip
              size="small"
              color="primary"
              label={`Running v${currentVersion}`}
              sx={{ fontFamily: FONT_MONO }}
            />
          )}
        </Stack>

        <TextField
          size="small"
          placeholder="Search versions, features, fixes..."
          value={query}
          aria-label="Search changelog"
          onChange={(e) => setQuery(e.target.value)}
          sx={{ width: { xs: "100%", sm: 260 }, "& .MuiInputBase-root": { height: 36, fontSize: 13 } }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ fontSize: 16 }} />
                </InputAdornment>
              ),
              endAdornment: query ? (
                <InputAdornment position="end">
                  <IconButton size="small" aria-label="Clear search" onClick={() => setQuery("")}>
                    <CloseIcon sx={{ fontSize: 14 }} />
                  </IconButton>
                </InputAdornment>
              ) : undefined,
            },
          }}
        />
      </Stack>

      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        sx={{ alignItems: { xs: "stretch", sm: "center" }, justifyContent: "space-between" }}
      >
        <ScrollableBar ariaLabel="Filter changelog by category">
          {CATEGORY_OPTIONS.map((opt) => (
            <Chip
              key={opt.id}
              label={`${opt.label} (${categoryCounts[opt.id]})`}
              size="small"
              color={category === opt.id ? "primary" : "default"}
              variant={category === opt.id ? "filled" : "outlined"}
              onClick={() => setCategory(opt.id)}
              sx={{ flexShrink: 0 }}
            />
          ))}
        </ScrollableBar>

        <TextField
          select
          size="small"
          value={selectedVersion}
          onChange={(e) => setSelectedVersion(e.target.value)}
          aria-label="Filter changelog by version"
          sx={{ minWidth: 190, "& .MuiInputBase-root": { height: 34, fontSize: 13 } }}
        >
          <MenuItem value="all">All versions ({releases.length})</MenuItem>
          {releases.map((r) => (
            <MenuItem key={r.version} value={r.version}>
              {r.isUnreleased ? "Unreleased" : `v${r.version}`}
              {r.date ? ` (${r.date})` : ""}
            </MenuItem>
          ))}
        </TextField>
      </Stack>

      {hasActiveFilters && (
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
          <Typography variant="caption" color="text.secondary">
            Showing {filteredReleases.length} release{filteredReleases.length === 1 ? "" : "s"} ·{" "}
            {matchingItemCount} matching change{matchingItemCount === 1 ? "" : "s"}
          </Typography>
          <Button size="small" color="inherit" onClick={clearFilters}>
            Clear filters
          </Button>
        </Stack>
      )}

      {filteredReleases.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", bgcolor: "background.card" }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.75 }}>
            No matching releases
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Try adjusting your category, version, or search query.
          </Typography>
          {hasActiveFilters && (
            <Button size="small" variant="outlined" sx={{ mt: 2 }} onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </Paper>
      ) : (
        <Stack spacing={2}>
          {filteredReleases.map((release) => {
            const isCurrent = !release.isUnreleased && currentVersion === release.version;
            return (
              <Paper
                key={release.version}
                component="article"
                variant="outlined"
                sx={{
                  p: { xs: 2, sm: 2.5 },
                  bgcolor: "background.card",
                  borderColor: isCurrent ? "primary.main" : "divider",
                }}
              >
                <Stack
                  direction="row"
                  sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1, mb: 2 }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                    <Chip
                      size="small"
                      icon={<LocalOfferOutlinedIcon sx={{ fontSize: 13 }} />}
                      label={
                        release.isUnreleased
                          ? highlightText("Unreleased", query, `v-${release.version}`)
                          : highlightText(`v${release.version}`, query, `v-${release.version}`)
                      }
                      sx={{ fontFamily: FONT_MONO, fontWeight: 600 }}
                    />
                    {release.isUnreleased && (
                      <Chip size="small" color="warning" variant="outlined" label="Upcoming" sx={{ height: 22 }} />
                    )}
                    {isCurrent && (
                      <Chip size="small" color="success" variant="outlined" label="Current" sx={{ height: 22 }} />
                    )}
                    {release.title && (
                      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
                        {highlightText(release.title, query, `rt-${release.version}`)}
                      </Typography>
                    )}
                  </Stack>
                  {release.date && (
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: FONT_MONO }}>
                      {highlightText(release.date, query, `d-${release.version}`)}
                    </Typography>
                  )}
                </Stack>

                <Stack spacing={1.5}>
                  {release.sections.map((section) => (
                    <Box key={section.heading}>
                      <Chip
                        size="small"
                        color={sectionBadgeColor(section.heading)}
                        variant="outlined"
                        label={section.heading}
                        sx={{ height: 22, fontSize: 11, fontWeight: 600, mb: 0.75 }}
                      />
                      <Box
                        component="ul"
                        sx={{
                          m: 0,
                          pl: 2.5,
                          display: "flex",
                          flexDirection: "column",
                          gap: 0.6,
                          fontSize: 13.5,
                          lineHeight: 1.55,
                          color: "text.primary",
                        }}
                      >
                        {section.items.map((item, idx) => (
                          <li key={idx}>{renderInlineMarkdown(item, query)}</li>
                        ))}
                      </Box>
                    </Box>
                  ))}
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}
