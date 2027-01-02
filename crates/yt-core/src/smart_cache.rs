use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::Semaphore;
use tracing::{info, warn};

use crate::auth::session::GoogleSession;
use crate::cache::{CachedVideoEntry, Database};
use crate::error::{CoreError, Result};
use crate::models::{AiChannelPlaylist, AiPlaylistItem, VideoSummary};
use crate::player::proxy::is_valid_video_id;
use crate::player::{PlaybackStreamSet, PlayerResolver, StreamFormat};

const META_CONFIG_KEY: &str = "smart_cache:config";
const META_LAST_RUN_KEY: &str = "smart_cache:last_run_at";
const MAX_CONCURRENT_DOWNLOADS: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SmartCacheConfig {
    pub enabled: bool,
    pub router_base_url: String,
    pub router_api_key: String,
    pub router_model: String,
    pub custom_prompt: String,
    pub max_cached_videos: usize,
    pub max_storage_mb: u64,
    pub max_quality: String,
    pub max_duration_minutes: u32,
    pub source_feed: String,
    pub auto_download_on_launch: bool,
    pub auto_interval_hours: u32,
    pub auto_evict_watched: bool,
}

impl Default for SmartCacheConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            router_base_url: "http://localhost:20128/v1".to_string(),
            router_api_key: String::new(),
            router_model: "auto".to_string(),
            custom_prompt: String::new(),
            max_cached_videos: 5,
            max_storage_mb: 2048,
            max_quality: "720p".to_string(),
            max_duration_minutes: 45,
            source_feed: "all".to_string(),
            auto_download_on_launch: false,
            auto_interval_hours: 6,
            auto_evict_watched: true,
        }
    }
}

impl SmartCacheConfig {
    pub fn sanitized(mut self) -> Self {
        let base = self.router_base_url.trim().trim_end_matches('/').to_string();
        self.router_base_url = if base.is_empty() {
            "http://localhost:20128/v1".to_string()
        } else {
            base
        };
        let model = self.router_model.trim().to_string();
        self.router_model = if model.is_empty() {
            "auto".to_string()
        } else {
            model
        };
        self.max_cached_videos = self.max_cached_videos.clamp(1, 50);
        self.max_storage_mb = self.max_storage_mb.clamp(100, 51_200);
        self.max_quality = match self.max_quality.trim().to_ascii_lowercase().as_str() {
            "360p" => "360p".to_string(),
            "1080p" => "1080p".to_string(),
            _ => "720p".to_string(),
        };
        self.source_feed = match self.source_feed.trim().to_ascii_lowercase().as_str() {
            "home" => "home".to_string(),
            "subscriptions" => "subscriptions".to_string(),
            "want_to_watch" => "want_to_watch".to_string(),
            _ => "all".to_string(),
        };
        self.auto_interval_hours = self.auto_interval_hours.min(168);
        self.max_duration_minutes = self.max_duration_minutes.min(600);
        self
    }

