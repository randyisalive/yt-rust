import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import changelogRaw from "../../CHANGELOG.md?raw";
import type {
  AccessLockStatus,
  AiChannelPlaylist,
  AiCheckResult,
  AppInfo,
  AuthState,
  BandwidthStats,
  BlockedChannel,
  CacheStats,
  CachedVideoEntry,
  Channel,
  ChannelPageResponse,
  CodeStats,
  CommentItem,
  DataImportSummary,
  DataResetSummary,
  DbHealth,
  FeedResponse,
  FlaggedAiChannel,
  GoogleImportOptions,
  GoogleImportProgress,
  GoogleImportStatus,
  HistoryGroup,
  LocalPlaylist,
  MutedTopic,
  PipClosedPayload,
  PipPayload,
  PlaybackStreamSet,
  ProxyStats,
  ResourceSnapshot,
  RoadmapMilestone,
  RouterTestResult,
  SmartCacheConfig,
  SmartCacheStatus,
  SmartDownloadRunResult,
  ThumbnailCacheStats,
  UserStats,
  VideoSummary,
  WatchProgress,
  YoutubeDataExport,
} from "../types/app";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function handleLockedResponse(status: number, errBody: { locked?: boolean; error?: string }): void {
  if (status === 401 && (errBody?.locked || errBody?.error === "LOCKED") && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("yt-rust:locked"));
  }
}

// REST helpers for self-hosted Docker / `yt-server` web deployment mode.
async function apiFetch(path: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error(
      "Cannot reach yt-rust API server. Make sure `npm run tauri dev` or `yt-server` is running.",
    );
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    handleLockedResponse(res.status, errBody);
    if ((res.status === 502 || res.status === 503 || res.status === 504) && !errBody?.error) {
      throw new Error("yt-rust API server is starting or unreachable on localhost:3010.");
    }
    throw new Error(errBody?.error || `HTTP ${res.status}`);
  }
  return res;
}

async function apiGet<T>(path: string): Promise<T> {
  const res = await apiFetch(path, {
    headers: { Accept: "application/json" },
    credentials: "same-origin",
  });
  return res.json() as Promise<T>;
}

async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return res.json() as Promise<T>;
}

async function apiDelete<T>(path: string): Promise<T> {
  const res = await apiFetch(path, {
    method: "DELETE",
    headers: { Accept: "application/json" },
    credentials: "same-origin",
  });
  return res.json() as Promise<T>;
}

const PREVIEW_APP_INFO: AppInfo = {
  name: "yt-rust",
  version: "0.8.12",
  displayVersion: "v0.8.12-web",
  gitSha: "web",
  buildProfile: "preview",
  buildDate: "Web mode",
  target: "web",
  dataDir: "/data",
  logDir: "/app/logs",
  schemaVersion: 7,
};

const PREVIEW_DB_HEALTH: DbHealth = {
  path: ":preview:",
  journalMode: "WAL",
  synchronousMode: "NORMAL",
  schemaVersion: 7,
  pageCount: 0,
  sizeBytes: 0,
  counts: { accounts: 0, channels: 0, videos: 0, feedItems: 0, watchProgress: 0 },
  isHealthy: true,
};

const PREVIEW_CACHE_STATS: CacheStats = {
  feedEntries: 0,
  playerEntries: 0,
  hits: 0,
  misses: 0,
  hitRatePercent: 0,
};

const PREVIEW_AUTH_STATE: AuthState = {
  isAuthenticated: false,
  account: null,
  accounts: [],
  hasKeychainSession: false,
};

const PREVIEW_FEED_RESPONSE: FeedResponse = {
  videos: [],
  continuation: null,
  source: "empty",
  isStale: false,
  fetchedAt: null,
  latencyMs: 0,
};

