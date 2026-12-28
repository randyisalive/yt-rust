use std::sync::Arc;
use std::time::Instant;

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
const GITHUB_REPO_RELEASES_URL: &str = "https://github.com/randyisalive/yt-rust/releases";
const UPDATER_MANIFEST_URL: &str =
    "https://github.com/randyisalive/yt-rust/releases/latest/download/latest.json";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterCheckStep {
    pub id: String,
    pub label: String,
    pub status: String,
    pub latency_ms: u64,
    pub http_status: Option<u16>,
    pub summary: String,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterStatusReport {
    pub overall_status: String,
    pub summary: String,
    pub checked_at: String,
    pub current_version: String,
    pub endpoint_url: String,
    pub github_repo_url: String,
    pub latest_manifest_version: Option<String>,
    pub latest_github_tag: Option<String>,
    pub update_available: bool,
    pub current_platform_key: String,
    pub has_platform_artifact: bool,
    pub has_signature: bool,
    pub is_tauri_updater_working: bool,
    pub steps: Vec<UpdaterCheckStep>,
}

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

fn current_updater_platform_key() -> &'static str {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "darwin-aarch64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "darwin-x86_64"
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "windows-x86_64"
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        "windows-aarch64"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "linux-x86_64"
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        "linux-aarch64"
    }
    #[cfg(not(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "aarch64"),
        all(target_os = "linux", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "aarch64"),
    )))]
    {
        "unknown"
    }
}

#[derive(Debug, Clone)]
struct ManifestInspection {
    version: Option<String>,
    matched_key: Option<String>,
    has_artifact: bool,
    has_signature: bool,
    available_keys: Vec<String>,
    pub_date: Option<String>,
}

fn inspect_manifest_json(payload: &Value, platform_key: &str) -> ManifestInspection {
    let version = payload
        .get("version")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().trim_start_matches('v').to_string())
        .filter(|s| !s.is_empty());
    let pub_date = payload
        .get("pub_date")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let platforms = payload.get("platforms").and_then(|v| v.as_object());
    let mut available_keys = Vec::new();
    let mut matched_key = None;
    let mut has_artifact = false;
    let mut has_signature = false;

    if let Some(map) = platforms {
        available_keys = map.keys().cloned().collect();
        available_keys.sort();

        let alt_key = format!("{platform_key}-app");
        let chosen = if map.contains_key(platform_key) {
            Some(platform_key)
        } else if map.contains_key(&alt_key) {
            Some(alt_key.as_str())
        } else if platform_key.starts_with("darwin-") && map.contains_key("darwin-universal") {
            Some("darwin-universal")
        } else {
            None
        };

        if let Some(key) = chosen {
            matched_key = Some(key.to_string());
            if let Some(entry) = map.get(key) {
                has_artifact = entry
                    .get("url")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.trim().is_empty())
                    .unwrap_or(false);
                has_signature = entry
                    .get("signature")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.trim().is_empty())
                    .unwrap_or(false);
            }
        }
    }

    ManifestInspection {
        version,
        matched_key,
        has_artifact,
        has_signature,
        available_keys,
        pub_date,
    }
}

#[derive(Debug, Clone)]
struct GithubReleaseInspection {
    tag_name: Option<String>,
    published_at: Option<String>,
    asset_count: usize,
    has_latest_json: bool,
    has_tar_gz: bool,
    has_sig: bool,
    has_dmg: bool,
}