    fn target_height(&self) -> u32 {
        match self.max_quality.as_str() {
            "360p" => 360,
            "1080p" => 1080,
            _ => 720,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSelectionItem {
    pub video_id: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouterTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub endpoint: String,
    pub model_count: usize,
    pub sample_models: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartDownloadRunResult {
    pub selected_count: usize,
    pub queued_video_ids: Vec<String>,
    pub selections: Vec<AiSelectionItem>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartCacheStatus {
    pub config: SmartCacheConfig,
    pub ffmpeg_available: bool,
    pub yt_dlp_available: bool,
    pub cache_dir: String,
    pub total_files: usize,
    pub ready_count: usize,
    pub downloading_count: usize,
    pub total_bytes: u64,
    pub max_bytes: u64,
    pub items: Vec<CachedVideoEntry>,
}

/// Manages AI 9router-selected Smart Downloads and local MP4 video caching
/// (multi-client InnerTube failover, optional `ffmpeg` muxing, and `yt-dlp` fallback).
#[derive(Clone)]
pub struct SmartCacheManager {
    db: Database,
    player_resolver: PlayerResolver,
    http: Client,
    cache_dir: PathBuf,
    ffmpeg_path: Option<PathBuf>,
    yt_dlp_path: Option<PathBuf>,
    active_downloads: Arc<Mutex<HashSet<String>>>,
    download_sem: Arc<Semaphore>,
}

impl SmartCacheManager {
    pub fn new(db: Database, player_resolver: PlayerResolver, cache_dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&cache_dir);
        let http = Client::builder()
            .pool_max_idle_per_host(8)
            .tcp_keepalive(Duration::from_secs(45))
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(600))
            .build()
            .expect("failed to build SmartCache HTTP client");
        let ffmpeg_path = detect_ffmpeg();
        let yt_dlp_path = detect_yt_dlp();
        info!(
            cache_dir = %cache_dir.display(),
            ffmpeg = ?ffmpeg_path,
            yt_dlp = ?yt_dlp_path,
            "SmartCacheManager initialized"
        );
        Self {
            db,
            player_resolver,
            http,
            cache_dir,
            ffmpeg_path,
            yt_dlp_path,
            active_downloads: Arc::new(Mutex::new(HashSet::new())),
            download_sem: Arc::new(Semaphore::new(MAX_CONCURRENT_DOWNLOADS)),
        }
    }

    pub fn cache_dir(&self) -> &Path {
        &self.cache_dir
    }

    pub fn ffmpeg_available(&self) -> bool {
        self.ffmpeg_path.is_some()
    }

    pub fn yt_dlp_available(&self) -> bool {
        self.yt_dlp_path.is_some()
    }

    pub fn load_config(&self) -> SmartCacheConfig {
        if let Ok(Some(raw)) = self.db.get_meta(META_CONFIG_KEY) {
            if let Ok(cfg) = serde_json::from_str::<SmartCacheConfig>(&raw) {
                return cfg.sanitized();
            }
        }
        let mut cfg = SmartCacheConfig::default();
        if let Ok(url) = std::env::var("YT_9ROUTER_URL") {
            if !url.trim().is_empty() {
                cfg.router_base_url = url.trim().to_string();
            }
        }
        if let Ok(key) = std::env::var("YT_9ROUTER_API_KEY") {
            if !key.trim().is_empty() {
                cfg.router_api_key = key.trim().to_string();
            }
        }
        if let Ok(model) = std::env::var("YT_9ROUTER_MODEL") {
            if !model.trim().is_empty() {
                cfg.router_model = model.trim().to_string();
            }
        }
        cfg.sanitized()
    }

    pub fn save_config(&self, config: SmartCacheConfig) -> Result<SmartCacheConfig> {
        let clean = config.sanitized();
        let json = serde_json::to_string(&clean)
            .map_err(|e| CoreError::Internal(format!("Failed to serialize smart cache config: {e}")))?;
        self.db.set_meta(META_CONFIG_KEY, &json)?;
        Ok(clean)
    }

    pub fn last_run_at(&self) -> Option<i64> {
        self.db
            .get_meta(META_LAST_RUN_KEY)
            .ok()
            .flatten()
            .and_then(|s| s.parse::<i64>().ok())
    }

    pub fn status(&self) -> SmartCacheStatus {
        let config = self.load_config();
        let items = self.db.list_cached_videos().unwrap_or_default();
        let mut ready_count = 0usize;
        let mut downloading_count = 0usize;
        let mut total_bytes = 0u64;
        for item in &items {
            match item.status.as_str() {
                "ready" => {
                    ready_count += 1;
                    total_bytes = total_bytes.saturating_add(item.file_size_bytes);
                }
                "downloading" | "queued" => {
                    downloading_count += 1;
                }
                _ => {}
            }
        }
        SmartCacheStatus {
            max_bytes: config.max_storage_mb * 1024 * 1024,
            ffmpeg_available: self.ffmpeg_available(),
            yt_dlp_available: self.yt_dlp_available(),
            cache_dir: self.cache_dir.display().to_string(),
            total_files: ready_count,
            ready_count,
            downloading_count,
            total_bytes,
            config,
            items,
        }
    }

    pub fn cached_file_path(&self, video_id: &str) -> Option<PathBuf> {
        if !is_valid_video_id(video_id) {
            return None;
        }
        let entry = self.db.get_cached_video(video_id).ok().flatten()?;
        if entry.status != "ready" {
            return None;
        }
        let path = PathBuf::from(&entry.file_path);
        if path.is_file() {
            return Some(path);
        }
        let fallback = self.cache_dir.join(format!("{video_id}.mp4"));
        if fallback.is_file() {
            Some(fallback)
        } else {
            None
        }
    }

    pub fn delete_cached_video(&self, video_id: &str) -> Result<()> {
        if let Some(path) = self.db.delete_cached_video(video_id)? {
            remove_file_if_exists(Path::new(&path));
        }
        remove_temp_files(&self.cache_dir, video_id);
        remove_file_if_exists(&self.cache_dir.join(format!("{video_id}.mp4")));
        if let Ok(mut active) = self.active_downloads.lock() {
            active.remove(video_id);
        }
        Ok(())
    }

    pub fn clear_all(&self) -> Result<()> {
        let paths = self.db.clear_cached_videos()?;
        for p in paths {
            remove_file_if_exists(Path::new(&p));
        }
        if let Ok(entries) = std::fs::read_dir(&self.cache_dir) {
            for e in entries.flatten() {
                let p = e.path();
                if p.is_file() {
                    let _ = std::fs::remove_file(p);
                }
            }
        }
        if let Ok(mut active) = self.active_downloads.lock() {
            active.clear();
        }
        Ok(())
    }

    pub async fn test_9router_connection(
        &self,
        config_override: Option<&SmartCacheConfig>,
    ) -> RouterTestResult {
        let cfg = config_override
            .cloned()
            .map(|c| c.sanitized())
            .unwrap_or_else(|| self.load_config());
        let base = cfg.router_base_url.trim_end_matches('/');
        let models_url = format!("{base}/models");
        let start = Instant::now();

        let mut req = self.http.get(&models_url).timeout(Duration::from_secs(10));
        if !cfg.router_api_key.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", cfg.router_api_key.trim()));
        }

        match req.send().await {
            Ok(resp) if resp.status().is_success() => {
                let latency_ms = start.elapsed().as_millis() as u64;
                let payload: Value = resp.json().await.unwrap_or(Value::Null);
                let mut models = Vec::new();
                if let Some(arr) = payload.get("data").and_then(|v| v.as_array()) {
                    for item in arr {
                        if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                            models.push(id.to_string());
                        }
                    }
                }
                let model_count = models.len();
                let sample_models: Vec<String> = models.into_iter().take(12).collect();
                RouterTestResult {
                    ok: true,
                    latency_ms,
                    endpoint: models_url,
                    model_count,
                    sample_models,
                    message: format!("Connected to 9router ({model_count} models available)."),
                }
            }
            Ok(resp) if resp.status().as_u16() == 404 || resp.status().as_u16() == 405 => {
                // Some gateways omit GET /models; try a tiny chat completion ping.
                let chat_url = format!("{base}/chat/completions");
                let mut creq = self
                    .http
                    .post(&chat_url)
                    .timeout(Duration::from_secs(10))
                    .json(&json!({
                        "model": cfg.router_model,
                        "messages": [{"role": "user", "content": "Reply with OK"}],
                        "max_tokens": 4,
                        "stream": false
                    }));
                if !cfg.router_api_key.trim().is_empty() {
                    creq = creq.header("Authorization", format!("Bearer {}", cfg.router_api_key.trim()));
                }
                match creq.send().await {
                    Ok(cr) if cr.status().is_success() => RouterTestResult {
                        ok: true,
                        latency_ms: start.elapsed().as_millis() as u64,
                        endpoint: chat_url,
                        model_count: 1,
                        sample_models: vec![cfg.router_model],
                        message: "Connected to 9router chat completions endpoint.".to_string(),
                    },
                    Ok(cr) => RouterTestResult {
                        ok: false,
                        latency_ms: start.elapsed().as_millis() as u64,
                        endpoint: chat_url,
                        model_count: 0,
                        sample_models: Vec::new(),
                        message: format!("9router returned HTTP {}", cr.status()),
                    },
                    Err(err) => RouterTestResult {
                        ok: false,
                        latency_ms: start.elapsed().as_millis() as u64,
                        endpoint: chat_url,
                        model_count: 0,
                        sample_models: Vec::new(),
                        message: format!("Connection failed: {err}"),
                    },
                }
            }
            Ok(resp) => RouterTestResult {
                ok: false,
                latency_ms: start.elapsed().as_millis() as u64,
                endpoint: models_url,
                model_count: 0,
                sample_models: Vec::new(),
                message: format!("9router returned HTTP {}", resp.status()),
            },
            Err(err) => RouterTestResult {
                ok: false,
                latency_ms: start.elapsed().as_millis() as u64,
                endpoint: models_url,
                model_count: 0,
                sample_models: Vec::new(),
                message: format!("Could not reach 9router: {err}"),
            },
        }
    }

    pub async fn select_videos_with_9router(
        &self,
        cfg: &SmartCacheConfig,
        candidates: &[VideoSummary],
        pick_count: usize,
        language_hint: Option<&str>,
    ) -> Result<Vec<AiSelectionItem>> {
        if candidates.is_empty() || pick_count == 0 {
            return Ok(Vec::new());
        }

        let top_channels: Vec<String> = self
            .db
            .user_stats()
            .ok()
            .map(|s| {
                s.top_channels
                    .into_iter()
                    .take(8)
                    .map(|c| c.title)
                    .collect()
            })
            .unwrap_or_default();
        let recent_history: Vec<String> = self
            .db
            .list_recent_watch_history(12)
            .ok()
            .map(|list| list.into_iter().map(|v| v.title).collect())
            .unwrap_or_default();
        let wtw_titles: Vec<String> = self
            .db
            .list_want_to_watch(12)
            .ok()
            .map(|list| list.into_iter().map(|v| v.title).collect())
            .unwrap_or_default();

        let candidate_lines: Vec<String> = candidates
            .iter()
            .map(|v| {
                format!(
                    "- id={} | title=\"{}\" | channel=\"{}\" | duration={} | views={} | uploaded={}",
                    v.id,
                    v.title.replace('"', "'"),
                    v.channel_title.as_deref().unwrap_or("Unknown").replace('"', "'"),
                    v.duration_text.as_deref().unwrap_or("?"),
                    v.view_count_text.as_deref().unwrap_or("?"),
                    v.published_text.as_deref().unwrap_or("?")
                )
            })
            .collect();

        let lang_tag = resolve_language_tag(language_hint);
        let lang_name = format_language_name(&lang_tag);

        let mut system_prompt = format!(
            "You are a smart offline video caching assistant for yt-rust. \
Pick up to {pick_count} videos from the candidate list that the user is most likely to enjoy watching offline. \
Respond ONLY with strict JSON in the exact schema: \
{{\"selections\":[{{\"videoId\":\"<id>\",\"reason\":\"<short 1-sentence reason>\"}}]}}. \
Only choose IDs that appear verbatim in the candidate list. \
Always write every \"reason\" strictly in {lang_name} ({lang_tag}). \
Do not respond in any other language unless the user preferences explicitly request it."
        );
        if !cfg.custom_prompt.trim().is_empty() {
            system_prompt.push_str("\nUser preferences: ");
            system_prompt.push_str(cfg.custom_prompt.trim());
        }

        let user_prompt = format!(
            "Top watched channels: {}\nRecent watch history: {}\nSaved Want to Watch: {}\n\nCandidates:\n{}",
            if top_channels.is_empty() {
                "none yet".to_string()
            } else {
                top_channels.join(", ")
            },
            if recent_history.is_empty() {
                "none yet".to_string()
            } else {
                recent_history.join(" | ")
            },
            if wtw_titles.is_empty() {
                "none yet".to_string()
            } else {
                wtw_titles.join(" | ")
            },
            candidate_lines.join("\n")
        );

        let url = format!("{}/chat/completions", cfg.router_base_url.trim_end_matches('/'));
        let mut req = self
            .http
            .post(&url)
            .timeout(Duration::from_secs(60))
            .header("Content-Type", "application/json")
            .json(&json!({
                "model": cfg.router_model,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": user_prompt }
                ],
                "temperature": 0.3,
                "stream": false
            }));
        if !cfg.router_api_key.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", cfg.router_api_key.trim()));
        }

