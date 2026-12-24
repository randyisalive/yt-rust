use chrono::Utc;
use tauri::State;
use yt_core::{HistoryGroup, WatchProgress};

use crate::AppState;

#[tauri::command]
pub async fn get_watch_history(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<Vec<HistoryGroup>, String> {
    if let Some(session) = state.session_store.load().ok().flatten() {
        if force_refresh {
            if let Ok(page) = state.innertube.fetch_history(&session, None).await {
                if !page.groups.is_empty() {
                    return Ok(page.groups);
                }
            }
        }
    }

    // Try live FEhistory first, fall back to local SQLite watch_progress ledger offline.
    if let Some(session) = state.session_store.load().ok().flatten() {
        if let Ok(page) = state.innertube.fetch_history(&session, None).await {
            if !page.groups.is_empty() {
                return Ok(page.groups);
            }
        }
    }

    let local = state
        .db
        .list_recent_watch_history(120)
        .map_err(|e| e.to_string())?;
    if local.is_empty() {
        return Ok(Vec::new());
    }

    Ok(vec![HistoryGroup {
        label: "Recently Watched (Local Cache)".to_string(),
        videos: local,
    }])
}

#[tauri::command]
pub async fn report_watch_progress(
    state: State<'_, AppState>,
    video_id: String,
    channel_id: Option<String>,
    watched_seconds: u64,
    duration_seconds: u64,
    watchtime_url: Option<String>,
    is_final: bool,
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

    let mut synced_to_google = false;
    if let (Some(session), Some(url)) = (state.session_store.load().ok().flatten(), watchtime_url) {
        if state
            .watchtime_sync
            .send_watchtime(&session, &url, watched_seconds, duration_seconds, is_final)
            .await
            .is_ok()
        {
            synced_to_google = true;
        }
    }

    let progress = WatchProgress {
        video_id,
        channel_id,
        watched_seconds,
        duration_seconds,
        percent,
        is_watched,
        last_watched_at: now,
        synced_to_google,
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