// App / Diagnostics
export async function getAppInfo(): Promise<AppInfo> {
  if (isTauriRuntime()) return invoke<AppInfo>("get_app_info");
  return apiGet<AppInfo>("/api/app_info").catch(() => PREVIEW_APP_INFO);
}
export async function getDbHealth(): Promise<DbHealth> {
  if (isTauriRuntime()) return invoke<DbHealth>("get_db_health");
  return apiGet<DbHealth>("/api/db_health").catch(() => PREVIEW_DB_HEALTH);
}
export async function getCacheStats(): Promise<CacheStats> {
  if (isTauriRuntime()) return invoke<CacheStats>("get_cache_stats");
  return apiGet<CacheStats>("/api/cache_stats").catch(() => PREVIEW_CACHE_STATS);
}
export async function getThumbnailCacheStats(): Promise<ThumbnailCacheStats> {
  if (isTauriRuntime()) return invoke<ThumbnailCacheStats>("get_thumbnail_cache_stats");
  return apiGet<ThumbnailCacheStats>("/api/thumbnail_cache_stats").catch(() => ({
    directory: "",
    fileCount: 0,
    totalBytes: 0,
    maxBytes: 200 * 1024 * 1024,
  }));
}
export async function getUserStats(): Promise<UserStats> {
  if (isTauriRuntime()) return invoke<UserStats>("get_user_stats");
  return apiGet<UserStats>("/api/user_stats").catch(() => ({
    totalWatchedSeconds: 0,
    videosCompleted: 0,
    videosInProgress: 0,
    avgCompletionPercent: 0,
    totalCachedVideos: 0,
    aiFlaggedVideos: 0,
    subscribedChannels: 0,
    liveChannels: 0,
    channelsWithNew: 0,
    appLaunches: 1,
    videosOpened: 0,
    dbSizeBytes: 0,
    topChannels: [],
    last7Days: [],
  }));
}
export async function getBandwidthStats(): Promise<BandwidthStats | null> {
  if (isTauriRuntime()) return invoke<BandwidthStats>("get_bandwidth_stats").catch(() => null);
  return apiGet<BandwidthStats>("/api/bandwidth").catch(() => null);
}
export async function resetBandwidthStats(): Promise<BandwidthStats | null> {
  if (isTauriRuntime()) return invoke<BandwidthStats>("reset_bandwidth_stats").catch(() => null);
  return apiPost<BandwidthStats>("/api/bandwidth/reset").catch(() => null);
}
export async function recordVideoOpen(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<number>("record_video_open").catch(() => {});
    return;
  }
  await apiPost("/api/record_video_open").catch(() => {});
}
export async function logResourceStats(reason = "manual"): Promise<ResourceSnapshot | null> {
  const perf = performance as Performance & { memory?: { usedJSHeapSize?: number } };
  const heapBytes = perf.memory?.usedJSHeapSize;
  const jsHeapMb = typeof heapBytes === "number" ? heapBytes / (1024 * 1024) : null;
  if (isTauriRuntime()) {
    return invoke<ResourceSnapshot>("log_resource_stats", { reason, jsHeapMb }).catch(() => null);
  }
  return apiPost<ResourceSnapshot>("/api/resource_stats", { reason, jsHeapMb }).catch(() => null);
}
export async function clearAppCache(): Promise<void> {
  if (isTauriRuntime()) return invoke<void>("clear_app_cache");
  await apiPost("/api/clear_cache").catch(() => {});
}
export async function checkVideosAiBatch(
  items: Array<{ videoId: string; channelId: string | null; title: string }>,
): Promise<AiCheckResult[]> {
  if (items.length === 0) return [];
  if (isTauriRuntime()) return invoke<AiCheckResult[]>("check_videos_ai_batch", { items }).catch(() => []);
  return apiPost<AiCheckResult[]>("/api/ai/check_batch", items).catch(() => []);
}
export async function reportVideoAi(videoId: string, report: -1 | 0 | 1): Promise<AiCheckResult> {
  if (isTauriRuntime()) return invoke<AiCheckResult>("report_video_ai", { videoId, report });
  return apiPost<AiCheckResult>("/api/ai/report", { videoId, report });
}
export async function flagChannelAi(
  channelId: string,
  title: string,
  flagged: boolean,
): Promise<FlaggedAiChannel[]> {
  if (isTauriRuntime()) return invoke<FlaggedAiChannel[]>("flag_channel_ai", { channelId, title, flagged });
  return apiPost<FlaggedAiChannel[]>("/api/ai/flag_channel", { channelId, title, flagged }).catch(() => []);
}
export async function listFlaggedAiChannels(): Promise<FlaggedAiChannel[]> {
  if (isTauriRuntime()) return invoke<FlaggedAiChannel[]>("list_flagged_ai_channels").catch(() => []);
  return apiGet<FlaggedAiChannel[]>("/api/ai/channels").catch(() => []);
}
export async function getChangelog(): Promise<string> {
  if (isTauriRuntime()) return invoke<string>("get_changelog");
  return changelogRaw;
}
export async function getCodeStats(): Promise<CodeStats> {
  if (!isTauriRuntime()) {
    return {
      totalFiles: 0,
      totalLines: 0,
      totalBytes: 0,
      languages: [],
      scannedRoot: "(open in Tauri desktop app for live workspace scan)",
    };
  }
  return invoke<CodeStats>("get_code_stats");
}