        let resp = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("9router request failed: {e}")))?;

        if !resp.status().is_success() {
            let code = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(CoreError::Internal(format!(
                "9router returned HTTP {code}: {}",
                text.chars().take(240).collect::<String>()
            )));
        }

        let payload: Value = resp
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid 9router JSON response: {e}")))?;
        let content = payload
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .ok_or_else(|| CoreError::Internal("9router response missing choices[0].message.content".to_string()))?;

        let valid_ids: HashSet<String> = candidates.iter().map(|c| c.id.clone()).collect();
        let selections = parse_9router_selections(content, &valid_ids, pick_count);
        if selections.is_empty() {
            return Err(CoreError::Internal(
                "9router did not return any valid video IDs from the candidate list.".to_string(),
            ));
        }
        Ok(selections)
    }

    /// Generates and persists an AI-curated playlist for a specific YouTube channel using 9router.
    pub async fn generate_ai_channel_playlist(
        &self,
        channel_id: &str,
        channel_title: &str,
        candidates: &[VideoSummary],
        custom_prompt: Option<&str>,
        language_hint: Option<&str>,
    ) -> Result<AiChannelPlaylist> {
        if candidates.is_empty() {
            return Err(CoreError::Internal(
                "No videos available for this channel to build an AI playlist.".to_string(),
            ));
        }

        let cfg = self.load_config();
        let lang_tag = resolve_language_tag(language_hint);
        let lang_name = format_language_name(&lang_tag);
        let pick_count = candidates.len().clamp(3, 10);

        let lines: Vec<String> = candidates
            .iter()
            .take(50)
            .map(|v| {
                format!(
                    "- id={} | title=\"{}\" | duration={} | views={} | uploaded={}",
                    v.id,
                    v.title.replace('"', "'"),
                    v.duration_text.as_deref().unwrap_or("?"),
                    v.view_count_text.as_deref().unwrap_or("?"),
                    v.published_text.as_deref().unwrap_or("?")
                )
            })
            .collect();

        let prompt_clean = custom_prompt.map(|s| s.trim()).filter(|s| !s.is_empty());
        let mut system_prompt = format!(
            "You are a YouTube playlist curator for yt-rust. \
Create a cohesive playlist of up to {pick_count} videos from the channel \"{channel_title}\" using ONLY IDs that appear verbatim in the candidate list. \
Respond ONLY with strict JSON in the exact schema: \
{{\"title\":\"<playlist title>\",\"description\":\"<1-sentence description>\",\"items\":[{{\"videoId\":\"<id>\",\"reason\":\"<short 1-sentence reason>\"}}]}}. \
Always write \"title\", \"description\", and every \"reason\" strictly in {lang_name} ({lang_tag})."
        );
        if let Some(p) = prompt_clean {
            system_prompt.push_str("\nUser playlist goal: ");
            system_prompt.push_str(p);
        }

        let url = format!("{}/chat/completions", cfg.router_base_url.trim_end_matches('/'));
        let mut req = self
            .http
            .post(&url)
            .timeout(Duration::from_secs(60))
            .header("Content-Type", "application/json")
            .json(&json!({
                "model": cfg.router_model,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": format!("Channel: {channel_title}\nVideos:\n{}", lines.join("\n")) }
                ],
                "temperature": 0.4,
                "stream": false
            }));
        if !cfg.router_api_key.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", cfg.router_api_key.trim()));
        }

        let resp = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("9router request failed: {e}")))?;
        if !resp.status().is_success() {
            let code = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(CoreError::Internal(format!(
                "9router returned HTTP {code}: {}",
                text.chars().take(240).collect::<String>()
            )));
        }

        let payload: Value = resp
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid 9router JSON response: {e}")))?;
        let content = payload
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                CoreError::Internal("9router response missing choices[0].message.content".to_string())
            })?;

        let playlist = parse_9router_playlist(
            content,
            channel_id,
            channel_title,
            candidates,
            prompt_clean,
        )
        .ok_or_else(|| {
            CoreError::Internal(
                "9router did not return any valid videos for the AI playlist.".to_string(),
            )
        })?;

        self.db.save_ai_channel_playlist(&playlist)?;
        Ok(playlist)
    }

    pub fn queue_download(
        &self,
        video: VideoSummary,
        session: Option<GoogleSession>,
        ai_selected: bool,
        ai_reason: Option<String>,
    ) -> Result<CachedVideoEntry> {
        if !is_valid_video_id(&video.id) {
            return Err(CoreError::Internal("Invalid video ID for caching".to_string()));
        }

        {
            let mut active = self.active_downloads.lock().expect("active downloads mutex");
            if active.contains(&video.id) {
                if let Some(existing) = self.db.get_cached_video(&video.id)? {
                    return Ok(existing);
                }
            }
            active.insert(video.id.clone());
        }

        let now = Utc::now().timestamp();
        let final_path = self.cache_dir.join(format!("{}.mp4", video.id));
        let cfg = self.load_config();
        let entry = CachedVideoEntry {
            video_id: video.id.clone(),
            title: video.title.clone(),
            channel_id: video.channel_id.clone(),
            channel_title: video.channel_title.clone(),
            thumbnail_url: video.thumbnail_url.clone(),
            duration_seconds: video.duration_seconds,
            duration_text: video.duration_text.clone(),
            view_count_text: video.view_count_text.clone(),
            published_text: video.published_text.clone(),
            file_path: final_path.display().to_string(),
            mime_type: "video/mp4".to_string(),
            quality_label: Some(cfg.max_quality.clone()),
            file_size_bytes: 0,
            status: "downloading".to_string(),
            progress_percent: 0,
            ai_selected,
            ai_reason,
            error_message: None,
            created_at: now,
            completed_at: None,
            last_accessed_at: now,
        };
        let _ = self.db.upsert_video_metadata(&video);
        self.db.upsert_cached_video(&entry)?;

        let handle = match tokio::runtime::Handle::try_current() {
            Ok(h) => h,
            Err(_) => {
                if let Ok(mut active) = self.active_downloads.lock() {
                    active.remove(&video.id);
                }
                return Err(CoreError::Internal(
                    "Background download runtime unavailable.".to_string(),
                ));
            }
        };

        let mgr = self.clone();
        let vid = video.id.clone();
        handle.spawn(async move {
            let permit = mgr.download_sem.clone().acquire_owned().await;
            let result = mgr.perform_download(&vid, session, cfg).await;
            drop(permit);
            if let Ok(mut active) = mgr.active_downloads.lock() {
                active.remove(&vid);
            }
            match result {
                Ok((bytes, quality)) => {
                    let done_at = Utc::now().timestamp();
                    let _ = mgr.db.update_cached_video_state(
                        &vid,
                        "ready",
                        100,
                        bytes,
                        Some(&quality),
                        None,
                        Some(done_at),
                    );
                    info!(video_id = %vid, bytes, quality = %quality, "Cached video ready for offline playback");
                    mgr.enforce_storage_limits();
                }
                Err(err) => {
                    warn!(video_id = %vid, error = %err, "Video cache download failed");
                    remove_temp_files(&mgr.cache_dir, &vid);
                    let _ = mgr.db.update_cached_video_state(
                        &vid,
                        "failed",
                        0,
                        0,
                        None,
                        Some(&err.to_string()),
                        None,
                    );
                }
            }
        });

        Ok(entry)
    }

    pub async fn run_smart_download(
        &self,
        session: Option<GoogleSession>,
        language_hint: Option<&str>,
    ) -> Result<SmartDownloadRunResult> {
        self.enforce_storage_limits();
        let cfg = self.load_config();
        let items = self.db.list_cached_videos().unwrap_or_default();
        let occupied = items
            .iter()
            .filter(|i| matches!(i.status.as_str(), "ready" | "downloading" | "queued"))
            .count();
        let slots = cfg.max_cached_videos.saturating_sub(occupied);
        if slots == 0 {
            return Ok(SmartDownloadRunResult {
                selected_count: 0,
                queued_video_ids: Vec::new(),
                selections: Vec::new(),
                message: format!(
                    "Cache is already full ({occupied}/{} videos). Increase limit or delete watched videos.",
                    cfg.max_cached_videos
                ),
            });
        }

        let candidates = self
            .db
            .list_smart_cache_candidates(&cfg.source_feed, cfg.max_duration_minutes, 40)?;
        if candidates.is_empty() {
            return Ok(SmartDownloadRunResult {
                selected_count: 0,
                queued_video_ids: Vec::new(),
                selections: Vec::new(),
                message: "No unwatched candidate videos found in local feed cache yet. Browse Home or Subscriptions first.".to_string(),
            });
        }

        let selections = self
            .select_videos_with_9router(&cfg, &candidates, slots, language_hint)
            .await?;

        let mut queued_video_ids = Vec::new();
        for sel in &selections {
            if let Some(video) = candidates.iter().find(|c| c.id == sel.video_id) {
                if self
                    .queue_download(video.clone(), session.clone(), true, Some(sel.reason.clone()))
                    .is_ok()
                {
                    queued_video_ids.push(sel.video_id.clone());
                }
            }
        }

        let _ = self
            .db
            .set_meta(META_LAST_RUN_KEY, &Utc::now().timestamp().to_string());

        Ok(SmartDownloadRunResult {
            selected_count: queued_video_ids.len(),
            queued_video_ids,
            selections,
            message: format!("AI 9router queued {} video(s) for smart caching.", slots.min(candidates.len())),
        })
    }

    pub fn enforce_storage_limits(&self) {
        let cfg = self.load_config();
        let max_bytes = cfg.max_storage_mb * 1024 * 1024;
        let mut ready: Vec<CachedVideoEntry> = self
            .db
            .list_cached_videos()
            .unwrap_or_default()
            .into_iter()
            .filter(|i| i.status == "ready")
            .collect();

        if ready.is_empty() {
            return;
        }

        let mut total_bytes: u64 = ready.iter().map(|i| i.file_size_bytes).sum();
        if ready.len() <= cfg.max_cached_videos && total_bytes <= max_bytes {
            return;
        }

        // 1) Evict watched videos first when enabled.
        if cfg.auto_evict_watched {
            let mut keep = Vec::with_capacity(ready.len());
            for item in ready {
                let over_limits =
                    keep.len() + 1 > cfg.max_cached_videos || total_bytes > max_bytes;
                let watched = self.db.is_video_watched(&item.video_id).unwrap_or(false);
                if over_limits && watched {
                    total_bytes = total_bytes.saturating_sub(item.file_size_bytes);
                    let _ = self.delete_cached_video(&item.video_id);
                    info!(video_id = %item.video_id, "Evicted watched cached video");
                } else {
                    keep.push(item);
                }
            }
            ready = keep;
        }

        // 2) Evict oldest accessed ready videos until within both count and byte caps.
        ready.sort_by_key(|i| i.last_accessed_at);
        let mut idx = 0usize;
        while (ready.len().saturating_sub(idx) > cfg.max_cached_videos || total_bytes > max_bytes)
            && idx < ready.len()
        {
            let victim = &ready[idx];
            total_bytes = total_bytes.saturating_sub(victim.file_size_bytes);
            let _ = self.delete_cached_video(&victim.video_id);
            info!(video_id = %victim.video_id, "Evicted oldest cached video to enforce storage cap");
            idx += 1;
        }
    }

    async fn perform_download(
        &self,
        video_id: &str,
        session: Option<GoogleSession>,
        cfg: SmartCacheConfig,
    ) -> Result<(u64, String)> {
        let target_height = cfg.target_height();
        let final_path = self.cache_dir.join(format!("{video_id}.mp4"));
        let _ = std::fs::create_dir_all(&self.cache_dir);
        let mut last_err: Option<CoreError> = None;
        let mut tried_clients = Vec::new();
        let mut saw_403 = false;

        // Try every InnerTube client profile (ANDROID_VR -> IOS -> ANDROID -> WEB).
        // When YouTube enforces PO-Token / HTTP 403 on one client, fail over to the next.
        let candidates = self
            .player_resolver
            .resolve_all(session.as_ref(), video_id)
            .await;

        for (client_name, stream_set) in candidates {
            tried_clients.push(client_name);
            match self
                .try_download_from_stream_set(video_id, client_name, &stream_set, target_height, &final_path)
                .await
            {
                Ok(res) => {
                    info!(video_id = %video_id, client = client_name, "Download succeeded via InnerTube client");
                    return Ok(res);
                }
                Err(err) => {
                    let msg = err.to_string();
                    if msg.contains("403") {
                        saw_403 = true;
                    }
                    warn!(video_id = %video_id, client = client_name, error = %msg, "Client profile failed; trying next");
                    last_err = Some(err);
                }
            }
        }

        // Rock-solid fallback: if every raw InnerTube profile failed / was PO-Token blocked
        // and `yt-dlp` is installed on the host, delegate download to `yt-dlp`.
        if let Some(ref ytdlp_bin) = self.yt_dlp_path {
            info!(video_id = %video_id, "Falling back to yt-dlp for download");
            let _ = self.db.update_cached_video_state(
                video_id,
                "downloading",
                15,
                0,
                Some(&cfg.max_quality),
                None,
                None,
            );
            match self
                .download_with_yt_dlp(ytdlp_bin, video_id, target_height, &final_path)
                .await
            {
                Ok(res) => return Ok(res),
                Err(err) => {
                    warn!(video_id = %video_id, error = %err, "yt-dlp fallback failed");
                    last_err = Some(err);
                }
            }
        }

        let clients_str = if tried_clients.is_empty() {
            "none".to_string()
        } else {
            tried_clients.join(",")
        };
        if saw_403 && self.yt_dlp_path.is_none() {
            return Err(CoreError::Internal(format!(
                "YouTube returned HTTP 403 (PO-Token blocked) across clients [{clients_str}]. Install yt-dlp (`brew install yt-dlp`) to enable automatic fallback downloads."
            )));
        }

        Err(match last_err {
            Some(err) => CoreError::Internal(format!("{err} [clients={clients_str}]")),
            None => CoreError::Internal(format!(
                "No downloadable streams found across YouTube clients [{clients_str}]."
            )),
        })
    }

    async fn try_download_from_stream_set(
        &self,
        video_id: &str,
        client_name: &str,
        stream_set: &PlaybackStreamSet,
        target_height: u32,
        final_path: &Path,
    ) -> Result<(u64, String)> {
        let mut last_err: Option<CoreError> = None;
        let mut tried_progressive = false;

        // Fast path: progressive MP4 when available (single request, no mux needed).
        if target_height <= 360 || self.ffmpeg_path.is_none() {
            if let Some(prog) = pick_progressive_mp4(stream_set, target_height) {
                tried_progressive = true;
                match self.download_progressive(video_id, prog, final_path).await {
                    Ok(res) => return Ok(res),
                    Err(err) => {
                        warn!(video_id = %video_id, client = client_name, error = %err, "Progressive MP4 failed");
                        last_err = Some(err);
                    }
                }
            }
        }

        // Adaptive video + audio muxed with ffmpeg (works for ALL target qualities including 360p).
        if let Some(ref ffmpeg_bin) = self.ffmpeg_path {
            if let (Some(v_fmt), Some(a_fmt)) = (
                pick_adaptive_video(stream_set, target_height),
                pick_adaptive_audio(stream_set),
            ) {
                let v_part = self.cache_dir.join(format!("{video_id}.video.part"));
                let a_part = self.cache_dir.join(format!("{video_id}.audio.part"));
                let mux_tmp = self.cache_dir.join(format!("{video_id}.mp4.tmp"));
                let quality = v_fmt
                    .quality_label
                    .clone()
                    .unwrap_or_else(|| format!("{}p", v_fmt.height.unwrap_or(target_height)));

                let v_res = self.download_stream_to_file(video_id, v_fmt, &v_part, 0, 75).await;
                let a_res = match &v_res {
                    Ok(_) => self.download_stream_to_file(video_id, a_fmt, &a_part, 75, 92).await,
                    Err(e) => Err(CoreError::Internal(e.to_string())),
                };

                match (v_res, a_res) {
                    (Ok(_), Ok(_)) => {
                        let _ = self.db.update_cached_video_state(
                            video_id,
                            "downloading",
                            95,
                            0,
                            Some(&quality),
                            None,
                            None,
                        );
                        let ffmpeg_owned = ffmpeg_bin.clone();
                        let vp = v_part.clone();
                        let ap = a_part.clone();
                        let mt = mux_tmp.clone();
                        let v_mime = v_fmt.mime_type.clone();
                        let a_mime = a_fmt.mime_type.clone();
                        let mux_res = tokio::task::spawn_blocking(move || -> Result<()> {
                            let args = build_ffmpeg_mux_args(&v_mime, &a_mime, &vp, &ap, &mt);
                            let output = Command::new(ffmpeg_owned)
                                .args(args)
                                .output()
                                .map_err(|e| CoreError::Internal(format!("ffmpeg exec failed: {e}")))?;
                            if !output.status.success() {
                                let stderr = String::from_utf8_lossy(&output.stderr);
                                return Err(CoreError::Internal(format!(
                                    "ffmpeg mux failed: {}",
                                    stderr.chars().take(240).collect::<String>()
                                )));
                            }
                            Ok(())
                        })
                        .await
                        .map_err(|e| CoreError::Internal(e.to_string()))?;

                        remove_file_if_exists(&v_part);
                        remove_file_if_exists(&a_part);

                        match mux_res {
                            Ok(()) if mux_tmp.is_file() => {
                                std::fs::rename(&mux_tmp, final_path)?;
                                let size = std::fs::metadata(final_path)?.len();
                                return Ok((size, quality));
                            }
                            Ok(()) => {
                                remove_file_if_exists(&mux_tmp);
                                last_err = Some(CoreError::Internal(
                                    "ffmpeg produced no output file".to_string(),
                                ));
                            }
                            Err(err) => {
                                remove_file_if_exists(&mux_tmp);
                                warn!(video_id = %video_id, client = client_name, error = %err, "ffmpeg mux failed");
                                last_err = Some(err);
                            }
                        }
                    }
                    (Err(err), _) | (_, Err(err)) => {
                        remove_file_if_exists(&v_part);
                        remove_file_if_exists(&a_part);
                        last_err = Some(err);
                    }
                }
            }
        }

        // Progressive MP4 fallback (if not already tried above).
        if !tried_progressive {
            if let Some(prog) = pick_progressive_mp4(stream_set, target_height) {
                match self.download_progressive(video_id, prog, final_path).await {
                    Ok(res) => return Ok(res),
                    Err(err) => last_err = Some(err),
                }
            }
        }

        // HLS manifest fallback via ffmpeg.
        if let (Some(ref ffmpeg_bin), Some(ref hls_url)) =
            (&self.ffmpeg_path, &stream_set.hls_manifest_url)
        {
            let hls_tmp = self.cache_dir.join(format!("{video_id}.mp4.tmp"));
            let _ = self.db.update_cached_video_state(
                video_id,
                "downloading",
                20,
                0,
                Some("HLS"),
                None,
                None,
            );
            let ffmpeg_owned = ffmpeg_bin.clone();
            let url_owned = hls_url.clone();
            let tmp_owned = hls_tmp.clone();
            let hls_res = tokio::task::spawn_blocking(move || -> Result<()> {
                let output = Command::new(ffmpeg_owned)
                    .args([
                        "-y",
                        "-i",
                        &url_owned,
                        "-c",
                        "copy",
                        "-bsf:a",
                        "aac_adtstoasc",
                        "-movflags",
                        "+faststart",
                        tmp_owned.to_str().unwrap_or(""),
                    ])
                    .output()
                    .map_err(|e| CoreError::Internal(format!("ffmpeg HLS exec failed: {e}")))?;
                if !output.status.success() {
                    let stderr = String::from_utf8_lossy(&output.stderr);
                    return Err(CoreError::Internal(format!(
                        "ffmpeg HLS download failed: {}",
                        stderr.chars().take(240).collect::<String>()
                    )));
                }
                Ok(())
            })
            .await
            .map_err(|e| CoreError::Internal(e.to_string()))?;

            match hls_res {
                Ok(()) if hls_tmp.is_file() => {
                    std::fs::rename(&hls_tmp, final_path)?;
                    let size = std::fs::metadata(final_path)?.len();
                    return Ok((size, format!("{}p", target_height)));
                }
                Ok(()) => {
                    remove_file_if_exists(&hls_tmp);
                    last_err = Some(CoreError::Internal("ffmpeg HLS produced no output file".to_string()));
                }
                Err(err) => {
                    remove_file_if_exists(&hls_tmp);
                    last_err = Some(err);
                }
            }
        }

        let summary = format!(
            "progressive={}, video={}, audio={}, hls={}, ffmpeg={}",
            stream_set.progressive_formats.len(),
            stream_set.video_formats.len(),
            stream_set.audio_formats.len(),
            stream_set.hls_manifest_url.is_some(),
            self.ffmpeg_path.is_some(),
        );
        Err(match last_err {
            Some(err) => CoreError::Internal(format!("{err} ({summary})")),
            None => CoreError::Internal(format!("No downloadable MP4 stream ({summary})")),
        })
    }

    async fn download_with_yt_dlp(
        &self,
        ytdlp_bin: &Path,
        video_id: &str,
        target_height: u32,
        final_path: &Path,
    ) -> Result<(u64, String)> {
        remove_temp_files(&self.cache_dir, video_id);
        let ytdlp_prefix = format!("{video_id}.ytdlp.");
        let output_template = self.cache_dir.join(format!("{ytdlp_prefix}%(ext)s"));
        let expected_mp4 = self.cache_dir.join(format!("{ytdlp_prefix}mp4"));
        let ytdlp_owned = ytdlp_bin.to_path_buf();
        let ffmpeg_opt = self.ffmpeg_path.clone();
        let template_owned = output_template.clone();
        let url = format!("https://www.youtube.com/watch?v={video_id}");
        let fmt_selector = format!(
            "best[height<={target_height}][ext=mp4]/bestvideo[height<={target_height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<={target_height}]+bestaudio/best[height<={target_height}]/best"
        );

        let res = tokio::task::spawn_blocking(move || -> Result<()> {
            let mut cmd = Command::new(ytdlp_owned);
            cmd.args([
                "--no-playlist",
                "--no-warnings",
                "--no-continue",
                "--force-overwrites",
                "-f",
                &fmt_selector,
                "--merge-output-format",
                "mp4",
                "--remux-video",
                "mp4",
                "-o",
                template_owned.to_str().unwrap_or(""),
            ]);
            if let Some(ffmpeg_bin) = ffmpeg_opt {
                cmd.args(["--ffmpeg-location", ffmpeg_bin.to_str().unwrap_or("")]);
            }
            cmd.arg(&url);

            let output = cmd
                .output()
                .map_err(|e| CoreError::Internal(format!("yt-dlp exec failed: {e}")))?;
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr);
                return Err(CoreError::Internal(format!(
                    "yt-dlp failed: {}",
                    stderr.chars().take(240).collect::<String>()
                )));
            }
            Ok(())
        })
        .await
        .map_err(|e| CoreError::Internal(e.to_string()))?;

        res?;

        let produced = find_ytdlp_output(&self.cache_dir, video_id, &expected_mp4).ok_or_else(|| {
            CoreError::Internal(
                "yt-dlp completed but output file was not found.".to_string(),
            )
        })?;
        std::fs::rename(&produced, final_path)?;
        remove_temp_files(&self.cache_dir, video_id);
        let size = std::fs::metadata(final_path)?.len();
        Ok((size, format!("{target_height}p")))
    }

    async fn download_progressive(
        &self,
        video_id: &str,
        prog: &StreamFormat,
        final_path: &Path,
    ) -> Result<(u64, String)> {
        let quality = prog
            .quality_label
            .clone()
            .unwrap_or_else(|| format!("{}p", prog.height.unwrap_or(360)));
        let tmp_path = self.cache_dir.join(format!("{video_id}.mp4.tmp"));
        let bytes = self
            .download_stream_to_file(video_id, prog, &tmp_path, 0, 99)
            .await?;
        std::fs::rename(&tmp_path, final_path)?;
        Ok((bytes, quality))
    }

    async fn download_stream_to_file(
        &self,
        video_id: &str,
        fmt: &StreamFormat,
        dest_path: &Path,
        progress_start: u8,
        progress_end: u8,
    ) -> Result<u64> {
        let mut req = self.http.get(&fmt.url);
        if let Some(ref ua) = fmt.user_agent {
            req = req.header("User-Agent", ua);
        }
        let mut resp = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Stream download failed: {e}")))?;

        // Googlevideo frequently blocks unbounded full-file GETs with HTTP 403 while allowing
        // 1 MiB byte-range requests. Fall back to chunked range downloads automatically.
        if resp.status().as_u16() == 403 {
            return self
                .download_stream_chunked_range(
                    video_id,
                    fmt,
                    dest_path,
                    progress_start,
                    progress_end,
                )
                .await;
        }

        if !resp.status().is_success() {
            return Err(CoreError::Internal(format!(
                "Stream server returned HTTP {}",
                resp.status()
            )));
        }

        let total = resp.content_length().or(fmt.content_length).unwrap_or(0);
        let mut file = std::fs::File::create(dest_path)?;
        let mut downloaded = 0u64;
        let mut last_pct = progress_start;

        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|e| CoreError::Internal(format!("Stream read error: {e}")))?
        {
            file.write_all(&chunk)?;
            downloaded = downloaded.saturating_add(chunk.len() as u64);
            if total > 0 {
                let frac = (downloaded as f64 / total as f64).clamp(0.0, 1.0);
                let pct = progress_start
                    + ((progress_end.saturating_sub(progress_start) as f64) * frac).round() as u8;
                if pct >= last_pct.saturating_add(5) || pct == progress_end {
                    last_pct = pct;
                    let _ = self.db.update_cached_video_state(
                        video_id,
                        "downloading",
                        pct,
                        downloaded,
                        None,
                        None,
                        None,
                    );
                }
            }
        }
        file.flush()?;
        Ok(downloaded)
    }

    async fn download_stream_chunked_range(
        &self,
        video_id: &str,
        fmt: &StreamFormat,
        dest_path: &Path,
        progress_start: u8,
        progress_end: u8,
    ) -> Result<u64> {
        const CHUNK_BYTES: u64 = 1024 * 1024;
        let mut total = fmt.content_length.unwrap_or(0);
        let mut offset = 0u64;
        let mut last_pct = progress_start;
        let mut file = std::fs::File::create(dest_path)?;

        loop {
            let end = if total > 0 {
                (offset + CHUNK_BYTES - 1).min(total - 1)
            } else {
                offset + CHUNK_BYTES - 1
            };
            let mut req = self
                .http
                .get(&fmt.url)
                .header("Range", format!("bytes={offset}-{end}"));
            if let Some(ref ua) = fmt.user_agent {
                req = req.header("User-Agent", ua);
            }
            let mut resp = req
                .send()
                .await
                .map_err(|e| CoreError::Internal(format!("Range stream download failed: {e}")))?;

            let status = resp.status().as_u16();
            if status == 416 {
                break;
            }
            if !resp.status().is_success() {
                return Err(CoreError::Internal(format!(
                    "Stream server returned HTTP {status} (range fallback)"
                )));
            }
            if total == 0 {
                if let Some(cr) = resp
                    .headers()
                    .get("content-range")
                    .and_then(|v| v.to_str().ok())
                {
                    if let Some((_, tot_str)) = cr.split_once('/') {
                        if let Ok(parsed) = tot_str.trim().parse::<u64>() {
                            total = parsed;
                        }
                    }
                }
            }

            let mut received_in_chunk = 0u64;
            while let Some(chunk) = resp
                .chunk()
                .await
                .map_err(|e| CoreError::Internal(format!("Range stream read error: {e}")))?
            {
                file.write_all(&chunk)?;
                let n = chunk.len() as u64;
                offset = offset.saturating_add(n);
                received_in_chunk = received_in_chunk.saturating_add(n);
            }

            if total > 0 {
                let frac = (offset as f64 / total as f64).clamp(0.0, 1.0);
                let pct = progress_start
                    + ((progress_end.saturating_sub(progress_start) as f64) * frac).round() as u8;
                if pct >= last_pct.saturating_add(5) || pct == progress_end {
                    last_pct = pct;
                    let _ = self.db.update_cached_video_state(
                        video_id,
                        "downloading",
                        pct,
                        offset,
                        None,
                        None,
                        None,
                    );
                }
                if offset >= total {
                    break;
                }
            } else if status != 206 || received_in_chunk < CHUNK_BYTES {
                break;
            }
            if received_in_chunk == 0 {
                break;
            }
        }

        file.flush()?;
        Ok(offset)
    }
}

