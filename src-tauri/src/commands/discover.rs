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
    let session = state
        .session_store
        .load()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Sign in with Google to view your playlists".to_string())?;

    let page = state
        .innertube
        .fetch_playlist(&session, &playlist_id)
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
