import type { VideoSummary } from "../types/api";

const AI_KEYWORD_PATTERNS = [
  /\[\s*ai\s*\]/i,
  /\(\s*ai\s*\)/i,
  /\bai[-\s]+generated\b/i,
  /\bai[-\s]+cover\b/i,
  /\bai[-\s]+slop\b/i,
  /\bai[-\s]+voice\b/i,
  /\bmade\s+with\s+ai\b/i,
  /\b(sora|midjourney|runway\s*gen|kling\s*ai|veo\s*2|suno\s*ai|udio)\b/i,
];

export function filterOutAiVideos(
  videos: VideoSummary[],
  hideAi: boolean,
  strictKeywords: boolean,
): { visible: VideoSummary[]; hiddenCount: number } {
  if (!hideAi) return { visible: videos, hiddenCount: 0 };

  const visible: VideoSummary[] = [];
  let hiddenCount = 0;

  for (const v of videos) {
    if ((v.userAiReport ?? 0) === -1) {
      visible.push(v);
      continue;
    }
    const flagged = Boolean(v.isAiGenerated);
    const strictHit =
      strictKeywords && AI_KEYWORD_PATTERNS.some((re) => re.test(v.title));
    if (flagged || strictHit) {
      hiddenCount += 1;
    } else {
      visible.push(v);
    }
  }

  return { visible, hiddenCount };
}

export function filterOutMutedTopics(
  videos: VideoSummary[],
  topics: string[],
): { visible: VideoSummary[]; hiddenCount: number } {
  const normalized = topics.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (normalized.length === 0) return { visible: videos, hiddenCount: 0 };

  const visible: VideoSummary[] = [];
  let hiddenCount = 0;

  for (const v of videos) {
    const haystack = `${v.title} ${v.channelTitle ?? ""}`.toLowerCase();
    if (normalized.some((t) => haystack.includes(t))) {
      hiddenCount += 1;
    } else {
      visible.push(v);
    }
  }

  return { visible, hiddenCount };
}

export function formatViewCount(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^([\d,]+)(?:\s*(views?))?$/i);
  if (!match) return trimmed;
  const num = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(num)) return trimmed;

  let compact: string;
  if (num >= 1_000_000_000) {
    compact = `${(num / 1_000_000_000).toFixed(num >= 10_000_000_000 ? 0 : 1).replace(/\.0$/, "")}B`;
  } else if (num >= 1_000_000) {
    compact = `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  } else if (num >= 1_000) {
    compact = `${(num / 1_000).toFixed(num >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  } else {
    compact = String(num);
  }
  return `${compact} ${match[2] ?? (num === 1 ? "view" : "views")}`;
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0m";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${seconds}s`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatRate(bps: number): string {
  return `${formatBytes(bps)}/s`;
}
