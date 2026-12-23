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
}

export type NavSection = "home" | "subscriptions" | "history" | "library";

export type MilestoneStatus = "done" | "in_progress" | "planned";

export interface RoadmapMilestone {
  version: string;
  title: string;
  focus: string;
  status: MilestoneStatus;
}
