use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamFormat {
    pub itag: u32,
    pub url: String,
    pub mime_type: String,
    pub quality_label: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<u32>,
    pub bitrate: u64,
    pub content_length: Option<u64>,
    pub is_audio_only: bool,
    pub is_video_only: bool,
    pub is_progressive: bool,
    pub is_premium_bitrate: bool,
    pub codec: String,
    #[serde(default)]
    pub user_agent: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionTrack {
    pub language_code: String,
    pub name: String,
    pub base_url: String,
    pub is_auto_generated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoDetails {
    pub video_id: String,
    pub title: String,
    pub author: String,
    pub channel_id: Option<String>,
    pub length_seconds: u64,
    pub view_count_text: Option<String>,
    pub description: String,
    pub thumbnail_url: Option<String>,
    pub is_live: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackTracking {
    pub playback_url: Option<String>,
    pub watchtime_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackStreamSet {
    pub details: VideoDetails,
    pub progressive_formats: Vec<StreamFormat>,
    pub video_formats: Vec<StreamFormat>,
    pub audio_formats: Vec<StreamFormat>,
    pub captions: Vec<CaptionTrack>,
    pub tracking: PlaybackTracking,
    pub has_premium_quality: bool,
    pub hls_manifest_url: Option<String>,
    pub fetched_at: i64,
}
