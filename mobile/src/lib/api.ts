import type {
  AiCheckResult,
  AppInfo,
  AuthState,
  BandwidthStats,
  Channel,
  ChannelPageResponse,
  CommentItem,
  FeedResponse,
  FlaggedAiChannel,
  HealthResponse,
  HistoryGroup,
  MutedTopic,
  PlaybackStreamSet,
  UserStats,
  VideoSummary,
  WatchProgress,
} from "../types/api";

export function normalizeServerUrl(raw: string): string {
  let cleaned = raw.trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `http://${cleaned}`;
  }
  return cleaned;
}

const REQUEST_TIMEOUT_MS = 15_000;

export class YtServerClient {
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = normalizeServerUrl(baseUrl);
  }

  private async request<T>(
    path: string,
    options: RequestInit = {},
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers ?? {}),
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Server returned HTTP ${res.status}`);
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error("Request timed out connecting to yt-server");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  private get<T>(path: string, timeoutMs?: number): Promise<T> {
    return this.request<T>(path, { method: "GET" }, timeoutMs);
  }

  private post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  private del<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "DELETE" });
  }

  embedUrl(videoId: string, startSeconds = 0): string {
    const start = startSeconds > 5 ? `?start=${Math.floor(startSeconds)}` : "";
    return `${this.baseUrl}/embed/${encodeURIComponent(videoId)}${start}`;
  }

  // Health & App Info
  health(): Promise<HealthResponse> {
    return this.get<HealthResponse>("/api/health", 6_000);
  }
  appInfo(): Promise<AppInfo> {
    return this.get<AppInfo>("/api/app_info");
  }

  // Auth & Multi-Account
  getAuth(): Promise<AuthState> {
    return this.get<AuthState>("/api/auth");
  }
  createLocalAccount(params: {
    displayName: string;
    handle?: string | null;
    avatarUrl?: string | null;
  }): Promise<AuthState> {
    return this.post<AuthState>("/api/auth/local", params);
  }
  importCookies(cookieHeader: string): Promise<AuthState> {
    return this.post<AuthState>("/api/auth/import_cookies", { cookieHeader });
  }
  switchAccount(accountId: string): Promise<AuthState> {
    return this.post<AuthState>("/api/auth/switch", { accountId });
  }
  removeAccount(accountId: string): Promise<AuthState> {
    return this.post<AuthState>("/api/auth/remove", { accountId });
  }
  refreshAccount(): Promise<AuthState> {
    return this.post<AuthState>("/api/auth/refresh");
  }
  signOut(): Promise<AuthState> {
    return this.post<AuthState>("/api/auth/sign_out");
  }

  // Feeds & Channels
  getHomeFeed(forceRefresh = false): Promise<FeedResponse> {
    return this.get<FeedResponse>(`/api/feed/home?forceRefresh=${forceRefresh}`);
  }
  loadMoreHomeFeed(continuation: string): Promise<FeedResponse> {
    return this.post<FeedResponse>("/api/feed/home/more", { continuation });
  }
  getSubscriptionsFeed(forceRefresh = false): Promise<FeedResponse> {
    return this.get<FeedResponse>(`/api/feed/subscriptions?forceRefresh=${forceRefresh}`);
  }
  loadMoreSubscriptionsFeed(continuation: string): Promise<FeedResponse> {
    return this.post<FeedResponse>("/api/feed/subscriptions/more", { continuation });
  }
  getGuideChannels(forceRefresh = false): Promise<Channel[]> {
    return this.get<Channel[]>(`/api/guide?forceRefresh=${forceRefresh}`);
  }
  getChannelPage(
    channelId: string,
    tab = "videos",
    continuation?: string | null,
  ): Promise<ChannelPageResponse> {
    const qs = new URLSearchParams({ tab });
    if (continuation) qs.set("continuation", continuation);
    return this.get<ChannelPageResponse>(
      `/api/channel/${encodeURIComponent(channelId)}?${qs.toString()}`,
    );
  }
  setChannelSubscription(channelId: string, subscribe: boolean): Promise<boolean> {
    return this.post<boolean>(`/api/channel/${encodeURIComponent(channelId)}/subscribe`, {
      subscribe,
    });
  }

  // Watch History & Progress
  getHistory(): Promise<HistoryGroup[]> {
    return this.get<HistoryGroup[]>("/api/history");
  }
  reportWatchProgress(params: {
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
    return this.post<WatchProgress>("/api/history/progress", params);
  }
  markVideoWatched(
    videoId: string,
    channelId: string | null,
    durationSeconds: number,
    watched: boolean,
  ): Promise<WatchProgress> {
    return this.post<WatchProgress>("/api/history/mark", {
      videoId,
      channelId,
      durationSeconds,
      watched,
    });
  }
  getVideoProgress(videoId: string): Promise<WatchProgress | null> {
    return this.get<WatchProgress | null>(`/api/history/progress/${encodeURIComponent(videoId)}`);
  }
  removeHistoryItem(videoId: string): Promise<void> {
    return this.del(`/api/history/${encodeURIComponent(videoId)}`).then(() => undefined);
  }

  // Search, Library, Ratings, Comments & Recommendations
  search(
    query: string,
    filterParams?: string | null,
    continuation?: string | null,
  ): Promise<FeedResponse> {
    const qs = new URLSearchParams({ query });
    if (filterParams) qs.set("filterParams", filterParams);
    if (continuation) qs.set("continuation", continuation);
    return this.get<FeedResponse>(`/api/search?${qs.toString()}`);
  }
  getSearchSuggestions(query: string): Promise<string[]> {
    return this.get<string[]>(
      `/api/search/suggestions?query=${encodeURIComponent(query)}`,
    );
  }
  getLibraryPlaylist(playlistId: string): Promise<FeedResponse> {
    return this.get<FeedResponse>(`/api/library/${encodeURIComponent(playlistId)}`);
  }
  rateVideo(videoId: string, rating: "LIKE" | "DISLIKE" | "INDIFFERENT"): Promise<void> {
    return this.post("/api/rate", { videoId, rating }).then(() => undefined);
  }
  async getVideoRating(videoId: string): Promise<"LIKE" | "DISLIKE" | "INDIFFERENT"> {
    const res = await this.get<string>(`/api/rate/${encodeURIComponent(videoId)}`);
    return res === "LIKE" || res === "DISLIKE" ? res : "INDIFFERENT";
  }
  getComments(videoId: string): Promise<CommentItem[]> {
    return this.get<CommentItem[]>(`/api/comments/${encodeURIComponent(videoId)}`);
  }
  getRecommendations(videoId: string): Promise<VideoSummary[]> {
    return this.get<VideoSummary[]>(`/api/recommendations/${encodeURIComponent(videoId)}`);
  }
  getWantToWatch(): Promise<VideoSummary[]> {
    return this.get<VideoSummary[]>("/api/want_to_watch");
  }
  getWantToWatchIds(): Promise<string[]> {
    return this.get<string[]>("/api/want_to_watch/ids");
  }
  setWantToWatch(video: VideoSummary, want: boolean): Promise<string[]> {
    return this.post<string[]>("/api/want_to_watch", { video, want });
  }

  // Muted Topics
  listMutedTopics(): Promise<MutedTopic[]> {
    return this.get<MutedTopic[]>("/api/muted_topics");
  }
  addMutedTopic(topic: string, sourceVideoId?: string | null): Promise<MutedTopic[]> {
    return this.post<MutedTopic[]>("/api/muted_topics", {
      topic,
      sourceVideoId: sourceVideoId ?? null,
    });
  }
  removeMutedTopic(topic: string): Promise<MutedTopic[]> {
    return this.del<MutedTopic[]>(`/api/muted_topics?topic=${encodeURIComponent(topic)}`);
  }

  // AI Engine
  checkAiBatch(
    items: Array<{ videoId: string; channelId: string | null; title: string }>,
  ): Promise<AiCheckResult[]> {
    if (items.length === 0) return Promise.resolve([]);
    return this.post<AiCheckResult[]>("/api/ai/check_batch", items);
  }
  reportVideoAi(videoId: string, report: -1 | 0 | 1): Promise<AiCheckResult> {
    return this.post<AiCheckResult>("/api/ai/report", { videoId, report });
  }
  flagChannelAi(
    channelId: string,
    title: string,
    flagged: boolean,
  ): Promise<FlaggedAiChannel[]> {
    return this.post<FlaggedAiChannel[]>("/api/ai/flag_channel", {
      channelId,
      title,
      flagged,
    });
  }
  listFlaggedAiChannels(): Promise<FlaggedAiChannel[]> {
    return this.get<FlaggedAiChannel[]>("/api/ai/channels");
  }

  // Player & Telemetry
  resolvePlayer(videoId: string): Promise<PlaybackStreamSet> {
    return this.get<PlaybackStreamSet>(`/api/player/${encodeURIComponent(videoId)}`);
  }
  recordVideoOpen(): Promise<void> {
    return this.post("/api/record_video_open").then(() => undefined);
  }
  getUserStats(): Promise<UserStats> {
    return this.get<UserStats>("/api/user_stats");
  }
  getBandwidthStats(): Promise<BandwidthStats> {
    return this.get<BandwidthStats>("/api/bandwidth");
  }
  resetBandwidthStats(): Promise<BandwidthStats> {
    return this.post<BandwidthStats>("/api/bandwidth/reset");
  }
  clearCache(): Promise<void> {
    return this.post("/api/clear_cache").then(() => undefined);
  }
}