fn resolve_language_tag(language_hint: Option<&str>) -> String {
    if let Some(hint) = language_hint {
        let clean = normalize_locale_tag(hint);
        if !clean.is_empty() {
            return clean;
        }
    }
    detect_system_language()
}

fn normalize_locale_tag(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    // Strip encoding / modifier suffixes (e.g. "en_US.UTF-8@euro" -> "en-US").
    let base = trimmed
        .split(['.', '@'])
        .next()
        .unwrap_or(trimmed)
        .replace('_', "-");
    let upper = base.to_ascii_uppercase();
    if upper == "C" || upper == "POSIX" {
        return String::new();
    }
    base
}

fn detect_system_language() -> String {
    for var in ["YT_LANGUAGE", "LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(val) = std::env::var(var) {
            let clean = normalize_locale_tag(&val);
            if !clean.is_empty() {
                return clean;
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("defaults")
            .args(["read", "-g", "AppleLanguages"])
            .output()
        {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                for line in text.lines() {
                    let item = line.trim().trim_matches(|c| c == '(' || c == ')' || c == ',' || c == '"');
                    let clean = normalize_locale_tag(item);
                    if !clean.is_empty() {
                        return clean;
                    }
                }
            }
        }
        if let Ok(out) = Command::new("defaults")
            .args(["read", "-g", "AppleLocale"])
            .output()
        {
            if out.status.success() {
                let clean = normalize_locale_tag(&String::from_utf8_lossy(&out.stdout));
                if !clean.is_empty() {
                    return clean;
                }
            }
        }
    }

    "en-US".to_string()
}

