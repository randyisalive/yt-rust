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

export interface HealthResponse {
  ok: boolean;
  version: string;
}

export interface Account {
  id: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  isPremium: boolean;
  isLocal?: boolean;
  updatedAt: number;
}

export interface AuthState {
  isAuthenticated: boolean;
  account: Account | null;
  accounts?: Account[];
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
  isAiGenerated?: boolean;
  aiScore?: number;
  aiReasons?: string | null;
  userAiReport?: number;
  recommendationReason?: string | null;
  topicCluster?: string | null;
  updatedAt: number;
}

export interface TopicChip {
  id: string;
  label: string;
  count: number;
}

export interface LocalPlaylist {
  id: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  isSystem: boolean;
  videoCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface BlockedChannel {
  channelId: string;
  title: string;
  createdAt: number;
}

export interface GoogleImportOptions {
  importProfile: boolean;
  importSubscriptions: boolean;
  importHistory: boolean;
  historyLimit: number;
  importLiked: boolean;
  importWatchLater: boolean;
  importPlaylists: boolean;
  mode: "merge" | "replace";
}

export interface GoogleImportSummary {
  accountId: string;
  importedAt: string;
  mode: string;
  profileUpdated: boolean;
  subscriptionsImported: number;
  historyImported: number;
  likedImported: number;
  watchLaterImported: number;
  playlistsImported: number;
  playlistItemsImported: number;
  cancelled: boolean;
  message: string;
}

export interface GoogleImportProgress {
  stage: string;
  message: string;
  percent: number;
  running: boolean;
  subscriptionsImported: number;
  historyImported: number;
  likedImported: number;
  watchLaterImported: number;
  playlistsImported: number;
  playlistItemsImported: number;
  summary: GoogleImportSummary | null;
  error: string | null;
}

export interface GoogleImportStatus {
  active: GoogleImportProgress | null;
  lastImport: GoogleImportSummary | null;
}

export interface PlaylistSummary {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  videoCountText: string | null;
  channelId: string | null;
  channelTitle: string | null;
  updatedText: string | null;
}

export interface AiPlaylistItem {
  video: VideoSummary;
  reason: string;
}

export interface AiChannelPlaylist {
  id: string;
  channelId: string;
  channelTitle: string;
  title: string;
  description: string;
  prompt: string | null;
  createdAt: number;
  items: AiPlaylistItem[];
}

export interface ActivePlaylistQueue {
  id: string;
  title: string;
  source: "creator" | "ai" | "library";
  items: VideoSummary[];
  index: number;
  reasons?: Record<string, string>;
}

export type FeedSource = "memory" | "sqlite" | "network" | "empty";

export interface FeedResponse {
  videos: VideoSummary[];
  continuation: string | null;
  topicChips?: TopicChip[];
  source: FeedSource;
  isStale: boolean;
  fetchedAt: number | null;
  latencyMs: number;
}

export interface VideoDetails {
  videoId: string;
  title: string;
  author: string;
  channelId: string | null;
  lengthSeconds: number;
  viewCountText: string | null;
  description: string;
  thumbnailUrl: string | null;
  isLive: boolean;
}

export interface PlaybackTracking {
  playbackUrl: string | null;
  watchtimeUrl: string | null;
}

export interface PlaybackStreamSet {
  details: VideoDetails;
  tracking: PlaybackTracking;
  hasPremiumQuality: boolean;
  fetchedAt: number;
}

export interface Channel {
  id: string;
  title: string;
  handle: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  subscriberCountText: string | null;
  isSubscribed: boolean;
  hasNewContent: boolean;
  isLive: boolean;
  updatedAt: number;
}

export interface ChannelPageResponse {
  channel: Channel;
  videos: VideoSummary[];
  playlists?: PlaylistSummary[];
  aiPlaylists?: AiChannelPlaylist[];
  continuation: string | null;
  tab: string;
  watchedCount: number;
  totalCount: number;
}

export interface WatchProgress {
  videoId: string;
  channelId: string | null;
  watchedSeconds: number;
  durationSeconds: number;
  percent: number;
  isWatched: boolean;
  lastWatchedAt: number;
  syncedToGoogle: boolean;
}

export interface HistoryGroup {
  label: string;
  videos: VideoSummary[];
}

export interface CommentItem {
  id: string;
  author: string;
  authorAvatarUrl: string | null;
  text: string;
  publishedText: string | null;
  likeCountText: string | null;
}

export interface MutedTopic {
  topic: string;
  sourceVideoId: string | null;
  createdAt: number;
}

export interface AiCheckResult {
  videoId: string;
  isAiGenerated: boolean;
  aiScore: number;
  aiReasons: string | null;
  userAiReport: number;
}

export interface FlaggedAiChannel {
  channelId: string;
  title: string;
  reportedAt: number;
}

export interface TopChannelStat {
  channelId: string;
  title: string;
  avatarUrl: string | null;
  videosWatched: number;
  watchedSeconds: number;
}

export interface DailyWatchBucket {
  dateLabel: string;
  videos: number;
  watchedSeconds: number;
}

export interface UserStats {
  totalWatchedSeconds: number;
  videosCompleted: number;
  videosInProgress: number;
  avgCompletionPercent: number;
  totalCachedVideos: number;
  aiFlaggedVideos: number;
  subscribedChannels: number;
  liveChannels: number;
  channelsWithNew: number;
  appLaunches: number;
  videosOpened: number;
  dbSizeBytes: number;
  topChannels: TopChannelStat[];
  last7Days: DailyWatchBucket[];
}

export interface HourlyBandwidthBucket {
  hourBucket: number;
  hourLabel: string;
  egressBytes: number;
  ingressBytes: number;
  upstreamRxBytes: number;
  upstreamTxBytes: number;
  requests: number;
}

export interface BandwidthStats {
  startedAt: number;
  uptimeSeconds: number;
  requestsServed: number;
  sessionEgressBytes: number;
  sessionIngressBytes: number;
  sessionUpstreamRxBytes: number;
  sessionUpstreamTxBytes: number;
  todayEgressBytes: number;
  todayIngressBytes: number;
  todayUpstreamRxBytes: number;
  todayUpstreamTxBytes: number;
  allTimeEgressBytes: number;
  allTimeIngressBytes: number;
  allTimeUpstreamRxBytes: number;
  allTimeUpstreamTxBytes: number;
  currentEgressBps: number;
  currentUpstreamBps: number;
  peakEgressBps: number;
  apiBytes: number;
  mediaBytes: number;
  staticBytes: number;
  embedBytes: number;
  last24Hours: HourlyBandwidthBucket[];
  logFilePath: string | null;
}

export interface SmartCacheConfig {
  enabled: boolean;
  routerBaseUrl: string;
  routerApiKey: string;
  routerModel: string;
  customPrompt: string;
  maxCachedVideos: number;
  maxStorageMb: number;
  maxQuality: "360p" | "720p" | "1080p" | string;
  maxDurationMinutes: number;
  sourceFeed: "home" | "subscriptions" | "want_to_watch" | "all" | string;
  autoDownloadOnLaunch: boolean;
  autoIntervalHours: number;
  autoEvictWatched: boolean;
}

export interface CachedVideoEntry {
  videoId: string;
  title: string;
  channelId: string | null;
  channelTitle: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  durationText: string | null;
  viewCountText: string | null;
  publishedText: string | null;
  filePath: string;
  mimeType: string;
  qualityLabel: string | null;
  fileSizeBytes: number;
  status: "queued" | "downloading" | "ready" | "failed" | string;
  progressPercent: number;
  aiSelected: boolean;
  aiReason: string | null;
  errorMessage: string | null;
  createdAt: number;
  completedAt: number | null;
  lastAccessedAt: number;
}

export interface SmartCacheStatus {
  config: SmartCacheConfig;
  ffmpegAvailable: boolean;
  ytDlpAvailable?: boolean;
  cacheDir: string;
  totalFiles: number;
  readyCount: number;
  downloadingCount: number;
  totalBytes: number;
  maxBytes: number;
  items: CachedVideoEntry[];
}

export interface RouterTestResult {
  ok: boolean;
  latencyMs: number;
  endpoint: string;
  modelCount: number;
  sampleModels: string[];
  message: string;
}

export interface SmartDownloadRunResult {
  selectedCount: number;
  queuedVideoIds: string[];
  selections: Array<{ videoId: string; reason: string }>;
  message: string;
}

export interface AccessLockStatus {
  enabled: boolean;
  unlocked: boolean;
  mode: "pin" | "password" | string;
  autoLockMinutes: number;
  envManaged: boolean;
}

export interface DataImportSummary {
  detectedFormat: string;
  mode: "merge" | "replace" | string;
  subscriptionsImported: number;
  watchHistoryImported: number;
  wantToWatchImported: number;
  ratingsImported: number;
  mutedTopicsImported: number;
  flaggedAiChannelsImported: number;
  aiOverridesImported: number;
  message: string;
}

export interface DataResetSummary {
  accountId: string;
  subscriptionsDeleted: number;
  watchHistoryDeleted: number;
  wantToWatchDeleted: number;
  ratingsDeleted: number;
  mutedTopicsDeleted: number;
  flaggedAiChannelsDeleted: number;
  aiOverridesCleared: number;
  aiPlaylistsDeleted: number;
  message: string;
}

export type WatchedFilter = "all" | "unwatched" | "continue_watching" | "watched";
export type HomeFeedMode = "for_you" | "subscriptions" | "selected_channels";
export type LibraryTab = "WTW" | "DOWNLOADS" | "WL" | "LL";
export type TabId = "home" | "subscriptions" | "history" | "library" | "stats";

export interface MobilePrefs {
  hideAiVideos: boolean;
  strictAiKeywords: boolean;
  hideShortsDefault: boolean;
  autoResume: boolean;
  confirmBeforeSwitchVideo: boolean;
  statsForNerds: boolean;
}

export const DEFAULT_MOBILE_PREFS: MobilePrefs = {
  hideAiVideos: true,
  strictAiKeywords: false,
  hideShortsDefault: false,
  autoResume: true,
  confirmBeforeSwitchVideo: true,
  statsForNerds: false,
};
