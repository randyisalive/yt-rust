use std::time::Instant;

use tauri::State;
use yt_core::{CommentItem, LocalPlaylist, VideoSummary};

use crate::commands::feed::FeedResponse;
use crate::AppState;

#[tauri::command]
pub async fn search_youtube(
    state: State<'_, AppState>,
    query: String,
    filter_params: Option<String>,
    continuation: Option<String>,
) -> Result<FeedResponse, String> {
    let start = Instant::now();
    if continuation.is_none() && !query.trim().is_empty() {
        let active_id = state.db.active_account_scope();
        let _ = state.db.record_search_event(&active_id, &query);
    }
    let page = state
        .innertube
        .search(None, &query, filter_params.as_deref(), continuation.as_deref())
        .await
        .map_err(|e| e.to_string())?;

    Ok(FeedResponse {
        videos: page.videos,
        continuation: page.continuation,
        topic_chips: Vec::new(),
        source: "network".to_string(),
        is_stale: false,
        fetched_at: Some(page.fetched_at),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

#[tauri::command]
pub async fn get_search_suggestions(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<String>, String> {
    state
        .innertube
        .search_suggestions(&query)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_library_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
) -> Result<FeedResponse, String> {
    let start = Instant::now();
    let active_id = state.db.active_account_scope();
    let (videos, source) = match playlist_id.as_str() {
        "LL" | "VLLL" => (
            state
                .db
                .list_local_liked_videos(&active_id, 200)
                .map_err(|e| e.to_string())?,
            "sqlite",
        ),
        "WL" | "VLWL" => {
            let _ = state.db.ensure_system_playlist(&active_id, "WL", "Watch Later");
            (
                state
                    .db
                    .get_local_playlist_videos(&active_id, "WL", 500)
                    .map_err(|e| e.to_string())?,
                "sqlite",
            )
        }
        other => {
            let local = state
                .db
                .get_local_playlist_videos(&active_id, other, 500)
                .unwrap_or_default();
            if !local.is_empty() {
                (local, "sqlite")
            } else {
                let page = state
                    .innertube
                    .fetch_playlist(None, other)
                    .await
                    .map_err(|e| e.to_string())?;
                return Ok(FeedResponse {
                    videos: page.videos,
                    continuation: page.continuation,
                    topic_chips: Vec::new(),
                    source: "network".to_string(),
                    is_stale: false,
                    fetched_at: Some(page.fetched_at),
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
        }
    };

    Ok(FeedResponse {
        videos,
        continuation: None,
        topic_chips: Vec::new(),
        source: source.to_string(),
        is_stale: false,
        fetched_at: Some(chrono::Utc::now().timestamp()),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

// ---- Local Playlists CRUD ----

#[tauri::command]
pub fn list_local_playlists(state: State<'_, AppState>) -> Result<Vec<LocalPlaylist>, String> {
    let active_id = state.db.active_account_scope();
    let _ = state.db.ensure_system_playlist(&active_id, "WL", "Watch Later");
    state
        .db
        .list_local_playlists(&active_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_local_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
) -> Result<Vec<VideoSummary>, String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .get_local_playlist_videos(&active_id, &playlist_id, 500)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_local_playlist(
    state: State<'_, AppState>,
    title: String,
    description: Option<String>,
) -> Result<Vec<LocalPlaylist>, String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err("Playlist title is required.".to_string());
    }
    let active_id = state.db.active_account_scope();
    let id = format!("local-pl-{}", chrono::Utc::now().timestamp_millis());
    state
        .db
        .upsert_local_playlist(&active_id, &id, trimmed, description.as_deref(), None, false)
        .map_err(|e| e.to_string())?;
    state
        .db
        .list_local_playlists(&active_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_to_local_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    video: VideoSummary,
) -> Result<Vec<LocalPlaylist>, String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .add_video_to_local_playlist(&active_id, &playlist_id, &video)
        .map_err(|e| e.to_string())?;
    state
        .db
        .list_local_playlists(&active_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_from_local_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    video_id: String,
) -> Result<Vec<VideoSummary>, String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .remove_video_from_local_playlist(&active_id, &playlist_id, &video_id)
        .map_err(|e| e.to_string())?;
    state
        .db
        .get_local_playlist_videos(&active_id, &playlist_id, 500)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_local_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
) -> Result<Vec<LocalPlaylist>, String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .delete_local_playlist(&active_id, &playlist_id)
        .map_err(|e| e.to_string())?;
    state
        .db
        .list_local_playlists(&active_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn rate_video(
    state: State<'_, AppState>,
    video_id: String,
    rating: String,
) -> Result<(), String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .set_local_rating(&active_id, &video_id, &rating)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_video_rating(state: State<'_, AppState>, video_id: String) -> Result<String, String> {
    let active_id = state.db.active_account_scope();
    Ok(state
        .db
        .get_local_rating(&active_id, &video_id)
        .ok()
        .flatten()
        .unwrap_or_else(|| "INDIFFERENT".to_string()))
}

#[tauri::command]
pub async fn get_video_comments(
    state: State<'_, AppState>,
    video_id: String,
) -> Result<Vec<CommentItem>, String> {
    state
        .innertube
        .fetch_comments(None, &video_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_want_to_watch(
    state: State<'_, AppState>,
    video: yt_core::VideoSummary,
    want: bool,
) -> Result<Vec<String>, String> {
    state
        .db
        .set_want_to_watch(&video, want)
        .map_err(|e| e.to_string())?;
    state
        .db
        .list_want_to_watch_ids()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_want_to_watch(state: State<'_, AppState>) -> Result<Vec<yt_core::VideoSummary>, String> {
    state
        .db
        .list_want_to_watch(200)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_want_to_watch_ids(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state
        .db
        .list_want_to_watch_ids()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_video_recommendations(
    state: State<'_, AppState>,
    video_id: String,
    continuation: Option<String>,
) -> Result<FeedResponse, String> {
    let start = Instant::now();
    let mut page = state
        .innertube
        .fetch_recommendations(None, &video_id, continuation.as_deref())
        .await
        .map_err(|e| e.to_string())?;

    let ids: Vec<String> = page.videos.iter().map(|v| v.id.clone()).collect();
    if let Ok(ai_map) = state.db.get_cached_ai_statuses(&ids) {
        for v in &mut page.videos {
            if let Some(s) = ai_map.get(&v.id) {
                v.is_ai_generated = s.is_ai_generated;
                v.ai_score = s.ai_score;
                v.ai_reasons = s.ai_reasons.clone();
                v.user_ai_report = s.user_ai_report;
            }
            if let Ok(Some(p)) = state.db.get_watch_progress(&v.id) {
                v.percent_watched = v.percent_watched.max(p.percent);
            }
        }
    }
    Ok(FeedResponse {
        videos: page.videos,
        continuation: page.continuation,
        topic_chips: Vec::new(),
        source: "network".to_string(),
        is_stale: false,
        fetched_at: Some(page.fetched_at),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

#[tauri::command]
pub fn add_muted_topic(
    state: State<'_, AppState>,
    topic: String,
    source_video_id: Option<String>,
) -> Result<Vec<yt_core::MutedTopic>, String> {
    state
        .db
        .add_muted_topic(&topic, source_video_id.as_deref())
        .map_err(|e| e.to_string())?;
    state.db.list_muted_topics().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_muted_topic(
    state: State<'_, AppState>,
    topic: String,
) -> Result<Vec<yt_core::MutedTopic>, String> {
    state
        .db
        .remove_muted_topic(&topic)
        .map_err(|e| e.to_string())?;
    state.db.list_muted_topics().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_muted_topics(state: State<'_, AppState>) -> Result<Vec<yt_core::MutedTopic>, String> {
    state.db.list_muted_topics().map_err(|e| e.to_string())
}