fn format_language_name(tag: &str) -> &str {
    let primary = tag
        .split(['-', '_'])
        .next()
        .unwrap_or(tag)
        .to_ascii_lowercase();
    match primary.as_str() {
        "en" => "English",
        "id" => "Indonesian",
        "ms" => "Malay",
        "vi" => "Vietnamese",
        "ja" => "Japanese",
        "ko" => "Korean",
        "zh" => "Chinese",
        "es" => "Spanish",
        "fr" => "French",
        "de" => "German",
        "pt" => "Portuguese",
        "it" => "Italian",
        "nl" => "Dutch",
        "ru" => "Russian",
        "th" => "Thai",
        "ar" => "Arabic",
        "hi" => "Hindi",
        "tr" => "Turkish",
        "pl" => "Polish",
        _ => tag,
    }
}

fn detect_ffmpeg() -> Option<PathBuf> {
    let candidates = [
        "ffmpeg",
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ];
    for candidate in candidates {
        if let Ok(out) = Command::new(candidate).arg("-version").output() {
            if out.status.success() {
                return Some(PathBuf::from(candidate));
            }
        }
    }
    None
}

fn detect_yt_dlp() -> Option<PathBuf> {
    let candidates = [
        "yt-dlp",
        "/opt/homebrew/bin/yt-dlp",
        "/usr/local/bin/yt-dlp",
        "/usr/bin/yt-dlp",
    ];
    for candidate in candidates {
        if let Ok(out) = Command::new(candidate).arg("--version").output() {
            if out.status.success() {
                return Some(PathBuf::from(candidate));
            }
        }
    }
    None
}

