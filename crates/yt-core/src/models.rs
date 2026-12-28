use serde::{Deserialize, Serialize};

/// Compile-time and runtime metadata exposed to the React frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub display_version: String,
    pub git_sha: String,
    pub build_profile: String,
    pub build_date: String,
    pub target: String,
    pub data_dir: String,
    pub log_dir: String,
    pub schema_version: u32,
}

/// Logged-in Google / YouTube account identity and Premium entitlement.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub display_name: String,
    pub handle: Option<String>,
    pub avatar_url: Option<String>,
    pub is_premium: bool,
    #[serde(default)]
    pub is_local: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub id: String,
    pub title: String,
    pub handle: Option<String>,
    pub avatar_url: Option<String>,
    pub banner_url: Option<String>,
    pub subscriber_count_text: Option<String>,
    pub is_subscribed: bool,
    pub has_new_content: bool,
    pub is_live: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoSummary {
    pub id: String,
    pub channel_id: Option<String>,
    pub channel_title: Option<String>,
    pub channel_avatar_url: Option<String>,
    pub title: String,
    pub thumbnail_url: Option<String>,
    pub duration_seconds: Option<u64>,
    pub duration_text: Option<String>,
    pub view_count_text: Option<String>,
    pub published_text: Option<String>,
    pub is_live: bool,
    pub is_short: bool,
    pub percent_watched: u8,
    #[serde(default)]
    pub is_ai_generated: bool,
    #[serde(default)]
    pub ai_score: u8,
    #[serde(default)]
    pub ai_reasons: Option<String>,
    #[serde(default)]
    pub user_ai_report: i8, // 0 = none, 1 = reported AI, -1 = marked Not AI
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchProgress {
    pub video_id: String,
    pub channel_id: Option<String>,
    pub watched_seconds: u64,
    pub duration_seconds: u64,
    pub percent: u8,
    pub is_watched: bool,
    pub last_watched_at: i64,
    pub synced_to_google: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FeedKind {
    Home,
    Subscriptions,
    History,
    ChannelVideos,
    Search,
}

impl FeedKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            FeedKind::Home => "home",
            FeedKind::Subscriptions => "subscriptions",
            FeedKind::History => "history",
            FeedKind::ChannelVideos => "channel_videos",
            FeedKind::Search => "search",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedItem {
    pub feed_kind: FeedKind,
    pub scope_key: String,
    pub position: i64,
    pub video_id: String,
    pub fetched_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistSummary {
    pub id: String,
    pub title: String,
    pub thumbnail_url: Option<String>,
    pub video_count_text: Option<String>,
    pub channel_id: Option<String>,
    pub channel_title: Option<String>,
    pub updated_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPlaylistItem {
    pub video: VideoSummary,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChannelPlaylist {
    pub id: String,
    pub channel_id: String,
    pub channel_title: String,
    pub title: String,
    pub description: String,
    pub prompt: Option<String>,
    pub created_at: i64,
    pub items: Vec<AiPlaylistItem>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum WatchedFilter {
    All,
    Unwatched,
    ContinueWatching,
    Watched,
}
