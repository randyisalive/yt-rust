pub mod ai_engine;
pub mod auth;
pub mod bandwidth;
pub mod cache;
pub mod config;
pub mod error;
pub mod innertube;
pub mod models;
pub mod player;
pub mod sync;

pub use ai_engine::{evaluate_ai_signals, AiEvaluation};

#[cfg(feature = "os-keyring")]
pub use auth::KeyringSessionStore;
pub use auth::{
    AccountSessionVault, AuthClient, CachingSessionStore, FileSessionStore, GoogleSession,
    InMemorySessionStore, MultiAccountSessionStore, SessionStore,
};
pub use bandwidth::{BandwidthCategory, BandwidthStats, BandwidthTracker, HourlyBandwidthBucket};
pub use cache::{
    CacheStats, CachedAiStatus, DailyWatchBucket, Database, DbHealth, FlaggedAiChannel,
    MemoryCache, MutedTopic, ThumbnailCache, ThumbnailCacheStats, TopChannelStat, UserStats,
};
pub use config::{is_newer_semver, ClientConfig, UpdateCheckResult};
pub use error::{CoreError, Result};
pub use innertube::{
    group_local_watch_history, ChannelPage, CommentItem, FeedPage, HistoryGroup, HistoryPage,
    InnerTubeClient,
};
pub use models::{
    Account, AppInfo, Channel, FeedItem, FeedKind, VideoSummary, WatchProgress, WatchedFilter,
};
pub use player::{
    PlaybackStreamSet, PlayerResolver, ProxyStats, StreamFormat, StreamProxy, VideoDetails,
};
pub use sync::WatchtimeSyncClient;