// Native macOS Now Playing, Menu Bar, Media Keys & Deep Links
export function isMacDesktop(): boolean {
  return (
    isTauriRuntime() &&
    typeof navigator !== "undefined" &&
    navigator.userAgent.toLowerCase().includes("mac")
  );
}
export async function updateNowPlaying(params: {
  title: string;
  author: string;
  thumbnailUrl: string | null;
  isPlaying: boolean;
  durationSeconds: number | null;
}): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("update_now_playing", params).catch(() => {});
}
export async function clearNowPlaying(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("clear_now_playing").catch(() => {});
}
export async function onMenuAction(handler: (action: string) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("menu:action", (event) => handler(event.payload));
}
export async function onMediaControl(handler: (control: string) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("media:control", (event) => handler(event.payload));
}
export async function onDeepLinkOpenVideo(handler: (videoId: string) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("app:open-video", (event) => handler(event.payload));
}
export async function getPipState(): Promise<PipPayload | null> {
  if (!isTauriRuntime()) return null;
  return invoke<PipPayload | null>("get_pip_state").catch(() => null);
}
export async function updatePipTime(currentTime: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("update_pip_time", { currentTime }).catch(() => {});
}
export async function openNativePip(params: {
  videoId: string;
  title: string;
  author: string;
  startSeconds: number;
}): Promise<PipPayload> {
  if (!isTauriRuntime()) {
    throw new Error("Native Picture-in-Picture is only available in the desktop app.");
  }
  return invoke<PipPayload>("open_native_pip", params);
}
export async function closeNativePip(
  expandMain: boolean,
  currentTime?: number | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("close_native_pip", {
    expandMain,
    currentTime: typeof currentTime === "number" && Number.isFinite(currentTime) ? currentTime : null,
  });
}
export async function onPipLoad(handler: (payload: PipPayload) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PipPayload>("pip:load", (event) => handler(event.payload));
}
export async function onPipClosed(
  handler: (payload: PipClosedPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PipClosedPayload>("pip:closed", (event) => handler(event.payload));
}

// Local Accounts & Ephemeral Google Data Import
export async function getAuthState(): Promise<AuthState> {
  if (isTauriRuntime()) return invoke<AuthState>("get_auth_state");
  return apiGet<AuthState>("/api/auth").catch(() => PREVIEW_AUTH_STATE);
}
export async function createLocalAccount(params: {
  displayName: string;
  handle?: string | null;
  avatarUrl?: string | null;
}): Promise<AuthState> {
  if (isTauriRuntime()) {
    return invoke<AuthState>("create_local_account", {
      displayName: params.displayName,
      handle: params.handle ?? null,
      avatarUrl: params.avatarUrl ?? null,
    });
  }
  return apiPost<AuthState>("/api/auth/local", params);
}
export async function updateLocalAccount(params: {
  displayName: string;
  handle?: string | null;
  avatarUrl?: string | null;
}): Promise<AuthState> {
  if (isTauriRuntime()) {
    return invoke<AuthState>("update_local_account", {
      displayName: params.displayName,
      handle: params.handle ?? null,
      avatarUrl: params.avatarUrl ?? null,
    });
  }
  return apiPost<AuthState>("/api/auth/profile", params);
}
export async function switchAccount(accountId: string): Promise<AuthState> {
  if (isTauriRuntime()) return invoke<AuthState>("switch_account", { accountId });
  return apiPost<AuthState>("/api/auth/switch", { accountId });
}
export async function removeAccount(accountId: string): Promise<AuthState> {
  if (isTauriRuntime()) return invoke<AuthState>("remove_account", { accountId });
  return apiPost<AuthState>("/api/auth/remove", { accountId });
}
export async function signOut(): Promise<AuthState> {
  if (isTauriRuntime()) return invoke<AuthState>("sign_out");
  return apiPost<AuthState>("/api/auth/sign_out");
}
export async function startGoogleImportAuth(options?: GoogleImportOptions): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("COOKIE_IMPORT_REQUIRED");
  }
  return invoke<void>("start_google_import_auth", { options: options ?? null });
}
export async function startGoogleImportWithCookies(
  cookieHeader: string,
  options?: GoogleImportOptions,
): Promise<void> {
  if (isTauriRuntime()) {
    return invoke<void>("start_google_import_with_cookies", {
      cookieHeader,
      options: options ?? null,
    });
  }
  await apiPost<GoogleImportStatus>("/api/google_import/start", { cookieHeader, options });
}
export async function getGoogleImportStatus(): Promise<GoogleImportStatus> {
  if (isTauriRuntime()) return invoke<GoogleImportStatus>("get_google_import_status");
  return apiGet<GoogleImportStatus>("/api/google_import/status").catch(() => ({
    active: null,
    lastImport: null,
  }));
}
export async function cancelGoogleImport(): Promise<boolean> {
  if (isTauriRuntime()) return invoke<boolean>("cancel_google_import");
  const res = await apiPost<{ cancelled: boolean }>("/api/google_import/cancel").catch(() => ({
    cancelled: false,
  }));
  return res.cancelled;
}
export async function onGoogleImportProgress(
  handler: (progress: GoogleImportProgress) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<GoogleImportProgress>("import:progress", (event) => handler(event.payload));
}
export async function onAuthStateChanged(
  handler: (state: AuthState) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AuthState>("auth:state-changed", (event) => handler(event.payload));
}

