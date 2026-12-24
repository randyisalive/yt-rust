use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;
use tauri::State;
use tokio::sync::Semaphore;
use yt_core::{is_newer_semver, ThumbnailCacheStats, UpdateCheckResult, UserStats};

use crate::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCheckResult {
    pub video_id: String,
    pub is_ai_generated: bool,
}

/// Checks a batch of video IDs for YouTube's official "Made with AI" / "How this was made"
/// disclosure inside `/youtubei/v1/next`, caching results permanently in SQLite WAL.
/// Returns cached results instantly and scans unchecked videos in parallel (max 8 concurrent).
#[tauri::command]
pub async fn check_videos_ai_batch(
    state: State<'_, AppState>,
    video_ids: Vec<String>,
) -> Result<Vec<AiCheckResult>, String> {
    let mut unique = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for id in video_ids {
        if !id.is_empty() && seen.insert(id.clone()) {
            unique.push(id);
        }
    }

    let cached = state
        .db
        .get_cached_ai_statuses(&unique)
        .map_err(|e| e.to_string())?;

    let mut results = Vec::with_capacity(unique.len());
    let mut to_fetch = Vec::new();

    for id in unique {
        if let Some(&is_ai) = cached.get(&id) {
            results.push(AiCheckResult {
                video_id: id,
                is_ai_generated: is_ai,
            });
        } else {
            to_fetch.push(id);
        }
    }

    // Cap live network checks per call so large feeds stay snappy.
    to_fetch.truncate(24);
    if to_fetch.is_empty() {
        return Ok(results);
    }

    let session = state.session_store.load().ok().flatten();
    let sem = Arc::new(Semaphore::new(8));
    let mut handles = Vec::with_capacity(to_fetch.len());

    for video_id in to_fetch {
        let client = state.innertube.clone();
        let db = state.db.clone();
        let sess = session.clone();
        let permit_sem = sem.clone();

        handles.push(tokio::spawn(async move {
            let Ok(_permit) = permit_sem.acquire_owned().await else {
                return None;
            };
            match client.check_video_ai_flag(sess.as_ref(), &video_id).await {
                Ok(is_ai) => {
                    let _ = db.set_video_ai_status(&video_id, is_ai);
                    if is_ai {
                        tracing::info!(video_id = %video_id, "Flagged video as Made with AI");
                    }
                    Some(AiCheckResult {
                        video_id,
                        is_ai_generated: is_ai,
                    })
                }
                Err(_) => None,
            }
        }));
    }

    for handle in handles {
        if let Ok(Some(item)) = handle.await {
            results.push(item);
        }
    }

    Ok(results)
}

#[tauri::command]
pub fn get_thumbnail_cache_stats(state: State<'_, AppState>) -> ThumbnailCacheStats {
    state.thumbnail_cache.stats()
}

#[tauri::command]
pub fn get_user_stats(state: State<'_, AppState>) -> Result<UserStats, String> {
    state.db.user_stats().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn record_video_open(state: State<'_, AppState>) -> Result<u64, String> {
    state
        .db
        .increment_counter("stat:videos_opened")
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_app_cache(state: State<'_, AppState>) -> Result<(), String> {
    state.cache.clear();
    state.db.clear_feed_cache().map_err(|e| e.to_string())?;
    Ok(())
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
