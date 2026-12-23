import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppInfo,
  AuthState,
  CacheStats,
  DbHealth,
  FeedResponse,
  RoadmapMilestone,
} from "../types/app";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const PREVIEW_APP_INFO: AppInfo = {
  name: "yt-rust",
  version: "0.3.0",
  displayVersion: "v0.3.0-preview",
  gitSha: "browser",
  buildProfile: "preview",
  buildDate: "Web preview mode",
  target: "web-preview",
  dataDir: "(launch Tauri shell for native app data dir)",
  logDir: "(launch Tauri shell for rolling log files)",
  schemaVersion: 1,
};

const PREVIEW_AUTH_STATE: AuthState = {
  isAuthenticated: false,
  account: null,
  hasKeychainSession: false,
};

const PREVIEW_DB_HEALTH: DbHealth = {
  path: ":preview:",
  journalMode: "WAL",
  synchronousMode: "NORMAL",
  schemaVersion: 1,
  pageCount: 0,
  sizeBytes: 0,
  counts: {
    accounts: 0,
    channels: 0,
    videos: 0,
    feedItems: 0,
    watchProgress: 0,
  },
  isHealthy: true,
};

const PREVIEW_CACHE_STATS: CacheStats = {
  feedEntries: 0,
  playerEntries: 0,
  hits: 0,
  misses: 0,
  hitRatePercent: 0,
};

export async function getAppInfo(): Promise<AppInfo> {
  if (!isTauriRuntime()) return PREVIEW_APP_INFO;
  return invoke<AppInfo>("get_app_info");
}

export async function getDbHealth(): Promise<DbHealth> {
  if (!isTauriRuntime()) return PREVIEW_DB_HEALTH;
  return invoke<DbHealth>("get_db_health");
}

export async function getCacheStats(): Promise<CacheStats> {
  if (!isTauriRuntime()) return PREVIEW_CACHE_STATS;
  return invoke<CacheStats>("get_cache_stats");
}

export async function getAuthState(): Promise<AuthState> {
  if (!isTauriRuntime()) return PREVIEW_AUTH_STATE;
  return invoke<AuthState>("get_auth_state");
}

export async function startGoogleSignIn(): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Google sign-in opens a native window in the Tauri desktop app.");
  }
  return invoke<void>("start_google_sign_in");
}

export async function refreshAccount(): Promise<AuthState> {
  if (!isTauriRuntime()) return PREVIEW_AUTH_STATE;
  return invoke<AuthState>("refresh_account");
}

export async function signOut(): Promise<AuthState> {
  if (!isTauriRuntime()) return PREVIEW_AUTH_STATE;
  return invoke<AuthState>("sign_out");
}

export async function onAuthStateChanged(
  handler: (state: AuthState) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AuthState>("auth:state-changed", (event) => {
    handler(event.payload);
  });
}

const PREVIEW_FEED_RESPONSE: FeedResponse = {
  videos: [],
  continuation: null,
  source: "empty",
  isStale: false,
  fetchedAt: null,
  latencyMs: 0.2,
};

export async function getHomeFeed(forceRefresh = false): Promise<FeedResponse> {
  if (!isTauriRuntime()) return PREVIEW_FEED_RESPONSE;
  return invoke<FeedResponse>("get_home_feed", { forceRefresh });
}

export async function loadMoreHomeFeed(continuation: string): Promise<FeedResponse> {
  if (!isTauriRuntime()) return PREVIEW_FEED_RESPONSE;
  return invoke<FeedResponse>("load_more_home_feed", { continuation });
}

export async function onHomeFeedUpdated(
  handler: (feed: FeedResponse) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<FeedResponse>("feed:home-updated", (event) => {
    handler(event.payload);
  });
}

export const ROADMAP_MILESTONES: RoadmapMilestone[] = [
  {
    version: "v0.1.0",
    title: "Foundation & Versioning",
    focus: "Tauri v2 + Rust workspace + React TS + L1 moka / L2 SQLite WAL + live version badge",
    status: "done",
  },
  {
    version: "v0.2.0",
    title: "1-Click Google Onboarding",
    focus: "Isolated Google Sign-In, OS Keychain storage, Premium entitlement detection",
    status: "done",
  },
  {
    version: "v0.3.0",
    title: "Rust InnerTube & Cache",
    focus: "HTTP/2 InnerTube client + Stale-While-Revalidate cache (<100ms feeds)",
    status: "done",
  },
  {
    version: "v0.4.0",
    title: "Fast Player & Premium",
    focus: "Local Rust stream proxy, MSE player, 1080p Premium & 4K AV1/VP9 + Opus",
    status: "planned",
  },
  {
    version: "v0.5.0",
    title: "Subscriptions & Channels",
    focus: "Account subscriptions feed, sidebar channel list, channel tabs",
    status: "planned",
  },
  {
    version: "v0.6.0",
    title: "Watch History & Channel Progress",
    focus: "FEhistory view, per-channel watched filters, two-way watchtime sync",
    status: "planned",
  },
  {
    version: "v0.7.0",
    title: "Search, Playlists & Queue",
    focus: "Instant search, Watch Later / Liked playlists, Cmd+K palette",
    status: "planned",
  },
  {
    version: "v0.8.0",
    title: "Extreme Speed Optimization",
    focus: "Hover stream prefetch, virtualized grids, strict latency/memory budgets",
    status: "planned",
  },
  {
    version: "v0.9.0",
    title: "Updater & Resilience",
    focus: "In-app version updater, changelog viewer, InnerTube client resilience",
    status: "planned",
  },
  {
    version: "v1.0.0",
    title: "Stable Production Release",
    focus: "Cross-platform signed builds, CI/CD release automation",
    status: "planned",
  },
];