// Home Feed & Recommendation Feedback
export async function getHomeFeed(forceRefresh = false): Promise<FeedResponse> {
  if (isTauriRuntime()) return invoke<FeedResponse>("get_home_feed", { forceRefresh });
  return apiGet<FeedResponse>(`/api/feed/home?forceRefresh=${forceRefresh}`).catch(
    () => PREVIEW_FEED_RESPONSE,
  );
}
export async function loadMoreHomeFeed(continuation: string): Promise<FeedResponse> {
  if (isTauriRuntime()) return invoke<FeedResponse>("load_more_home_feed", { continuation });
  return apiPost<FeedResponse>("/api/feed/home/more", { continuation });
}
export async function markNotInterested(
  videoId: string,
  channelId: string | null,
  reason?: string | null,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("mark_not_interested", {
      videoId,
      channelId,
      reason: reason ?? null,
    });
    return;
  }
  await apiPost("/api/feed/not_interested", { videoId, channelId, reason: reason ?? null });
}
export async function setBlockedChannel(
  channelId: string,
  title: string,
  blocked: boolean,
): Promise<BlockedChannel[]> {
  if (isTauriRuntime()) {
    return invoke<BlockedChannel[]>("set_blocked_channel", { channelId, title, blocked });
  }
  return apiPost<BlockedChannel[]>("/api/feed/block_channel", { channelId, title, blocked });
}
export async function listBlockedChannels(): Promise<BlockedChannel[]> {
  if (isTauriRuntime()) return invoke<BlockedChannel[]>("list_blocked_channels").catch(() => []);
  return apiGet<BlockedChannel[]>("/api/feed/blocked_channels").catch(() => []);
}
export async function recordFeedClick(videoId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("record_feed_click", { videoId }).catch(() => {});
    return;
  }
  await apiPost("/api/feed/click", { videoId }).catch(() => {});
}
export async function listLocalPlaylists(): Promise<LocalPlaylist[]> {
  if (isTauriRuntime()) return invoke<LocalPlaylist[]>("list_local_playlists").catch(() => []);
  return apiGet<LocalPlaylist[]>("/api/playlists").catch(() => []);
}
export async function getLocalPlaylist(playlistId: string): Promise<VideoSummary[]> {
  if (isTauriRuntime()) return invoke<VideoSummary[]>("get_local_playlist", { playlistId });
  return apiGet<VideoSummary[]>(`/api/playlists/${encodeURIComponent(playlistId)}`);
}
export async function createLocalPlaylist(
  title: string,
  description?: string | null,
): Promise<LocalPlaylist[]> {
  if (isTauriRuntime()) {
    return invoke<LocalPlaylist[]>("create_local_playlist", {
      title,
      description: description ?? null,
    });
  }
  return apiPost<LocalPlaylist[]>("/api/playlists", { title, description: description ?? null });
}
export async function addToLocalPlaylist(
  playlistId: string,
  video: VideoSummary,
): Promise<LocalPlaylist[]> {
  if (isTauriRuntime()) {
    return invoke<LocalPlaylist[]>("add_to_local_playlist", { playlistId, video });
  }
  return apiPost<LocalPlaylist[]>(`/api/playlists/${encodeURIComponent(playlistId)}/items`, {
    video,
  });
}
export async function removeFromLocalPlaylist(
  playlistId: string,
  videoId: string,
): Promise<VideoSummary[]> {
  if (isTauriRuntime()) {
    return invoke<VideoSummary[]>("remove_from_local_playlist", { playlistId, videoId });
  }
  return apiDelete<VideoSummary[]>(
    `/api/playlists/${encodeURIComponent(playlistId)}/items/${encodeURIComponent(videoId)}`,
  );
}
export async function deleteLocalPlaylist(playlistId: string): Promise<LocalPlaylist[]> {
  if (isTauriRuntime()) return invoke<LocalPlaylist[]>("delete_local_playlist", { playlistId });
  return apiDelete<LocalPlaylist[]>(`/api/playlists/${encodeURIComponent(playlistId)}`);
}
export async function onHomeFeedUpdated(
  handler: (feed: FeedResponse) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<FeedResponse>("feed:home-updated", (event) => handler(event.payload));
}

// Player, Preview & Embed Server
export async function resolveVideoPlayer(
  videoId: string,
  forceRefresh = false,
): Promise<PlaybackStreamSet> {
  if (isTauriRuntime()) return invoke<PlaybackStreamSet>("resolve_video_player", { videoId, forceRefresh });
  return apiGet<PlaybackStreamSet>(`/api/player/${encodeURIComponent(videoId)}`);
}
export async function prefetchVideo(videoId: string): Promise<boolean> {
  if (isTauriRuntime()) return invoke<boolean>("prefetch_video", { videoId }).catch(() => false);
  return apiPost<boolean>(`/api/player/${encodeURIComponent(videoId)}/prefetch`).catch(() => false);
}

let cachedProxyBaseUrl: string | null = null;
let proxyBaseUrlPromise: Promise<string | null> | null = null;

export async function getProxyBaseUrl(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return typeof window !== "undefined" ? window.location.origin : null;
  }
  if (cachedProxyBaseUrl) return cachedProxyBaseUrl;
  if (!proxyBaseUrlPromise) {
    proxyBaseUrlPromise = invoke<string>("get_proxy_base_url")
      .then((url) => {
        cachedProxyBaseUrl = url;
        return url;
      })
      .catch(() => {
        proxyBaseUrlPromise = null;
        return null;
      });
  }
  return proxyBaseUrlPromise;
}

export async function getProxyStats(): Promise<ProxyStats | null> {
  if (!isTauriRuntime()) return null;
  return invoke<ProxyStats>("get_proxy_stats").catch(() => null);
}

export async function getPreviewStreamUrl(videoId: string): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("get_preview_stream_url", { videoId }).catch(() => null);
  }
  return apiGet<string | null>(`/api/preview/${encodeURIComponent(videoId)}`).catch(() => null);
}

