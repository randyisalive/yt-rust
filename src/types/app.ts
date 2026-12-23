export interface AppInfo {
  name: string;
  version: string;
  displayVersion: string;
  gitSha: string;
  buildProfile: string;
  buildDate: string;
  target: string;
  dataDir: string;
  logDir: string;
  schemaVersion: number;
}

export interface TableCounts {
  accounts: number;
  channels: number;
  videos: number;
  feedItems: number;
  watchProgress: number;
}

export interface DbHealth {
  path: string;
  journalMode: string;
  synchronousMode: string;
  schemaVersion: number;
  pageCount: number;
  sizeBytes: number;
  counts: TableCounts;
  isHealthy: boolean;
}

export interface CacheStats {
  feedEntries: number;
  playerEntries: number;
  hits: number;
  misses: number;
  hitRatePercent: number;
}

export interface Account {
  id: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  isPremium: boolean;
  updatedAt: number;
}

export interface AuthState {
  isAuthenticated: boolean;
  account: Account | null;
  hasKeychainSession: boolean;
  error?: string | null;
}

export interface VideoSummary {
  id: string;
  channelId: string | null;
  channelTitle: string | null;
  channelAvatarUrl: string | null;
  title: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  durationText: string | null;
  viewCountText: string | null;
  publishedText: string | null;
  isLive: boolean;
  isShort: boolean;
  percentWatched: number;
  updatedAt: number;
}

export type FeedSource = "memory" | "sqlite" | "network" | "empty";

export interface FeedResponse {
  videos: VideoSummary[];
  continuation: string | null;
  source: FeedSource;
  isStale: boolean;
  fetchedAt: number | null;
  latencyMs: number;
}

export type NavSection = "home" | "subscriptions" | "history" | "library" | "system";

export type MilestoneStatus = "done" | "in_progress" | "planned";

export interface RoadmapMilestone {
  version: string;
  title: string;
  focus: string;
  status: MilestoneStatus;
}
