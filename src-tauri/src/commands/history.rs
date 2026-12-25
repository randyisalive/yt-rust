use std::collections::HashSet;

use chrono::Utc;
use tauri::State;
use yt_core::{HistoryGroup, VideoSummary, WatchProgress};

use crate::AppState;

/// Fetches Google's `FEhistory` AND merges every video watched locally in `yt-rust`
/// so locally watched videos ALWAYS appear at the top of Watch History and keep exact progress bars.
#[tauri::command]
pub async fn get_watch_history(
    state: State<'_, AppState>,
    _force_refresh: bool,
) -> Result<Vec<HistoryGroup>, String> {
    let local = state
        .db
        .list_recent_watch_history(120)
        .unwrap_or_default();

    let local_by_id: std::collections::HashMap<String, VideoSummary> =
        local.iter().map(|v| (v.id.clone(), v.clone())).collect();

    let mut groups: Vec<HistoryGroup> = Vec::new();
    let mut remote_seen = HashSet::new();

    if let Some(session) = state.session_store.load().ok().flatten() {
        if let Ok(page) = state.innertube.fetch_history(&session, None).await {
            for mut group in page.groups {
                for v in &mut group.videos {
                    remote_seen.insert(v.id.clone());
                    if let Some(lv) = local_by_id.get(&v.id) {
                        v.percent_watched = v.percent_watched.max(lv.percent_watched);
                        v.is_ai_generated = v.is_ai_generated || lv.is_ai_generated;
                        v.ai_score = v.ai_score.max(lv.ai_score);
                        if v.ai_reasons.is_none() {
                            v.ai_reasons = lv.ai_reasons.clone();
                        }
                    }
                }
                if !group.videos.is_empty() {
                    groups.push(group);
                }
            }
        }
    }

    // For Local Accounts or offline mode (no remote FEhistory session), group local watch history
    // into YouTube-style date buckets (Today / Yesterday / This Week / Earlier).
    if groups.is_empty() {
        return Ok(yt_core::group_local_watch_history(local));
    }

    // Any video watched in yt-rust that YouTube hasn't returned in FEhistory yet (or offline mode)
    // is ALWAYS surfaced right at the top so Watch History stays 100% in sync.
    let local_only: Vec<VideoSummary> = local
        .into_iter()
        .filter(|v| !remote_seen.contains(&v.id))
        .collect();

    if !local_only.is_empty() {
        groups.insert(
            0,
            HistoryGroup {
                label: "Watched in yt-rust".to_string(),
                videos: local_only,
            },
        );
    }

    Ok(groups)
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

    // Ensure the video record exists in SQLite `videos` so it always renders in Watch History & User Stats.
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
        updated_at: now,
    };
    let _ = state.db.upsert_video_metadata(&summary);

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