fn pick_progressive_mp4<'a>(
    stream_set: &'a PlaybackStreamSet,
    target_height: u32,
) -> Option<&'a StreamFormat> {
    stream_set
        .progressive_formats
        .iter()
        .filter(|f| f.mime_type.starts_with("video/mp4") && f.height.unwrap_or(360) <= target_height)
        .max_by_key(|f| f.height.unwrap_or(0))
        .or_else(|| {
            stream_set
                .progressive_formats
                .iter()
                .filter(|f| f.mime_type.starts_with("video/mp4"))
                .min_by_key(|f| f.height.unwrap_or(9999))
        })
}

fn build_ffmpeg_mux_args(
    video_mime: &str,
    audio_mime: &str,
    video_path: &Path,
    audio_path: &Path,
    out_path: &Path,
) -> Vec<String> {
    let vp = video_path.to_str().unwrap_or("").to_string();
    let ap = audio_path.to_str().unwrap_or("").to_string();
    let op = out_path.to_str().unwrap_or("").to_string();

    let mut args = vec![
        "-y".to_string(),
        "-i".to_string(),
        vp,
        "-i".to_string(),
        ap,
    ];

    if video_mime.starts_with("video/mp4") && audio_mime.starts_with("audio/mp4") {
        args.extend(["-c".to_string(), "copy".to_string()]);
    } else if video_mime.starts_with("video/mp4") {
        args.extend([
            "-c:v".to_string(),
            "copy".to_string(),
            "-c:a".to_string(),
            "aac".to_string(),
        ]);
    } else {
        args.extend([
            "-c:v".to_string(),
            "libx264".to_string(),
            "-preset".to_string(),
            "veryfast".to_string(),
            "-crf".to_string(),
            "23".to_string(),
            "-c:a".to_string(),
            "aac".to_string(),
        ]);
    }

    args.extend(["-movflags".to_string(), "+faststart".to_string(), op]);
    args
}

