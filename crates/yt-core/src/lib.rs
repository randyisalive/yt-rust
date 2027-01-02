pub mod access_lock;
pub mod ai_engine;
pub mod auth;
pub mod bandwidth;
pub mod cache;
pub mod config;
pub mod data_transfer;
pub mod error;
pub mod google_import;
pub mod innertube;
pub mod models;
pub mod player;
pub mod smart_cache;

pub use access_lock::{AccessLockManager, AccessLockStatus};
pub use ai_engine::{evaluate_ai_signals, AiEvaluation};
pub use auth::{purge_legacy_session_files, AuthClient, GoogleSession};
pub use bandwidth::{BandwidthCategory, BandwidthStats, BandwidthTracker, HourlyBandwidthBucket};
pub use cache::{
    CacheStats, CachedAiStatus, CachedVideoEntry, DailyWatchBucket, Database, DbHealth,
    FlaggedAiChannel, MemoryCache, MutedTopic, ThumbnailCache, ThumbnailCacheStats, TopChannelStat,
    UserStats,
};
pub use config::ClientConfig;
pub use data_transfer::{
    export_subscriptions_csv, export_youtube_data, import_youtube_data_content,
    reset_local_account_data, DataImportSummary, DataResetSummary, ExportedAiOverride,
    ExportedLocalPlaylist, ExportedNotInterested, ExportedRating, YoutubeDataExport,
};
pub use error::{CoreError, Result};
pub use google_import::{
    run_google_import, GoogleImportManager, GoogleImportOptions, GoogleImportProgress,
    GoogleImportStatus, GoogleImportSummary,
};
pub use innertube::{
    group_local_watch_history, is_placeholder_channel_title, ChannelPage, CommentItem, FeedPage,
    HistoryGroup, HistoryPage, InnerTubeClient, LocalFeedSignals, RankedFeedPool,
};
pub use models::{
    Account, AiChannelPlaylist, AiPlaylistItem, AppInfo, BlockedChannel, Channel, FeedItem,
    FeedKind, InterestCluster, LocalPlaylist, PlaylistSummary, TopicChip, VideoSummary,
    WatchProgress, WatchedFilter,
};
pub use player::{
    PlaybackStreamSet, PlayerResolver, ProxyStats, StreamFormat, StreamProxy, VideoDetails,
};
pub use smart_cache::{
    AiSelectionItem, RouterTestResult, SmartCacheConfig, SmartCacheManager, SmartCacheStatus,
    SmartDownloadRunResult,
};