// Subscriptions & Channels
export async function getSubscriptionsFeed(forceRefresh = false): Promise<FeedResponse> {
  if (isTauriRuntime()) return invoke<FeedResponse>("get_subscriptions_feed", { forceRefresh });
  return apiGet<FeedResponse>(`/api/feed/subscriptions?forceRefresh=${forceRefresh}`).catch(
    () => PREVIEW_FEED_RESPONSE,
  );
}
export async function loadMoreSubscriptionsFeed(continuation: string): Promise<FeedResponse> {
  if (isTauriRuntime()) return invoke<FeedResponse>("load_more_subscriptions_feed", { continuation });
  return apiPost<FeedResponse>("/api/feed/subscriptions/more", { continuation });
}
export async function getGuideChannels(forceRefresh = false): Promise<Channel[]> {
  if (isTauriRuntime()) return invoke<Channel[]>("get_guide_channels", { forceRefresh });
  return apiGet<Channel[]>(`/api/guide?forceRefresh=${forceRefresh}`).catch(() => []);
}
export async function getChannelPage(
  channelId: string,
  tab = "videos",
  continuation?: string | null,
): Promise<ChannelPageResponse> {
  if (isTauriRuntime()) {
    return invoke<ChannelPageResponse>("get_channel_page", {
      channelId,
      tab,
      continuation: continuation ?? null,
    });
  }
  const qs = new URLSearchParams({ tab });
  if (continuation) qs.set("continuation", continuation);
  return apiGet<ChannelPageResponse>(`/api/channel/${encodeURIComponent(channelId)}?${qs.toString()}`);
}
export async function setChannelSubscription(
  channelId: string,
  subscribe: boolean,
): Promise<boolean> {
  if (isTauriRuntime()) return invoke<boolean>("set_channel_subscription", { channelId, subscribe });
  return apiPost<boolean>(`/api/channel/${encodeURIComponent(channelId)}/subscribe`, { subscribe });
}
export async function generateAiChannelPlaylist(params: {
  channelId: string;
  channelTitle: string;
  prompt?: string | null;
}): Promise<AiChannelPlaylist> {
  const language =
    typeof navigator !== "undefined" && navigator.language ? navigator.language : null;
  if (isTauriRuntime()) {
    return invoke<AiChannelPlaylist>("generate_ai_channel_playlist", {
      channelId: params.channelId,
      channelTitle: params.channelTitle,
      prompt: params.prompt ?? null,
      language,
    });
  }
  return apiPost<AiChannelPlaylist>(
    `/api/channel/${encodeURIComponent(params.channelId)}/ai_playlist`,
    {
      channelTitle: params.channelTitle,
      prompt: params.prompt ?? null,
      language,
    },
  );
}
export async function deleteAiChannelPlaylist(
  channelId: string,
  playlistId: string,
): Promise<AiChannelPlaylist[]> {
  if (isTauriRuntime()) {
    return invoke<AiChannelPlaylist[]>("delete_ai_channel_playlist", {
      channelId,
      playlistId,
    });
  }
  return apiDelete<AiChannelPlaylist[]>(
    `/api/channel/${encodeURIComponent(channelId)}/ai_playlist/${encodeURIComponent(playlistId)}`,
  );
}

// History & Two-Way Watchtime Sync
export async function getWatchHistory(forceRefresh = false): Promise<HistoryGroup[]> {
  if (isTauriRuntime()) return invoke<HistoryGroup[]>("get_watch_history", { forceRefresh });
  return apiGet<HistoryGroup[]>("/api/history").catch(() => []);
}
export async function reportWatchProgress(params: {
  videoId: string;
  channelId: string | null;
  title?: string | null;
  channelTitle?: string | null;
  thumbnailUrl?: string | null;
  durationText?: string | null;
  watchedSeconds: number;
  durationSeconds: number;
  watchtimeUrl: string | null;
  isFinal: boolean;
}): Promise<WatchProgress> {
  if (isTauriRuntime()) return invoke<WatchProgress>("report_watch_progress", params);
  return apiPost<WatchProgress>("/api/history/progress", params);
}
export async function markVideoWatched(
  videoId: string,
  channelId: string | null,
  durationSeconds: number,
  watched: boolean,
): Promise<WatchProgress> {
  if (isTauriRuntime()) {
    return invoke<WatchProgress>("mark_video_watched", {
      videoId,
      channelId,
      durationSeconds,
      watched,
    });
  }
  return apiPost<WatchProgress>("/api/history/mark", {
    videoId,
    channelId,
    durationSeconds,
    watched,
  });
}
export async function removeHistoryItem(videoId: string): Promise<void> {
  if (isTauriRuntime()) return invoke<void>("remove_history_item", { videoId });
  await apiDelete(`/api/history/${encodeURIComponent(videoId)}`).catch(() => {});
}
export async function getVideoProgress(videoId: string): Promise<WatchProgress | null> {
  if (isTauriRuntime()) return invoke<WatchProgress | null>("get_video_progress", { videoId });
  return apiGet<WatchProgress | null>(`/api/history/progress/${encodeURIComponent(videoId)}`).catch(
    () => null,
  );
}