fn pick_adaptive_video<'a>(
    stream_set: &'a PlaybackStreamSet,
    target_height: u32,
) -> Option<&'a StreamFormat> {
    let list = &stream_set.video_formats;
    list.iter()
        .filter(|f| {
            f.itag != 160
                && f.mime_type.starts_with("video/mp4")
                && f.codec.starts_with("avc1")
                && f.height.unwrap_or(0) <= target_height
        })
        .max_by_key(|f| (f.height.unwrap_or(0), f.bitrate))
        .or_else(|| {
            list.iter()
                .filter(|f| {
                    f.itag != 160
                        && f.mime_type.starts_with("video/mp4")
                        && f.height.unwrap_or(0) <= target_height
                })
                .max_by_key(|f| (f.height.unwrap_or(0), f.bitrate))
        })
        .or_else(|| {
            list.iter()
                .filter(|f| f.itag != 160 && f.height.unwrap_or(0) <= target_height)
                .max_by_key(|f| (f.height.unwrap_or(0), f.bitrate))
        })
        .or_else(|| {
            list.iter()
                .filter(|f| f.mime_type.starts_with("video/mp4") && f.codec.starts_with("avc1"))
                .min_by_key(|f| f.height.unwrap_or(9999))
        })
        .or_else(|| {
            list.iter()
                .filter(|f| f.mime_type.starts_with("video/mp4"))
                .min_by_key(|f| f.height.unwrap_or(9999))
        })
        .or_else(|| list.iter().min_by_key(|f| f.height.unwrap_or(9999)))
}

fn pick_adaptive_audio<'a>(stream_set: &'a PlaybackStreamSet) -> Option<&'a StreamFormat> {
    let list = &stream_set.audio_formats;
    list.iter()
        .find(|f| f.itag == 140)
        .or_else(|| {
            list.iter()
                .filter(|f| f.mime_type.starts_with("audio/mp4"))
                .max_by_key(|f| f.bitrate)
        })
        .or_else(|| list.iter().max_by_key(|f| f.bitrate))
}

fn remove_file_if_exists(path: &Path) {
    if path.exists() {
        let _ = std::fs::remove_file(path);
    }
}

fn find_ytdlp_output(cache_dir: &Path, video_id: &str, expected_mp4: &Path) -> Option<PathBuf> {
    if expected_mp4.is_file() {
        return Some(expected_mp4.to_path_buf());
    }
    let prefixes = [
        format!("{video_id}.ytdlp."),
        format!("{video_id}.mp4.tmp"),
    ];
    let entries = std::fs::read_dir(cache_dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");
        if name.ends_with(".part") || name.ends_with(".ytdl") || name.ends_with(".temp") {
            continue;
        }
        if prefixes.iter().any(|p| name.starts_with(p)) {
            return Some(path);
        }
    }
    None
}

fn remove_temp_files(cache_dir: &Path, video_id: &str) {
    for suffix in [".video.part", ".audio.part", ".mp4.tmp", ".mp4.tmp.mp4"] {
        remove_file_if_exists(&cache_dir.join(format!("{video_id}{suffix}")));
    }
    let ytdlp_prefix = format!("{video_id}.ytdlp.");
    if let Ok(entries) = std::fs::read_dir(cache_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    if name.starts_with(&ytdlp_prefix) {
                        let _ = std::fs::remove_file(path);
                    }
                }
            }
        }
    }
}

/// Parses 9router / OpenAI chat completion output into validated, deduplicated video selections.
/// Strips markdown code fences and accepts either `{"selections":[...]}` or a bare JSON array.
pub fn parse_9router_selections(
    raw: &str,
    valid_ids: &HashSet<String>,
    limit: usize,
) -> Vec<AiSelectionItem> {
    let stripped = strip_markdown_fences(raw);
    let parsed: Value = serde_json::from_str(&stripped)
        .or_else(|_| {
            // Try extracting the outermost JSON object or array if the model added prose.
            if let (Some(s), Some(e)) = (stripped.find('{'), stripped.rfind('}')) {
                if e > s {
                    if let Ok(v) = serde_json::from_str::<Value>(&stripped[s..=e]) {
                        return Ok(v);
                    }
                }
            }
            if let (Some(s), Some(e)) = (stripped.find('['), stripped.rfind(']')) {
                if e > s {
                    return serde_json::from_str::<Value>(&stripped[s..=e]);
                }
            }
            serde_json::from_str::<Value>("{}")
        })
        .unwrap_or(Value::Null);

    let arr = parsed
        .get("selections")
        .or_else(|| parsed.get("videos"))
        .and_then(|v| v.as_array())
        .or_else(|| parsed.as_array());

    let Some(arr) = arr else {
        return Vec::new();
    };

    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for item in arr {
        if out.len() >= limit {
            break;
        }
        let video_id = item
            .get("videoId")
            .or_else(|| item.get("video_id"))
            .or_else(|| item.get("id"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string());
        let Some(vid) = video_id else {
            continue;
        };
        if !valid_ids.contains(&vid) || !seen.insert(vid.clone()) {
            continue;
        }
        let reason = item
            .get("reason")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Selected by AI 9router based on your viewing profile.".to_string());
        out.push(AiSelectionItem {
            video_id: vid,
            reason,
        });
    }
    out
}

fn parse_9router_playlist(
    raw: &str,
    channel_id: &str,
    channel_title: &str,
    candidates: &[VideoSummary],
    prompt: Option<&str>,
) -> Option<AiChannelPlaylist> {
    let stripped = strip_markdown_fences(raw);
    let parsed: Value = serde_json::from_str(&stripped)
        .or_else(|_| {
            if let (Some(s), Some(e)) = (stripped.find('{'), stripped.rfind('}')) {
                if e > s {
                    return serde_json::from_str::<Value>(&stripped[s..=e]);
                }
            }
            serde_json::from_str::<Value>("{}")
        })
        .ok()?;

    let arr = parsed
        .get("items")
        .or_else(|| parsed.get("selections"))
        .or_else(|| parsed.get("videos"))
        .and_then(|v| v.as_array())?;

    let mut seen = HashSet::new();
    let mut items = Vec::new();
    for entry in arr {
        let vid = entry
            .get("videoId")
            .or_else(|| entry.get("video_id"))
            .or_else(|| entry.get("id"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim());
        let Some(vid) = vid else {
            continue;
        };
        if !seen.insert(vid.to_string()) {
            continue;
        }
        let Some(video) = candidates.iter().find(|v| v.id == vid) else {
            continue;
        };
        let reason = entry
            .get("reason")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Curated by AI 9router.".to_string());
        items.push(AiPlaylistItem {
            video: video.clone(),
            reason,
        });
    }

    if items.is_empty() {
        return None;
    }

    let title = parsed
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("AI Picks: {channel_title}"));
    let description = parsed
        .get("description")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("AI-curated playlist for {channel_title}."));
    let now = Utc::now().timestamp();
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);

    Some(AiChannelPlaylist {
        id: format!("aipl-{now}-{nanos}"),
        channel_id: channel_id.to_string(),
        channel_title: channel_title.to_string(),
        title,
        description,
        prompt: prompt.map(|s| s.to_string()),
        created_at: now,
        items,
    })
}

