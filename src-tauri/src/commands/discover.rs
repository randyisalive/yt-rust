use std::time::Instant;

use tauri::State;
use yt_core::CommentItem;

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
    let session = state.session_store.load().ok().flatten();
    let page = state
        .innertube
        .search(
            session.as_ref(),
            &query,
            filter_params.as_deref(),
            continuation.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())?;

    Ok(FeedResponse {
        videos: page.videos,
        continuation: page.continuation,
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
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let (videos, source) = match playlist_id.as_str() {
            "LL" | "VLLL" => (
                state
                    .db
                    .list_local_liked_videos(&active_id, 200)
                    .map_err(|e| e.to_string())?,
                "sqlite",
            ),
            "WL" | "VLWL" => (
                state
                    .db
                    .list_want_to_watch(200)
                    .map_err(|e| e.to_string())?,
                "sqlite",
            ),
            _ => {
                let page = state
                    .innertube
                    .fetch_playlist(None, &playlist_id)
                    .await
                    .map_err(|e| e.to_string())?;
                return Ok(FeedResponse {
                    videos: page.videos,
                    continuation: page.continuation,
                    source: "network".to_string(),
                    is_stale: false,
                    fetched_at: Some(page.fetched_at),
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
        };

        return Ok(FeedResponse {
            videos,
            continuation: None,
            source: source.to_string(),
            is_stale: false,
            fetched_at: Some(chrono::Utc::now().timestamp()),
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        });
    }

    let session = state
        .session_store
        .load()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Sign in with Google to view your playlists".to_string())?;

    let page = state
        .innertube
        .fetch_playlist(Some(&session), &playlist_id)
        .await
        .map_err(|e| e.to_string())?;

    Ok(FeedResponse {
        videos: page.videos,
        continuation: page.continuation,
        source: "network".to_string(),
        is_stale: false,
        fetched_at: Some(page.fetched_at),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

#[tauri::command]
pub async fn rate_video(
    state: State<'_, AppState>,
    video_id: String,
    rating: String,
) -> Result<(), String> {
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        state
            .db
            .set_local_rating(&active_id, &video_id, &rating)
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    let session = state
        .session_store
        .load()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Sign in with Google to like/dislike videos".to_string())?;

    state
        .innertube
        .rate_video(&session, &video_id, &rating)
        .await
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
    let session = state.session_store.load().ok().flatten();
    state
        .innertube
        .fetch_comments(session.as_ref(), &video_id)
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
    let session = state.session_store.load().ok().flatten();
    let mut page = state
        .innertube
        .fetch_recommendations(session.as_ref(), &video_id, continuation.as_deref())
        .await
        .map_err(|e| e.to_string())?;

    // Overlay local watch progress & cached AI flags immediately.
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
