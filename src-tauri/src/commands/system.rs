use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::UpdaterExt;
use tokio::sync::Semaphore;
use yt_core::{
    is_newer_semver, FlaggedAiChannel, ThumbnailCacheStats, UpdateCheckResult, UserStats,
};

use crate::AppState;

pub const UPDATE_AVAILABLE_EVENT: &str = "updater:available";
pub const UPDATE_PROGRESS_EVENT: &str = "updater:progress";
const GITHUB_RELEASES_API: &str = "https://api.github.com/repos/randyisalive/yt-rust/releases/latest";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressPayload {
    pub phase: String,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: Option<u8>,
}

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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceSnapshot {
    pub timestamp: String,
    pub app_version: String,
    pub rss_mb: f64,
    pub l1_feed_entries: u64,
    pub l1_player_entries: u64,
    pub l1_hits: u64,
    pub l1_misses: u64,
    pub l1_hit_rate_percent: f64,
    pub proxy_cached_chunks: u64,
    pub proxy_cached_mb: f64,
    pub proxy_hits: u64,
    pub proxy_misses: u64,
    pub proxy_hit_rate_percent: f64,
    pub proxy_prefetched_chunks: u64,
    pub proxy_bytes_served_mb: f64,
    pub estimated_saved_mb: f64,
    pub thumbnail_cache_files: u64,
    pub thumbnail_cache_mb: f64,
    pub sqlite_db_mb: f64,
    pub js_heap_mb: Option<f64>,
    pub log_file_path: String,
}

fn read_process_rss_mb() -> f64 {
    let pid = std::process::id().to_string();
    let output = std::process::Command::new("ps")
        .args(["-o", "rss=", "-p", &pid])
        .output();
    if let Ok(out) = output {
        if out.status.success() {
            if let Ok(kb) = String::from_utf8_lossy(&out.stdout).trim().parse::<f64>() {
                return (kb / 1024.0 * 10.0).round() / 10.0;
            }
        }
    }
    0.0
}