fn strip_markdown_fences(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        let after_lang = if let Some(nl) = rest.find('\n') {
            &rest[nl + 1..]
        } else {
            rest
        };
        if let Some(end) = after_lang.rfind("```") {
            return after_lang[..end].trim().to_string();
        }
        return after_lang.trim().to_string();
    }
    trimmed.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_smart_cache_config_bounds() {
        let cfg = SmartCacheConfig {
            router_base_url: "http://localhost:20128/v1///".into(),
            router_model: "   ".into(),
            max_cached_videos: 999,
            max_storage_mb: 10,
            max_quality: "4k".into(),
            source_feed: "unknown".into(),
            auto_interval_hours: 999,
            ..SmartCacheConfig::default()
        }
        .sanitized();

        assert_eq!(cfg.router_base_url, "http://localhost:20128/v1");
        assert_eq!(cfg.router_model, "auto");
        assert_eq!(cfg.max_cached_videos, 50);
        assert_eq!(cfg.max_storage_mb, 100);
        assert_eq!(cfg.max_quality, "720p");
        assert_eq!(cfg.source_feed, "all");
        assert_eq!(cfg.auto_interval_hours, 168);
    }

    #[test]
    fn parses_9router_selections_strips_fences_and_filters_invalid() {
        let mut valid = HashSet::new();
        valid.insert("vid11111111".to_string());
        valid.insert("vid22222222".to_string());
        valid.insert("vid33333333".to_string());

        let raw = r#"Here are my picks:
```json
{
  "selections": [
    { "videoId": "vid11111111", "reason": "Deep Rust topic" },
    { "videoId": "hallucinated", "reason": "Should be dropped" },
    { "videoId": "vid11111111", "reason": "Duplicate dropped" },
    { "video_id": "vid22222222", "reason": "Great follow-up" },
    { "videoId": "vid33333333", "reason": "Exceeds limit" }
  ]
}
```"#;
        let res = parse_9router_selections(raw, &valid, 2);
        assert_eq!(res.len(), 2);
        assert_eq!(res[0].video_id, "vid11111111");
        assert_eq!(res[0].reason, "Deep Rust topic");
        assert_eq!(res[1].video_id, "vid22222222");
    }

    #[test]
    fn parses_9router_bare_array_response() {
        let mut valid = HashSet::new();
        valid.insert("abc12345678".to_string());
        let raw = r#"[{"videoId":"abc12345678","reason":"Matches history"}]"#;
        let res = parse_9router_selections(raw, &valid, 5);
        assert_eq!(res.len(), 1);
        assert_eq!(res[0].video_id, "abc12345678");
    }

    #[test]
    fn picks_adaptive_formats_for_360p_and_webm_fallback() {
        use crate::player::VideoDetails;

        let mk_fmt = |itag: u32, mime: &str, codec: &str, h: u32, bitrate: u64, audio: bool| StreamFormat {
            itag,
            url: format!("https://rr1.googlevideo.com/v?itag={itag}"),
            mime_type: mime.to_string(),
            quality_label: if audio { None } else { Some(format!("{h}p")) },
            width: None,
            height: if audio { None } else { Some(h) },
            fps: None,
            bitrate,
            content_length: None,
            is_audio_only: audio,
            is_video_only: !audio,
            is_progressive: false,
            is_premium_bitrate: false,
            codec: codec.to_string(),
            user_agent: None,
        };

        let set = PlaybackStreamSet {
            details: VideoDetails {
                video_id: "vid36000000".into(),
                title: "Test".into(),
                author: "Auth".into(),
                channel_id: None,
                length_seconds: 60,
                view_count_text: None,
                description: String::new(),
                thumbnail_url: None,
                is_live: false,
            },
            progressive_formats: vec![],
            video_formats: vec![
                mk_fmt(243, "video/webm; codecs=\"vp9\"", "vp9", 360, 400_000, false),
                mk_fmt(136, "video/mp4; codecs=\"avc1.4d401f\"", "avc1.4d401f", 720, 1_200_000, false),
            ],
            audio_formats: vec![mk_fmt(251, "audio/webm; codecs=\"opus\"", "opus", 0, 160_000, true)],
            captions: vec![],
            tracking: crate::player::models::PlaybackTracking {
                playback_url: None,
                watchtime_url: None,
            },
            has_premium_quality: false,
            hls_manifest_url: None,
            fetched_at: 0,
        };

        let v = pick_adaptive_video(&set, 360).expect("should pick 360p webm when no mp4");
        assert_eq!(v.itag, 243);
        let a = pick_adaptive_audio(&set).expect("should fall back to opus audio");
        assert_eq!(a.itag, 251);

        let args = build_ffmpeg_mux_args(
            &v.mime_type,
            &a.mime_type,
            Path::new("v.part"),
            Path::new("a.part"),
            Path::new("out.mp4"),
        );
        assert!(args.contains(&"libx264".to_string()));
        assert!(args.contains(&"aac".to_string()));
        assert!(args.contains(&"+faststart".to_string()));

        let copy_args = build_ffmpeg_mux_args(
            "video/mp4; codecs=\"avc1\"",
            "audio/mp4; codecs=\"mp4a.40.2\"",
            Path::new("v.part"),
            Path::new("a.part"),
            Path::new("out.mp4"),
        );
        assert!(copy_args.contains(&"copy".to_string()));
    }

    #[test]
    fn normalizes_and_names_system_language_tags() {
        assert_eq!(normalize_locale_tag("en_US.UTF-8"), "en-US");
        assert_eq!(normalize_locale_tag("C"), "");
        assert_eq!(normalize_locale_tag("POSIX"), "");
        assert_eq!(format_language_name("en-US"), "English");
        assert_eq!(format_language_name("id-ID"), "Indonesian");
        assert_eq!(format_language_name("ja"), "Japanese");
        assert_eq!(resolve_language_tag(Some("id_ID.UTF-8")), "id-ID");
        assert_eq!(resolve_language_tag(Some("en-ID")), "en-ID");
    }

    #[test]
    fn finds_and_cleans_ytdlp_output_variants() {
        let dir = std::env::temp_dir().join(format!("yt-rust-ytdlp-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let expected = dir.join("abc12345678.ytdlp.mp4");
        let alt = dir.join("abc12345678.mp4.tmp.mp4");
        std::fs::write(&alt, b"video").unwrap();
        assert_eq!(find_ytdlp_output(&dir, "abc12345678", &expected), Some(alt.clone()));

        std::fs::write(&expected, b"mp4").unwrap();
        assert_eq!(find_ytdlp_output(&dir, "abc12345678", &expected), Some(expected));

        remove_temp_files(&dir, "abc12345678");
        assert!(find_ytdlp_output(&dir, "abc12345678", &dir.join("abc12345678.ytdlp.mp4")).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_9router_ai_playlist_response() {
        let mk_video = |id: &str, title: &str| VideoSummary {
            id: id.into(),
            channel_id: Some("UCfizhy".into()),
            channel_title: Some("Fizhy".into()),
            channel_avatar_url: None,
            title: title.into(),
            thumbnail_url: None,
            duration_seconds: Some(600),
            duration_text: Some("10:00".into()),
            view_count_text: None,
            published_text: None,
            is_live: false,
            is_short: false,
            percent_watched: 0,
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: 0,
            recommendation_reason: None,
            topic_cluster: None,
            updated_at: 0,
        };
        let candidates = vec![
            mk_video("vidAAAA1111", "Mystery 1"),
            mk_video("vidBBBB2222", "Mystery 2"),
        ];
        let raw = r#"```json
{
  "title": "Deep Mysteries",
  "description": "Best starting videos from Fizhy.",
  "items": [
    { "videoId": "vidAAAA1111", "reason": "Strong intro" },
    { "videoId": "invalidID", "reason": "Dropped" },
    { "videoId": "vidBBBB2222", "reason": "Great follow-up" }
  ]
}
```"#;
        let pl = parse_9router_playlist(raw, "UCfizhy", "Fizhy", &candidates, Some("Best intros"))
            .expect("parsed playlist");
        assert_eq!(pl.title, "Deep Mysteries");
        assert_eq!(pl.items.len(), 2);
        assert_eq!(pl.items[0].video.id, "vidAAAA1111");
        assert_eq!(pl.prompt.as_deref(), Some("Best intros"));
    }
}