use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;
use tokio::sync::Semaphore;
use yt_core::{
    is_newer_semver, FlaggedAiChannel, ThumbnailCacheStats, UpdateCheckResult, UserStats,
};

use crate::AppState;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCheckInput {
    pub video_id: String,
    pub channel_id: Option<String>,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCheckResult {
    pub video_id: String,
    pub is_ai_generated: bool,
    pub ai_score: u8,
    pub ai_reasons: Option<String>,
    pub user_ai_report: i8,
}

/// Evaluates videos using the full multi-signal AI engine:
/// 1) User self-report overrides (video + channel)
/// 2) Official YouTube `howThisWasMadeSectionViewModel` / "Made with AI" disclosure
/// 3) Channel AI reputation learning
/// 4) Weighted title / description / hashtag disclosure scoring
#[tauri::command]
pub async fn check_videos_ai_batch(
    state: State<'_, AppState>,
    items: Vec<AiCheckInput>,
) -> Result<Vec<AiCheckResult>, String> {
    let mut unique = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for item in items {
        if !item.video_id.is_empty() && seen.insert(item.video_id.clone()) {
            unique.push(item);
        }
    }

    let ids: Vec<String> = unique.iter().map(|i| i.video_id.clone()).collect();
    let cached = state
        .db
        .get_cached_ai_statuses(&ids)
        .map_err(|e| e.to_string())?;

    let mut results = Vec::with_capacity(unique.len());
    let mut to_fetch = Vec::new();

    for item in unique {
        if let Some(status) = cached.get(&item.video_id) {
            results.push(AiCheckResult {
                video_id: item.video_id,
                is_ai_generated: status.is_ai_generated,
                ai_score: status.ai_score,
                ai_reasons: status.ai_reasons.clone(),
                user_ai_report: status.user_ai_report,
            });
        } else {
            to_fetch.push(item);
        }
    }

    // Immediate short-circuit for user-flagged AI channels so they hide in <1ms!
    let mut network_items = Vec::new();
    for item in to_fetch {
        if let Some(ref cid) = item.channel_id {
            if let Ok((flagged, _)) = state.db.channel_ai_reputation(cid) {
                if flagged {
                    let _ = state.db.set_video_ai_eval(
                        &item.video_id,
                        true,
                        100,
                        Some("Channel flagged as AI by you"),
                        0,
                    );
                    results.push(AiCheckResult {
                        video_id: item.video_id,
                        is_ai_generated: true,
                        ai_score: 100,
                        ai_reasons: Some("Channel flagged as AI by you".to_string()),
                        user_ai_report: 0,
                    });
                    continue;
                }
            }
        }
        network_items.push(item);
    }

    network_items.truncate(24);
    if network_items.is_empty() {
        return Ok(results);
    }

    let session = state.session_store.load().ok().flatten();
    let sem = Arc::new(Semaphore::new(8));
    let mut handles = Vec::with_capacity(network_items.len());

    for item in network_items {
        let client = state.innertube.clone();
        let db = state.db.clone();
        let sess = session.clone();
        let permit_sem = sem.clone();

        handles.push(tokio::spawn(async move {
            let Ok(_permit) = permit_sem.acquire_owned().await else {
                return None;
            };
            let (ch_flagged, ch_confirmed) = item
                .channel_id
                .as_deref()
                .and_then(|cid| db.channel_ai_reputation(cid).ok())
                .unwrap_or((false, 0));

            match client
                .evaluate_video_ai(
                    sess.as_ref(),
                    &item.video_id,
                    &item.title,
                    ch_flagged,
                    ch_confirmed,
                    None,
                )
                .await
            {
                Ok(eval) => {
                    let reasons_str = if eval.reasons.is_empty() {
                        None
                    } else {
                        Some(eval.reasons.join(" · "))
                    };
                    let _ = db.set_video_ai_eval(
                        &item.video_id,
                        eval.is_ai_generated,
                        eval.score,
                        reasons_str.as_deref(),
                        0,
                    );
                    if eval.is_ai_generated {
                        tracing::info!(
                            video_id = %item.video_id,
                            score = eval.score,
                            reasons = ?reasons_str,
                            "AI engine flagged video"
                        );
                    }
                    Some(AiCheckResult {
                        video_id: item.video_id,
                        is_ai_generated: eval.is_ai_generated,
                        ai_score: eval.score,
                        ai_reasons: reasons_str,
                        user_ai_report: 0,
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

/// User self-report for a video (`report = 1`: AI generated, `-1`: Not AI, `0`: clear override).
#[tauri::command]
pub fn report_video_ai(
    state: State<'_, AppState>,
    video_id: String,
    report: i8,
) -> Result<AiCheckResult, String> {
    let clamped = report.clamp(-1, 1);
    let (is_ai, score, reasons) = match clamped {
        1 => (true, 100, Some("Reported as AI by you")),
        -1 => (false, 0, Some("Marked as Not AI by you")),
        _ => (false, 0, None),
    };
    state
        .db
        .set_video_ai_eval(&video_id, is_ai, score, reasons, clamped)
        .map_err(|e| e.to_string())?;

    Ok(AiCheckResult {
        video_id,
        is_ai_generated: is_ai,
        ai_score: score,
        ai_reasons: reasons.map(|s| s.to_string()),
        user_ai_report: clamped,
    })
}

/// User self-report to flag or unflag an entire channel as AI-generated.
#[tauri::command]
pub fn flag_channel_ai(
    state: State<'_, AppState>,
    channel_id: String,
    title: String,
    flagged: bool,
) -> Result<Vec<FlaggedAiChannel>, String> {
    state
        .db
        .flag_channel_ai(&channel_id, &title, flagged)
        .map_err(|e| e.to_string())?;
    state
        .db
        .list_flagged_ai_channels()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_flagged_ai_channels(
    state: State<'_, AppState>,
) -> Result<Vec<FlaggedAiChannel>, String> {
    state
        .db
        .list_flagged_ai_channels()
        .map_err(|e| e.to_string())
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