pub async fn build_and_append_resource_log(
    state: &AppState,
    reason: &str,
    js_heap_mb: Option<f64>,
) -> ResourceSnapshot {
    let cache = state.cache.stats().await;
    let proxy = state.stream_proxy.stats();
    let thumbs = state.thumbnail_cache.stats();
    let db_bytes = state.db.health().map(|h| h.size_bytes).unwrap_or(0);
    let rss_mb = read_process_rss_mb();

    // Conservative savings estimate:
    // - Each L1 moka feed/player hit avoids a ~450 KB InnerTube network parse & JSON decode.
    // - Each Rust proxy chunk hit serves up to 1 MiB from RAM instead of re-fetching Googlevideo.
    let saved_bytes = (cache.hits as f64) * 450_000.0 + (proxy.cache_hits as f64) * (1024.0 * 1024.0);
    let estimated_saved_mb = ((saved_bytes / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let proxy_cached_mb = ((proxy.cached_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let proxy_bytes_served_mb =
        ((proxy.bytes_served as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let thumb_mb = ((thumbs.total_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let db_mb = ((db_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let timestamp = chrono::Utc::now().to_rfc3339();
    let log_path = state.log_dir.join("resources.log");

    let snap = ResourceSnapshot {
        timestamp: timestamp.clone(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        rss_mb,
        l1_feed_entries: cache.feed_entries,
        l1_player_entries: cache.player_entries,
        l1_hits: cache.hits,
        l1_misses: cache.misses,
        l1_hit_rate_percent: (cache.hit_rate_percent * 10.0).round() / 10.0,
        proxy_cached_chunks: proxy.cached_chunks,
        proxy_cached_mb,
        proxy_hits: proxy.cache_hits,
        proxy_misses: proxy.cache_misses,
        proxy_hit_rate_percent: (proxy.hit_rate_percent * 10.0).round() / 10.0,
        proxy_prefetched_chunks: proxy.prefetched_chunks,
        proxy_bytes_served_mb,
        estimated_saved_mb,
        thumbnail_cache_files: thumbs.file_count,
        thumbnail_cache_mb: thumb_mb,
        sqlite_db_mb: db_mb,
        js_heap_mb: js_heap_mb.map(|h| (h * 10.0).round() / 10.0),
        log_file_path: log_path.display().to_string(),
    };

    if std::fs::create_dir_all(&state.log_dir).is_ok() {
        use std::io::Write;
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)
        {
            let heap_str = snap
                .js_heap_mb
                .map(|h| format!("{h:.1} MB"))
                .unwrap_or_else(|| "n/a".to_string());
            let _ = writeln!(
                file,
                "[{}] v{} ({}) | RSS: {:.1} MB | JS Heap: {} | L1 Cache: {:.1}% hit ({}h/{}m, {}f/{}p) | Proxy RAM: {:.2} MB ({} chunks, {:.1}% hit, {} prefetched, {:.2} MB served) | Disk Thumbs: {:.2} MB ({} files) | SQLite WAL: {:.2} MB | Est. Network Saved: {:.2} MB",
                snap.timestamp,
                snap.app_version,
                reason,
                snap.rss_mb,
                heap_str,
                snap.l1_hit_rate_percent,
                snap.l1_hits,
                snap.l1_misses,
                snap.l1_feed_entries,
                snap.l1_player_entries,
                snap.proxy_cached_mb,
                snap.proxy_cached_chunks,
                snap.proxy_hit_rate_percent,
                snap.proxy_prefetched_chunks,
                snap.proxy_bytes_served_mb,
                snap.thumbnail_cache_mb,
                snap.thumbnail_cache_files,
                snap.sqlite_db_mb,
                snap.estimated_saved_mb,
            );
        }
    }

    snap
}

#[tauri::command]
pub async fn log_resource_stats(
    state: State<'_, AppState>,
    reason: Option<String>,
    js_heap_mb: Option<f64>,
) -> Result<ResourceSnapshot, String> {
    Ok(build_and_append_resource_log(&state, reason.as_deref().unwrap_or("manual"), js_heap_mb).await)
}

#[tauri::command]
pub fn get_bandwidth_stats(state: State<'_, AppState>) -> yt_core::BandwidthStats {
    state.bandwidth.snapshot(&state.db, Some(&state.log_dir))
}

#[tauri::command]
pub fn reset_bandwidth_stats(state: State<'_, AppState>) -> Result<yt_core::BandwidthStats, String> {
    state.bandwidth.reset(&state.db).map_err(|e| e.to_string())?;
    Ok(state.bandwidth.snapshot(&state.db, Some(&state.log_dir)))
}

async fn check_github_releases_fallback(
    state: &AppState,
    current: &str,
) -> UpdateCheckResult {
    let resp = state
        .auth_client
        .inner_client()
        .get(GITHUB_RELEASES_API)
        .header("User-Agent", format!("yt-rust/{current}"))
        .send()
        .await;

    let Ok(response) = resp else {
        return UpdateCheckResult {
            current_version: current.to_string(),
            latest_version: current.to_string(),
            has_update: false,
            release_url: None,
            release_notes: None,
        };
    };

    if !response.status().is_success() {
        return UpdateCheckResult {
            current_version: current.to_string(),
            latest_version: current.to_string(),
            has_update: false,
            release_url: None,
            release_notes: None,
        };
    }

    let payload: Value = response.json().await.unwrap_or(Value::Null);
    let latest = payload
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(current)
        .trim_start_matches('v')
        .to_string();

    UpdateCheckResult {
        has_update: is_newer_semver(current, &latest),
        current_version: current.to_string(),
        latest_version: latest,
        release_url: payload
            .get("html_url")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        release_notes: payload
            .get("body")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
    }
}

pub async fn check_updates_in_background(app: AppHandle) {
    let Ok(updater) = app.updater() else {
        return;
    };
    if let Ok(Some(update)) = updater.check().await {
        let latest = update.version.clone();
        let result = UpdateCheckResult {
            current_version: update.current_version.clone(),
            latest_version: latest.clone(),
            has_update: true,
            release_url: Some(format!(
                "https://github.com/randyisalive/yt-rust/releases/tag/v{latest}"
            )),
            release_notes: update.body.clone(),
        };
        tracing::info!(
            current = %result.current_version,
            latest = %result.latest_version,
            "Signed macOS/desktop update available"
        );
        let _ = app.emit(UPDATE_AVAILABLE_EVENT, result);
    }
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();

    // Primary path: signed Tauri v2 updater manifest (`latest.json` from GitHub Releases).
    if let Ok(updater) = app.updater() {
        match updater.check().await {
            Ok(Some(update)) => {
                let latest = update.version.clone();
                return Ok(UpdateCheckResult {
                    current_version: update.current_version.clone(),
                    latest_version: latest.clone(),
                    has_update: true,
                    release_url: Some(format!(
                        "https://github.com/randyisalive/yt-rust/releases/tag/v{latest}"
                    )),
                    release_notes: update.body.clone(),
                });
            }
            Ok(None) => {
                return Ok(UpdateCheckResult {
                    current_version: current.clone(),
                    latest_version: current,
                    has_update: false,
                    release_url: None,
                    release_notes: None,
                });
            }
            Err(err) => {
                tracing::debug!(error = %err, "Signed updater manifest unavailable; falling back to GitHub API");
            }
        }
    }

    Ok(check_github_releases_fallback(&state, &current).await)
}

/// Downloads the signed update bundle from GitHub Releases, verifies its Ed25519 signature,
/// installs it over the current `.app` bundle, and restarts the app automatically.
#[tauri::command]
pub async fn install_app_update(app: AppHandle) -> Result<(), String> {
    let updater = app
        .updater()
        .map_err(|e| format!("Updater unavailable: {e}"))?;
    let update = updater
        .check()
        .await
        .map_err(|e| format!("Update check failed: {e}"))?
        .ok_or_else(|| "Already up to date.".to_string())?;

    let app_progress = app.clone();
    let app_done = app.clone();
    let mut downloaded_total: u64 = 0;

    let _ = app.emit(
        UPDATE_PROGRESS_EVENT,
        UpdateProgressPayload {
            phase: "downloading".to_string(),
            downloaded: 0,
            total: None,
            percent: Some(0),
        },
    );

    update
        .download_and_install(
            move |chunk_len, content_len| {
                downloaded_total = downloaded_total.saturating_add(chunk_len as u64);
                let percent = content_len.filter(|&t| t > 0).map(|t| {
                    ((downloaded_total as f64 / t as f64) * 100.0)
                        .round()
                        .clamp(0.0, 100.0) as u8
                });
                let _ = app_progress.emit(
                    UPDATE_PROGRESS_EVENT,
                    UpdateProgressPayload {
                        phase: "downloading".to_string(),
                        downloaded: downloaded_total,
                        total: content_len,
                        percent,
                    },
                );
            },
            move || {
                let _ = app_done.emit(
                    UPDATE_PROGRESS_EVENT,
                    UpdateProgressPayload {
                        phase: "installing".to_string(),
                        downloaded: 0,
                        total: None,
                        percent: Some(100),
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("Failed to download or verify update: {e}"))?;

    app.restart();
}
