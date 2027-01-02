use chrono::Utc;
use tauri::State;
use yt_core::{HistoryGroup, VideoSummary, WatchProgress};

use crate::AppState;

/// Returns strictly local Watch History grouped by date bucket (Today / Yesterday / This Week / Earlier).
#[tauri::command]
pub async fn get_watch_history(
    state: State<'_, AppState>,
    _force_refresh: bool,
) -> Result<Vec<HistoryGroup>, String> {
    let local = state.db.list_recent_watch_history(200).unwrap_or_default();
    Ok(yt_core::group_local_watch_history(local))
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn report_watch_progress(
    state: State<'_, AppState>,
    video_id: String,
    channel_id: Option<String>,
    title: Option<String>,
    channel_title: Option<String>,
    thumbnail_url: Option<String>,
    duration_text: Option<String>,
    watched_seconds: u64,
    duration_seconds: u64,
    _watchtime_url: Option<String>,
    _is_final: bool,
) -> Result<WatchProgress, String> {
    let percent = if duration_seconds > 0 {
        ((watched_seconds as f64 / duration_seconds as f64) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u8
    } else {
        0
    };
    let is_watched = percent >= 85;
    let now = Utc::now().timestamp();

    let summary = VideoSummary {
        id: video_id.clone(),
        channel_id: channel_id.clone(),
        channel_title,
        channel_avatar_url: None,
        title: title.unwrap_or_default(),
        thumbnail_url: thumbnail_url
            .or_else(|| Some(format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"))),
        duration_seconds: if duration_seconds > 0 {
            Some(duration_seconds)
        } else {
            None
        },
        duration_text,
        view_count_text: None,
        published_text: None,
        is_live: false,
        is_short: false,
        percent_watched: percent,
        is_ai_generated: false,
        ai_score: 0,
        ai_reasons: None,
        user_ai_report: 0,
        recommendation_reason: None,
        topic_cluster: None,
        updated_at: now,
    };
    let _ = state.db.upsert_video_metadata(&summary);

    let progress = WatchProgress {
        video_id,
        channel_id,
        watched_seconds,
        duration_seconds,
        percent,
        is_watched,
        last_watched_at: now,
        synced_to_google: false,
    };

    state
        .db
        .upsert_watch_progress(&progress)
        .map_err(|e| e.to_string())?;

    Ok(progress)
}

#[tauri::command]
pub fn mark_video_watched(
    state: State<'_, AppState>,
    video_id: String,
    channel_id: Option<String>,
    duration_seconds: u64,
    watched: bool,
) -> Result<WatchProgress, String> {
    let progress = WatchProgress {
        video_id,
        channel_id,
        watched_seconds: if watched { duration_seconds } else { 0 },
        duration_seconds,
        percent: if watched { 100 } else { 0 },
        is_watched: watched,
        last_watched_at: Utc::now().timestamp(),
        synced_to_google: false,
    };
    state
        .db
        .upsert_watch_progress(&progress)
        .map_err(|e| e.to_string())?;
    Ok(progress)
}

#[tauri::command]
pub fn remove_history_item(state: State<'_, AppState>, video_id: String) -> Result<(), String> {
    state
        .db
        .remove_watch_progress(&video_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_video_progress(
    state: State<'_, AppState>,
    video_id: String,
) -> Result<Option<WatchProgress>, String> {
    state
        .db
        .get_watch_progress(&video_id)
        .map_err(|e| e.to_string())
}