// Search, Playlists, Ratings, Comments, Want to Watch & Muted Topics
export async function searchYouTube(
  query: string,
  filterParams?: string | null,
  continuation?: string | null,
): Promise<FeedResponse> {
  if (isTauriRuntime()) {
    return invoke<FeedResponse>("search_youtube", {
      query,
      filterParams: filterParams ?? null,
      continuation: continuation ?? null,
    });
  }
  const qs = new URLSearchParams({ query });
  if (filterParams) qs.set("filterParams", filterParams);
  if (continuation) qs.set("continuation", continuation);
  return apiGet<FeedResponse>(`/api/search?${qs.toString()}`).catch(() => PREVIEW_FEED_RESPONSE);
}
export async function getSearchSuggestions(query: string): Promise<string[]> {
  if (isTauriRuntime()) return invoke<string[]>("get_search_suggestions", { query });
  return apiGet<string[]>(`/api/search/suggestions?query=${encodeURIComponent(query)}`).catch(
    () => [],
  );
}
export async function getLibraryPlaylist(playlistId: string): Promise<FeedResponse> {
  if (isTauriRuntime()) return invoke<FeedResponse>("get_library_playlist", { playlistId });
  return apiGet<FeedResponse>(`/api/library/${encodeURIComponent(playlistId)}`).catch(
    () => PREVIEW_FEED_RESPONSE,
  );
}
export async function rateVideo(
  videoId: string,
  rating: "LIKE" | "DISLIKE" | "INDIFFERENT",
): Promise<void> {
  if (isTauriRuntime()) return invoke<void>("rate_video", { videoId, rating });
  await apiPost("/api/rate", { videoId, rating }).catch(() => {});
}
export async function getVideoRating(
  videoId: string,
): Promise<"LIKE" | "DISLIKE" | "INDIFFERENT"> {
  const res = isTauriRuntime()
    ? await invoke<string>("get_video_rating", { videoId }).catch(() => "INDIFFERENT")
    : await apiGet<string>(`/api/rate/${encodeURIComponent(videoId)}`).catch(() => "INDIFFERENT");
  if (res === "LIKE" || res === "DISLIKE") return res;
  return "INDIFFERENT";
}
export async function getVideoComments(videoId: string): Promise<CommentItem[]> {
  if (isTauriRuntime()) return invoke<CommentItem[]>("get_video_comments", { videoId });
  return apiGet<CommentItem[]>(`/api/comments/${encodeURIComponent(videoId)}`).catch(() => []);
}
export async function setWantToWatch(video: VideoSummary, want: boolean): Promise<string[]> {
  if (isTauriRuntime()) return invoke<string[]>("set_want_to_watch", { video, want });
  return apiPost<string[]>("/api/want_to_watch", { video, want }).catch(() => []);
}
export async function getWantToWatch(): Promise<VideoSummary[]> {
  if (isTauriRuntime()) return invoke<VideoSummary[]>("get_want_to_watch").catch(() => []);
  return apiGet<VideoSummary[]>("/api/want_to_watch").catch(() => []);
}
export async function getWantToWatchIds(): Promise<string[]> {
  if (isTauriRuntime()) return invoke<string[]>("get_want_to_watch_ids").catch(() => []);
  return apiGet<string[]>("/api/want_to_watch/ids").catch(() => []);
}
export async function getVideoRecommendations(
  videoId: string,
  continuation?: string | null,
): Promise<FeedResponse> {
  if (isTauriRuntime()) {
    return invoke<FeedResponse>("get_video_recommendations", {
      videoId,
      continuation: continuation ?? null,
    }).catch(() => PREVIEW_FEED_RESPONSE);
  }
  const qs = continuation ? `?continuation=${encodeURIComponent(continuation)}` : "";
  return apiGet<FeedResponse>(`/api/recommendations/${encodeURIComponent(videoId)}${qs}`).catch(
    () => PREVIEW_FEED_RESPONSE,
  );
}
export async function addMutedTopic(
  topic: string,
  sourceVideoId?: string | null,
): Promise<MutedTopic[]> {
  if (isTauriRuntime()) {
    return invoke<MutedTopic[]>("add_muted_topic", {
      topic,
      sourceVideoId: sourceVideoId ?? null,
    });
  }
  return apiPost<MutedTopic[]>("/api/muted_topics", { topic, sourceVideoId: sourceVideoId ?? null });
}
export async function removeMutedTopic(topic: string): Promise<MutedTopic[]> {
  if (isTauriRuntime()) return invoke<MutedTopic[]>("remove_muted_topic", { topic });
  return apiDelete<MutedTopic[]>(`/api/muted_topics?topic=${encodeURIComponent(topic)}`);
}
export async function listMutedTopics(): Promise<MutedTopic[]> {
  if (isTauriRuntime()) return invoke<MutedTopic[]>("list_muted_topics").catch(() => []);
  return apiGet<MutedTopic[]>("/api/muted_topics").catch(() => []);
}

