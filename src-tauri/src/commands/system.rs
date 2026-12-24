use serde_json::Value;
use tauri::State;
use yt_core::{is_newer_semver, ThumbnailCacheStats, UpdateCheckResult};

use crate::AppState;

#[tauri::command]
pub fn get_thumbnail_cache_stats(state: State<'_, AppState>) -> ThumbnailCacheStats {
    state.thumbnail_cache.stats()
}

#[tauri::command]
pub async fn check_for_updates(state: State<'_, AppState>) -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let url = "https://api.github.com/repos/user/yt-rust/releases/latest";

    let resp = state
        .auth_client
        .inner_client()
        .get(url)
        .header("User-Agent", format!("yt-rust/{current}"))
        .send()
        .await;

    let Ok(response) = resp else {
        return Ok(UpdateCheckResult {
            current_version: current.clone(),
            latest_version: current,
            has_update: false,
            release_url: None,
            release_notes: None,
        });
    };

    if !response.status().is_success() {
        return Ok(UpdateCheckResult {
            current_version: current.clone(),
            latest_version: current,
            has_update: false,
            release_url: None,
            release_notes: None,
        });
    }

    let payload: Value = response.json().await.unwrap_or(Value::Null);
    let latest = payload
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(&current)
        .trim_start_matches('v')
        .to_string();

    Ok(UpdateCheckResult {
        has_update: is_newer_semver(&current, &latest),
        current_version: current,
        latest_version: latest,
        release_url: payload
            .get("html_url")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        release_notes: payload
            .get("body")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
    })
}
