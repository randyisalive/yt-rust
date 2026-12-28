use tauri::State;
use yt_core::{
    CachedVideoEntry, RouterTestResult, SmartCacheConfig, SmartCacheStatus,
    SmartDownloadRunResult, VideoSummary,
};

use crate::AppState;

#[tauri::command]
pub fn get_smart_cache_status(state: State<'_, AppState>) -> SmartCacheStatus {
    state.smart_cache.status()
}

#[tauri::command]
pub fn save_smart_cache_config(
    state: State<'_, AppState>,
    config: SmartCacheConfig,
) -> Result<SmartCacheConfig, String> {
    state.smart_cache.save_config(config).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn test_9router_connection(
    state: State<'_, AppState>,
    config: Option<SmartCacheConfig>,
) -> Result<RouterTestResult, String> {
    Ok(state
        .smart_cache
        .test_9router_connection(config.as_ref())
        .await)
}

#[tauri::command]
pub async fn run_smart_download(
    state: State<'_, AppState>,
    language: Option<String>,
) -> Result<SmartDownloadRunResult, String> {
    let session = state.session_store.load().ok().flatten();
    state
        .smart_cache
        .run_smart_download(session, language.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cache_video_now(
    state: State<'_, AppState>,
    video: VideoSummary,
) -> Result<CachedVideoEntry, String> {
    let session = state.session_store.load().ok().flatten();
    state
        .smart_cache
        .queue_download(video, session, false, None)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_cached_video(
    state: State<'_, AppState>,
    video_id: String,
) -> Result<SmartCacheStatus, String> {
    state
        .smart_cache
        .delete_cached_video(&video_id)
        .map_err(|e| e.to_string())?;
    Ok(state.smart_cache.status())
}

#[tauri::command]
pub fn clear_smart_video_cache(state: State<'_, AppState>) -> Result<SmartCacheStatus, String> {
    state.smart_cache.clear_all().map_err(|e| e.to_string())?;
    Ok(state.smart_cache.status())
}

#[tauri::command]
pub fn get_cached_video_url(state: State<'_, AppState>, video_id: String) -> Option<String> {
    state.smart_cache.cached_file_path(&video_id)?;
    let _ = state.db.touch_cached_video(&video_id);
    Some(format!(
        "{}/cached-video/{video_id}",
        state.stream_proxy.base_url()
    ))
}