// Smart Video Cache (AI 9router)
export async function getSmartCacheStatus(): Promise<SmartCacheStatus | null> {
  if (isTauriRuntime()) return invoke<SmartCacheStatus>("get_smart_cache_status").catch(() => null);
  return apiGet<SmartCacheStatus>("/api/smart_cache/status").catch(() => null);
}
export async function saveSmartCacheConfig(config: SmartCacheConfig): Promise<SmartCacheConfig> {
  if (isTauriRuntime()) return invoke<SmartCacheConfig>("save_smart_cache_config", { config });
  return apiPost<SmartCacheConfig>("/api/smart_cache/config", config);
}
export async function test9RouterConnection(config?: SmartCacheConfig): Promise<RouterTestResult> {
  if (isTauriRuntime()) {
    return invoke<RouterTestResult>("test_9router_connection", { config: config ?? null });
  }
  return apiPost<RouterTestResult>("/api/smart_cache/test_router", config);
}
export async function runSmartDownload(): Promise<SmartDownloadRunResult> {
  const language =
    typeof navigator !== "undefined" && navigator.language ? navigator.language : null;
  if (isTauriRuntime()) {
    return invoke<SmartDownloadRunResult>("run_smart_download", { language });
  }
  return apiPost<SmartDownloadRunResult>("/api/smart_cache/run", { language });
}
export async function cacheVideoNow(video: VideoSummary): Promise<CachedVideoEntry> {
  if (isTauriRuntime()) return invoke<CachedVideoEntry>("cache_video_now", { video });
  return apiPost<CachedVideoEntry>("/api/smart_cache/download", { video });
}
export async function deleteCachedVideo(videoId: string): Promise<SmartCacheStatus> {
  if (isTauriRuntime()) return invoke<SmartCacheStatus>("delete_cached_video", { videoId });
  return apiDelete<SmartCacheStatus>(`/api/smart_cache/${encodeURIComponent(videoId)}`);
}
export async function clearSmartVideoCache(): Promise<SmartCacheStatus> {
  if (isTauriRuntime()) return invoke<SmartCacheStatus>("clear_smart_video_cache");
  return apiPost<SmartCacheStatus>("/api/smart_cache/clear");
}
export async function getCachedVideoUrl(videoId: string): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("get_cached_video_url", { videoId }).catch(() => null);
  }
  return `/api/smart_cache/stream/${encodeURIComponent(videoId)}`;
}

// Access Lock (PIN / Password)
export async function getAccessLockStatus(): Promise<AccessLockStatus> {
  if (isTauriRuntime()) {
    return invoke<AccessLockStatus>("get_access_lock_status").catch(() => ({
      enabled: false,
      unlocked: true,
      mode: "pin",
      autoLockMinutes: 0,
      envManaged: false,
    }));
  }
  return apiGet<AccessLockStatus>("/api/lock/status").catch(() => ({
    enabled: false,
    unlocked: true,
    mode: "pin",
    autoLockMinutes: 0,
    envManaged: false,
  }));
}
export async function unlockAccessLock(secret: string): Promise<AccessLockStatus> {
  if (isTauriRuntime()) return invoke<AccessLockStatus>("unlock_access_lock", { secret });
  return apiPost<AccessLockStatus>("/api/lock/unlock", { secret });
}
export async function lockAccessNow(): Promise<AccessLockStatus> {
  if (isTauriRuntime()) return invoke<AccessLockStatus>("lock_access_now");
  return apiPost<AccessLockStatus>("/api/lock/lock");
}
export async function configureAccessLock(params: {
  currentSecret?: string | null;
  newSecret: string;
  mode: "pin" | "password";
  autoLockMinutes: number;
}): Promise<AccessLockStatus> {
  if (isTauriRuntime()) {
    return invoke<AccessLockStatus>("configure_access_lock", {
      currentSecret: params.currentSecret ?? null,
      newSecret: params.newSecret,
      mode: params.mode,
      autoLockMinutes: params.autoLockMinutes,
    });
  }
  return apiPost<AccessLockStatus>("/api/lock/configure", {
    currentSecret: params.currentSecret ?? null,
    newSecret: params.newSecret,
    mode: params.mode,
    autoLockMinutes: params.autoLockMinutes,
  });
}
export async function disableAccessLock(currentSecret?: string | null): Promise<AccessLockStatus> {
  if (isTauriRuntime()) {
    return invoke<AccessLockStatus>("disable_access_lock", {
      currentSecret: currentSecret ?? null,
    });
  }
  return apiPost<AccessLockStatus>("/api/lock/disable", {
    currentSecret: currentSecret ?? null,
  });
}

// Import / Export YouTube Data
export async function exportYoutubeData(
  preferences?: Record<string, unknown> | null,
): Promise<YoutubeDataExport> {
  if (isTauriRuntime()) {
    return invoke<YoutubeDataExport>("export_youtube_data", {
      preferences: preferences ?? null,
    });
  }
  return apiPost<YoutubeDataExport>("/api/data/export", {
    preferences: preferences ?? null,
  });
}

export async function exportSubscriptionsCsv(): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("export_subscriptions_csv");
  }
  const res = await fetch("/api/data/export_subscriptions_csv", {
    credentials: "same-origin",
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    handleLockedResponse(res.status, errBody);
    throw new Error(errBody?.error || `HTTP ${res.status}`);
  }
  return res.text();
}

export async function importYoutubeData(
  content: string,
  mode: "merge" | "replace" = "merge",
): Promise<DataImportSummary> {
  if (isTauriRuntime()) {
    return invoke<DataImportSummary>("import_youtube_data", { content, mode });
  }
  return apiPost<DataImportSummary>("/api/data/import", { content, mode });
}

export async function resetLocalAccountData(): Promise<DataResetSummary> {
  if (isTauriRuntime()) {
    return invoke<DataResetSummary>("reset_local_account_data");
  }
  return apiPost<DataResetSummary>("/api/data/reset");
}

