import type { VideoSummary } from "../types/app";

// Common English & Indonesian filler words excluded from auto-suggested topic pills.
const STOP_WORDS = new Set([
  // English
  "the", "and", "for", "with", "that", "this", "from", "your", "have", "will",
  "what", "when", "where", "how", "why", "who", "you", "are", "was", "were",
  "been", "being", "about", "into", "over", "after", "before", "just", "more",
  "most", "very", "here", "there", "all", "any", "can", "could", "should",
  "would", "not", "but", "our", "out", "new", "day", "time", "video", "full",
  "part", "episode", "official", "live", "watch", "made", "make", "best",
  // Indonesian
  "yang", "dan", "ini", "itu", "dari", "untuk", "dengan", "kita", "kami",
  "saya", "aku", "kamu", "dia", "mereka", "ada", "bisa", "jadi", "akan",
  "sudah", "belum", "tidak", "bukan", "malah", "lagi", "banget", "sangat",
  "kalau", "karena", "tapi", "tetapi", "juga", "atau", "dalam", "pada",
  "oleh", "saat", "ketika", "disini", "disana", "sini", "sana", "gini",
  "gitu", "aja", "saja", "dong", "deh", "nih", "kok", "lah", "nya", "vs",
  "bikin", "buat", "mau", "punya", "sama", "seperti", "lebih", "paling",
]);

/** Extracts clean clickable topic phrases (keywords & 2-word phrases) from a video title/channel. */
export function extractTopicSuggestions(video: VideoSummary): string[] {
  const cleaned = video.title
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = cleaned
    .split(" ")
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w))
    .filter((w) => !STOP_WORDS.has(w.toLowerCase()));

  const seen = new Set<string>();
  const out: string[] = [];

  const push = (val: string) => {
    const key = val.trim().toLowerCase();
    if (!key || key.length < 3 || seen.has(key)) return;
    seen.add(key);
    out.push(val.trim());
  };

  // Up to 3 meaningful 2-word phrases first for precision.
  for (let i = 0; i < words.length - 1 && out.length < 3; i += 1) {
    const phrase = `${words[i]} ${words[i + 1]}`;
    if (phrase.length <= 28) push(phrase);
  }

  // Then single topic keywords.
  for (const w of words) {
    if (out.length >= 8) break;
    push(w);
  }

  if (video.channelTitle && out.length < 9) {
    push(video.channelTitle);
  }

  return out;
}

/** Filters out any video whose title or channel matches a muted topic (case-insensitive). */
export function filterOutMutedTopics(
  videos: VideoSummary[],
  mutedTopics: string[],
): { visible: VideoSummary[]; hiddenCount: number } {
  if (mutedTopics.length === 0) {
    return { visible: videos, hiddenCount: 0 };
  }
  const normalized = mutedTopics
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0);
  if (normalized.length === 0) {
    return { visible: videos, hiddenCount: 0 };
  }

  const visible: VideoSummary[] = [];
  let hiddenCount = 0;
  for (const v of videos) {
    const haystack = `${v.title} ${v.channelTitle ?? ""}`.toLowerCase();
    if (normalized.some((topic) => haystack.includes(topic))) {
      hiddenCount += 1;
    } else {
      visible.push(v);
    }
  }
  return { visible, hiddenCount };
}