fn inspect_github_release_json(payload: &Value) -> GithubReleaseInspection {
    let tag_name = payload
        .get("tag_name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty());
    let published_at = payload
        .get("published_at")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let assets = payload
        .get("assets")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut has_latest_json = false;
    let mut has_tar_gz = false;
    let mut has_sig = false;
    let mut has_dmg = false;
    for asset in &assets {
        if let Some(name) = asset.get("name").and_then(|v| v.as_str()) {
            let lower = name.to_ascii_lowercase();
            if lower == "latest.json" {
                has_latest_json = true;
            }
            if lower.ends_with(".tar.gz") {
                has_tar_gz = true;
            }
            if lower.ends_with(".sig") {
                has_sig = true;
            }
            if lower.ends_with(".dmg") {
                has_dmg = true;
            }
        }
    }

    GithubReleaseInspection {
        tag_name,
        published_at,
        asset_count: assets.len(),
        has_latest_json,
        has_tar_gz,
        has_sig,
        has_dmg,
    }
}

async fn probe_github_api(state: &AppState, current: &str) -> (UpdaterCheckStep, Option<String>) {
    let start = Instant::now();
    let resp = state
        .auth_client
        .inner_client()
        .get(GITHUB_RELEASES_API)
        .header("User-Agent", format!("yt-rust/{current}"))
        .header("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await;
    let latency_ms = start.elapsed().as_millis() as u64;

    let response = match resp {
        Ok(r) => r,
        Err(err) => {
            return (
                UpdaterCheckStep {
                    id: "github_api".to_string(),
                    label: "GitHub Releases API".to_string(),
                    status: "error".to_string(),
                    latency_ms,
                    http_status: None,
                    summary: "Unable to reach GitHub Releases API".to_string(),
                    detail: Some(err.to_string()),
                },
                None,
            );
        }
    };

    let status_code = response.status().as_u16();
    let rate_remaining = response
        .headers()
        .get("x-ratelimit-remaining")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    if !response.status().is_success() {
        let hint = match status_code {
            404 => "No published non-draft GitHub Release found yet. Check GitHub Actions release status.",
            403 | 429 => "GitHub API rate limit reached or access denied.",
            _ => "Unexpected HTTP response from GitHub Releases API.",
        };
        let detail = match rate_remaining {
            Some(rem) => format!("{hint} (x-ratelimit-remaining: {rem})"),
            None => hint.to_string(),
        };
        return (
            UpdaterCheckStep {
                id: "github_api".to_string(),
                label: "GitHub Releases API".to_string(),
                status: if status_code == 403 || status_code == 429 {
                    "warn".to_string()
                } else {
                    "error".to_string()
                },
                latency_ms,
                http_status: Some(status_code),
                summary: format!("GitHub API returned HTTP {status_code}"),
                detail: Some(detail),
            },
            None,
        );
    }

    let payload: Value = match response.json().await {
        Ok(v) => v,
        Err(err) => {
            return (
                UpdaterCheckStep {
                    id: "github_api".to_string(),
                    label: "GitHub Releases API".to_string(),
                    status: "error".to_string(),
                    latency_ms,
                    http_status: Some(status_code),
                    summary: "GitHub API response was not valid JSON".to_string(),
                    detail: Some(err.to_string()),
                },
                None,
            );
        }
    };

    let info = inspect_github_release_json(&payload);
    let tag_display = info
        .tag_name
        .clone()
        .unwrap_or_else(|| "(no tag)".to_string());
    let mut detail_parts = vec![format!("{} asset(s)", info.asset_count)];
    detail_parts.push(if info.has_latest_json {
        "latest.json ✓".to_string()
    } else {
        "latest.json missing".to_string()
    });
    if info.has_tar_gz {
        detail_parts.push(".tar.gz ✓".to_string());
    }
    if info.has_sig {
        detail_parts.push(".sig ✓".to_string());
    }
    if info.has_dmg {
        detail_parts.push(".dmg ✓".to_string());
    }
    if let Some(pub_at) = info.published_at {
        detail_parts.push(format!("published {pub_at}"));
    }
    if let Some(rem) = rate_remaining {
        detail_parts.push(format!("rate-limit {rem} left"));
    }

    let step = if info.has_latest_json {
        UpdaterCheckStep {
            id: "github_api".to_string(),
            label: "GitHub Releases API".to_string(),
            status: "ok".to_string(),
            latency_ms,
            http_status: Some(status_code),
            summary: format!("Latest release {tag_display} includes latest.json"),
            detail: Some(detail_parts.join(" · ")),
        }
    } else {
        UpdaterCheckStep {
            id: "github_api".to_string(),
            label: "GitHub Releases API".to_string(),
            status: "warn".to_string(),
            latency_ms,
            http_status: Some(status_code),
            summary: format!("Release {tag_display} is missing latest.json updater manifest"),
            detail: Some(detail_parts.join(" · ")),
        }
    };

    (step, info.tag_name)
}

async fn probe_manifest_endpoint(
    state: &AppState,
    current: &str,
    platform_key: &str,
) -> (UpdaterCheckStep, ManifestInspection) {
    let empty = ManifestInspection {
        version: None,
        matched_key: None,
        has_artifact: false,
        has_signature: false,
        available_keys: Vec::new(),
        pub_date: None,
    };

    let start = Instant::now();
    let resp = state
        .auth_client
        .inner_client()
        .get(UPDATER_MANIFEST_URL)
        .header("User-Agent", format!("yt-rust/{current}"))
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await;
    let latency_ms = start.elapsed().as_millis() as u64;

    let response = match resp {
        Ok(r) => r,
        Err(err) => {
            return (
                UpdaterCheckStep {
                    id: "manifest".to_string(),
                    label: "Updater Manifest (latest.json)".to_string(),
                    status: "error".to_string(),
                    latency_ms,
                    http_status: None,
                    summary: "Unable to download latest.json".to_string(),
                    detail: Some(err.to_string()),
                },
                empty,
            );
        }
    };

    let status_code = response.status().as_u16();
    if !response.status().is_success() {
        let detail = if status_code == 404 {
            "latest.json was not found on the latest GitHub Release. Ensure the release workflow succeeded with TAURI_SIGNING_PRIVATE_KEY configured.".to_string()
        } else {
            format!("Endpoint returned HTTP {status_code} at {UPDATER_MANIFEST_URL}")
        };
        return (
            UpdaterCheckStep {
                id: "manifest".to_string(),
                label: "Updater Manifest (latest.json)".to_string(),
                status: "error".to_string(),
                latency_ms,
                http_status: Some(status_code),
                summary: format!("latest.json returned HTTP {status_code}"),
                detail: Some(detail),
            },
            empty,
        );
    }

    let payload: Value = match response.json().await {
        Ok(v) => v,
        Err(err) => {
            return (
                UpdaterCheckStep {
                    id: "manifest".to_string(),
                    label: "Updater Manifest (latest.json)".to_string(),
                    status: "error".to_string(),
                    latency_ms,
                    http_status: Some(status_code),
                    summary: "latest.json is not valid JSON".to_string(),
                    detail: Some(err.to_string()),
                },
                empty,
            );
        }
    };

    let info = inspect_manifest_json(&payload, platform_key);
    let version_display = info
        .version
        .as_deref()
        .map(|v| format!("v{v}"))
        .unwrap_or_else(|| "unknown version".to_string());
    let keys_display = if info.available_keys.is_empty() {
        "none".to_string()
    } else {
        info.available_keys.join(", ")
    };

    let step = match info.matched_key.as_deref() {
        None => UpdaterCheckStep {
            id: "manifest".to_string(),
            label: "Updater Manifest (latest.json)".to_string(),
            status: "error".to_string(),
            latency_ms,
            http_status: Some(status_code),
            summary: format!("No platform entry for {platform_key} in {version_display}"),
            detail: Some(format!("Available platforms: {keys_display}")),
        },
        Some(matched) if !info.has_artifact || !info.has_signature => UpdaterCheckStep {
            id: "manifest".to_string(),
            label: "Updater Manifest (latest.json)".to_string(),
            status: "error".to_string(),
            latency_ms,
            http_status: Some(status_code),
            summary: format!("Entry {matched} is missing download URL or signature"),
            detail: Some(format!(
                "url: {}, signature: {}, platforms: {keys_display}",
                if info.has_artifact { "ok" } else { "missing" },
                if info.has_signature { "ok" } else { "missing" }
            )),
        },
        Some(matched) => {
            let mut detail_parts = vec![
                format!("platform {matched}"),
                "url ✓".to_string(),
                "signature ✓".to_string(),
            ];
            if let Some(ref pub_date) = info.pub_date {
                detail_parts.push(format!("pub_date {pub_date}"));
            }
            UpdaterCheckStep {
                id: "manifest".to_string(),
                label: "Updater Manifest (latest.json)".to_string(),
                status: "ok".to_string(),
                latency_ms,
                http_status: Some(status_code),
                summary: format!("Valid manifest {version_display} for {matched}"),
                detail: Some(detail_parts.join(" · ")),
            }
        }
    };

    (step, info)
}

async fn probe_tauri_updater(app: &AppHandle, current: &str) -> (UpdaterCheckStep, bool, bool) {
    let start = Instant::now();
    let updater = match app.updater() {
        Ok(u) => u,
        Err(err) => {
            return (
                UpdaterCheckStep {
                    id: "tauri_updater".to_string(),
                    label: "Tauri Signed Updater Plugin".to_string(),
                    status: "error".to_string(),
                    latency_ms: start.elapsed().as_millis() as u64,
                    http_status: None,
                    summary: "Failed to initialize Tauri updater plugin".to_string(),
                    detail: Some(err.to_string()),
                },
                false,
                false,
            );
        }
    };

    match updater.check().await {
        Ok(Some(update)) => {
            let latency_ms = start.elapsed().as_millis() as u64;
            let latest = update.version.clone();
            (
                UpdaterCheckStep {
                    id: "tauri_updater".to_string(),
                    label: "Tauri Signed Updater Plugin".to_string(),
                    status: "ok".to_string(),
                    latency_ms,
                    http_status: None,
                    summary: format!("Working — update v{latest} available (running v{current})"),
                    detail: Some(format!(
                        "Endpoint responded and update metadata validated cleanly for v{latest}."
                    )),
                },
                true,
                true,
            )
        }
        Ok(None) => {
            let latency_ms = start.elapsed().as_millis() as u64;
            (
                UpdaterCheckStep {
                    id: "tauri_updater".to_string(),
                    label: "Tauri Signed Updater Plugin".to_string(),
                    status: "ok".to_string(),
                    latency_ms,
                    http_status: None,
                    summary: format!("Working — up to date on v{current}"),
                    detail: Some("Signed updater check completed with no newer version available.".to_string()),
                },
                true,
                false,
            )
        }
        Err(err) => {
            let latency_ms = start.elapsed().as_millis() as u64;
            (
                UpdaterCheckStep {
                    id: "tauri_updater".to_string(),
                    label: "Tauri Signed Updater Plugin".to_string(),
                    status: "error".to_string(),
                    latency_ms,
                    http_status: None,
                    summary: "Tauri updater check failed".to_string(),
                    detail: Some(err.to_string()),
                },
                false,
                false,
            )
        }
    }
}

/// Runs end-to-end diagnostics against the GitHub Releases API, `latest.json` manifest,
/// and Tauri v2's signed updater plugin so users can see whether auto-update works.
#[tauri::command]
pub async fn check_updater_status(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UpdaterStatusReport, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let platform_key = current_updater_platform_key().to_string();

    let ((github_step, latest_github_tag), (manifest_step, manifest_info), (tauri_step, is_working, update_available)) = tokio::join!(
        probe_github_api(&state, &current),
        probe_manifest_endpoint(&state, &current, &platform_key),
        probe_tauri_updater(&app, &current),
    );

    let has_error = !is_working
        || manifest_step.status == "error"
        || github_step.status == "error";
    let has_warn = manifest_step.status == "warn" || github_step.status == "warn";

    let (overall_status, summary) = if !is_working {
        (
            "error".to_string(),
            "Auto-updater check is NOT working. Inspect the failing step below.".to_string(),
        )
    } else if manifest_step.status == "error" {
        (
            "error".to_string(),
            "Manifest check failed — verify latest.json and signing secrets on GitHub.".to_string(),
        )
    } else if has_error {
        (
            "warn".to_string(),
            "Tauri updater succeeded, but the GitHub Releases API check reported an error.".to_string(),
        )
    } else if has_warn {
        (
            "warn".to_string(),
            "Auto-updater responded with warnings — review details below.".to_string(),
        )
    } else if update_available {
        let ver = manifest_info
            .version
            .as_deref()
            .unwrap_or("newer version");
        (
            "ok".to_string(),
            format!("Auto-updater is working — v{ver} is ready to install."),
        )
    } else {
        (
            "ok".to_string(),
            format!("Auto-updater is working — v{current} is up to date."),
        )
    };

    Ok(UpdaterStatusReport {
        overall_status,
        summary,
        checked_at: chrono::Utc::now().to_rfc3339(),
        current_version: current,
        endpoint_url: UPDATER_MANIFEST_URL.to_string(),
        github_repo_url: GITHUB_REPO_RELEASES_URL.to_string(),
        latest_manifest_version: manifest_info.version,
        latest_github_tag,
        update_available,
        current_platform_key: platform_key,
        has_platform_artifact: manifest_info.has_artifact,
        has_signature: manifest_info.has_signature,
        is_tauri_updater_working: is_working,
        steps: vec![tauri_step, manifest_step, github_step],
    })
}

#[cfg(test)]
mod updater_status_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn inspects_valid_manifest_for_current_platform() {
        let manifest = json!({
            "version": "v0.8.14",
            "pub_date": "2026-12-28T00:00:00Z",
            "platforms": {
                "darwin-aarch64": {
                    "url": "https://github.com/randyisalive/yt-rust/releases/download/v0.8.14/yt-rust.app.tar.gz",
                    "signature": "dW50cnVzdGVk"
                },
                "darwin-x86_64": {
                    "url": "https://github.com/randyisalive/yt-rust/releases/download/v0.8.14/yt-rust.app.tar.gz",
                    "signature": "dW50cnVzdGVk"
                }
            }
        });

        let info = inspect_manifest_json(&manifest, "darwin-aarch64");
        assert_eq!(info.version.as_deref(), Some("0.8.14"));
        assert_eq!(info.matched_key.as_deref(), Some("darwin-aarch64"));
        assert!(info.has_artifact);
        assert!(info.has_signature);
        assert_eq!(info.available_keys, vec!["darwin-aarch64", "darwin-x86_64"]);
    }

    #[test]
    fn detects_missing_platform_or_signature_in_manifest() {
        let manifest = json!({
            "version": "0.8.14",
            "platforms": {
                "darwin-aarch64": {
                    "url": "https://example.com/app.tar.gz",
                    "signature": ""
                }
            }
        });

        let info_mac = inspect_manifest_json(&manifest, "darwin-aarch64");
        assert!(info_mac.has_artifact);
        assert!(!info_mac.has_signature);

        let info_linux = inspect_manifest_json(&manifest, "linux-x86_64");
        assert!(info_linux.matched_key.is_none());
        assert!(!info_linux.has_artifact);
    }

    #[test]
    fn inspects_github_release_assets() {
        let release = json!({
            "tag_name": "v0.8.14",
            "published_at": "2026-12-28T00:00:00Z",
            "assets": [
                { "name": "latest.json" },
                { "name": "yt-rust_universal.app.tar.gz" },
                { "name": "yt-rust_universal.app.tar.gz.sig" },
                { "name": "yt-rust_0.8.14_universal.dmg" }
            ]
        });

        let info = inspect_github_release_json(&release);
        assert_eq!(info.tag_name.as_deref(), Some("v0.8.14"));
        assert_eq!(info.asset_count, 4);
        assert!(info.has_latest_json);
        assert!(info.has_tar_gz);
        assert!(info.has_sig);
        assert!(info.has_dmg);
    }
}