export const ROADMAP_MILESTONES: RoadmapMilestone[] = [
  { version: "v0.1.0", title: "Foundation & Versioning", focus: "Tauri v2 + Rust workspace + React TS + L1 moka / L2 SQLite WAL + live version badge", status: "done" },
  { version: "v0.2.0", title: "1-Click Google Onboarding", focus: "Isolated Google Sign-In, OS Keychain / local session, Premium entitlement detection", status: "done" },
  { version: "v0.3.0", title: "Rust InnerTube & Cache", focus: "HTTP/2 InnerTube client + SQLite SWR cache (<100ms feeds)", status: "done" },
  { version: "v0.4.0", title: "Fast Player & Premium", focus: "Local Rust range proxy, custom player, 1080p Premium & 4K streams", status: "done" },
  { version: "v0.5.0", title: "Subscriptions & Channels", focus: "FEsubscriptions feed, sidebar channel list, channel tabs & subscribe toggle", status: "done" },
  { version: "v0.6.0", title: "Watch History & Channel Progress", focus: "FEhistory view, per-channel watched filters, two-way watchtime sync", status: "done" },
  { version: "v0.7.0", title: "Search, Playlists & Queue", focus: "Instant search, Watch Later / Liked playlists, comments, Cmd+K palette", status: "done" },
  { version: "v0.8.0", title: "Speed & UI/UX Multitasking", focus: "Hover prefetch, mini-player, universal PiP, scrollable navbars, mobile UX, infinite scroll, Home modes", status: "done" },
  { version: "v0.8.1", title: "macOS Native App Support", focus: "Overlay titlebar & vibrancy, AppKit menu bar & tray, Now Playing media keys, icon.icns, deep links", status: "done" },
  { version: "v0.8.2", title: "Keychain & Error 153 Fix", focus: "Zero-prompt local session store and localhost /embed wrapper eliminating Error 153", status: "done" },
  { version: "v0.8.3", title: "Settings, User Stats & AI Filter", focus: "Window drag fix, Settings page, YouTube & app usage stats, and AI video filter", status: "done" },
  { version: "v0.8.4", title: "AI Disclosure Detection Fix", focus: "Detect YouTube Made with AI via /next howThisWasMadeSectionViewModel with cached batch scan", status: "done" },
  { version: "v0.8.5", title: "Watch Sync, AI Engine & Switch Guard", focus: "IFrame watch history sync, multi-signal AI engine + self-report, and Switch Video popup", status: "done" },
  { version: "v0.8.6", title: "Want to Watch Tagging", focus: "1-click bookmark tagging across feeds & player with dedicated Library tab", status: "done" },
  { version: "v0.8.7", title: "AI Flag Modal, Preview & Proxy Cache", focus: "AI flag confirmation popup, smooth scrolling, Keep-Alive RAM-cached lookahead Rust proxy", status: "done" },
  { version: "v0.8.8", title: "Clean Preview, Topic Mute & Up Next", focus: "Control-free native <video> hover preview, Don't Recommend Topic filter & Watch recommendations", status: "done" },
  { version: "v0.8.9", title: "Black Screen & 403 PO-Token Fix", focus: "React hook crash fix + ErrorBoundary, 403 circuit breaker, 480p clean preview, auto-switch to Premium Player", status: "done" },
  { version: "v0.8.10", title: "Mini-Player Scale, Search History & Resource Log", focus: "Half-scale Mini-Player YouTube controls, search history + recommendation autocomplete, React.memo low-resource optimization & resources.log", status: "done" },
  { version: "v0.8.11", title: "Root Logs & Remove Rust Proxy Player", focus: "Write yt-rust.log & resources.log to <repo-root>/logs/, remove dual-element Rust Proxy player UI for a leaner single player", status: "done" },
  { version: "v0.8.12", title: "Card Menu UX, Multi-Account, Bandwidth & Docker", focus: "Labeled ⋮ action menus, switchable 2+ accounts, Stats for nerds (off by default), expand auto-scroll, bandwidth monitoring & Docker Compose server", status: "done" },
  { version: "v0.8.13", title: "Signed macOS Auto-Update Pipeline", focus: "Ed25519-signed GitHub Releases updater, Error 150 localhost fix, Docker build/log hardening & mobile player UX", status: "done" },
  { version: "v0.8.14", title: "Native macOS PiP & Updater Checker", focus: "Always-on-top Picture-in-Picture window (⌘⇧P) & live GitHub auto-updater status diagnostics", status: "done" },
  { version: "v0.8.15", title: "Automated Cloud Releases on main", focus: "GitHub Actions check-release guard, npm run bump & auto-publish on main version bumps", status: "done" },
  { version: "v0.8.16", title: "Smart Downloads (9router), Lock & Settings UX", focus: "AI 9router video caching, dedicated Smart Downloads page, PIN/Password lock, tabbed Settings, uploaded time & infinite recs scroll", status: "done" },
  { version: "v0.8.17", title: "Data Transfer, Download Fixes & Release DMG", focus: "YouTube JSON/CSV import & export, ANDROID_VR/yt-dlp fallback, system-language 9router prompts & guaranteed .dmg release assets", status: "done" },
  { version: "v0.8.18", title: "Channel Creator Playlists & AI Channel Playlists", focus: "Channel creator playlist parsing, 9router AI-curated playlists & Reset Local Account Data", status: "done" },
  { version: "v0.9.0", title: "Playlist Playback, Player UX & Channel Fix", focus: "Continuous playlist queue with auto-next/shuffle, Prev/Next/Share buttons, animated Collection pill, no Theater/sidebar version & Channel name fix", status: "done" },
  { version: "v1.0.0", title: "Stable Production Release", focus: "Signed cross-platform builds & final v1.0.0 release", status: "planned" },
];
