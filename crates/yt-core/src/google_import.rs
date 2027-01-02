use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tracing::{info, warn};

use crate::auth::{AuthClient, GoogleSession};
use crate::cache::{Database, MemoryCache, ThumbnailCache};
use crate::error::{CoreError, Result};
use crate::innertube::InnerTubeClient;
use crate::models::WatchProgress;

fn default_true() -> bool {
    true
}

fn default_history_limit() -> usize {
    1000
}

fn default_merge() -> String {
    "merge".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleImportOptions {
    #[serde(default = "default_true")]
    pub import_profile: bool,
    #[serde(default = "default_true")]
    pub import_subscriptions: bool,
    #[serde(default = "default_true")]
    pub import_history: bool,
    #[serde(default = "default_history_limit")]
    pub history_limit: usize,
    #[serde(default = "default_true")]
    pub import_liked: bool,
    #[serde(default = "default_true")]
    pub import_watch_later: bool,
    #[serde(default = "default_true")]
    pub import_playlists: bool,
    #[serde(default = "default_merge")]
    pub mode: String, // "merge" | "replace"
}

impl Default for GoogleImportOptions {
    fn default() -> Self {
        Self {
            import_profile: true,
            import_subscriptions: true,
            import_history: true,
            history_limit: 1000,
            import_liked: true,
            import_watch_later: true,
            import_playlists: true,
            mode: "merge".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleImportSummary {
    pub account_id: String,
    pub imported_at: String,
    pub mode: String,
    pub profile_updated: bool,
    pub subscriptions_imported: usize,
    pub history_imported: usize,
    pub liked_imported: usize,
    pub watch_later_imported: usize,
    pub playlists_imported: usize,
    pub playlist_items_imported: usize,
    pub cancelled: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleImportProgress {
    pub stage: String, // "starting" | "profile" | "subscriptions" | "history" | "liked" | "watch_later" | "playlists" | "rebuilding_feed" | "done" | "cancelled" | "error"
    pub message: String,
    pub percent: u8,
    pub running: bool,
    pub subscriptions_imported: usize,
    pub history_imported: usize,
    pub liked_imported: usize,
    pub watch_later_imported: usize,
    pub playlists_imported: usize,
    pub playlist_items_imported: usize,
    pub summary: Option<GoogleImportSummary>,
    pub error: Option<String>,
}

impl Default for GoogleImportProgress {
    fn default() -> Self {
        Self {
            stage: "idle".to_string(),
            message: String::new(),
            percent: 0,
            running: false,
            subscriptions_imported: 0,
            history_imported: 0,
            liked_imported: 0,
            watch_later_imported: 0,
            playlists_imported: 0,
            playlist_items_imported: 0,
            summary: None,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleImportStatus {
    pub active: Option<GoogleImportProgress>,
    pub last_import: Option<GoogleImportSummary>,
}

/// Manages at most one active ephemeral Google-to-Local data import job.
/// Holds zero cookies after the job finishes or is cancelled.
#[derive(Default)]
pub struct GoogleImportManager {
    active: Mutex<Option<GoogleImportProgress>>,
    cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
}

impl GoogleImportManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn try_start(&self) -> Option<Arc<AtomicBool>> {
        let mut active = self.active.lock().expect("import active mutex poisoned");
        if active.as_ref().map(|p| p.running).unwrap_or(false) {
            return None;
        }
        let flag = Arc::new(AtomicBool::new(false));
        *active = Some(GoogleImportProgress {
            stage: "starting".to_string(),
            message: "Starting ephemeral Google import...".to_string(),
            percent: 2,
            running: true,
            ..Default::default()
        });
        *self.cancel_flag.lock().expect("import cancel mutex poisoned") = Some(flag.clone());
        Some(flag)
    }

    pub fn update(&self, progress: GoogleImportProgress) {
        *self.active.lock().expect("import active mutex poisoned") = Some(progress);
    }

    pub fn cancel(&self) -> bool {
        if let Some(flag) = self
            .cancel_flag
            .lock()
            .expect("import cancel mutex poisoned")
            .as_ref()
        {
            flag.store(true, Ordering::SeqCst);
            return true;
        }
        false
    }

    pub fn status(&self, db: &Database) -> GoogleImportStatus {
        let active = self
            .active
            .lock()
            .expect("import active mutex poisoned")
            .clone();
        let account_id = db.active_account_scope();
        let last_import = db
            .get_meta(&format!("last_google_import:{account_id}"))
            .ok()
            .flatten()
            .and_then(|raw| serde_json::from_str::<GoogleImportSummary>(&raw).ok());
        GoogleImportStatus {
            active,
            last_import,
        }
    }
}

fn is_429_error(msg: &str) -> bool {
    msg.contains("429") || msg.to_lowercase().contains("too many requests")
}

async fn with_rate_limit_retry<T, F, Fut>(
    cancel: &AtomicBool,
    mut op: F,
) -> Result<T>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<T>>,
{
    let mut attempt = 0u32;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(CoreError::Internal("Import cancelled".to_string()));
        }
        match op().await {
            Ok(v) => return Ok(v),
            Err(err) if attempt < 3 && is_429_error(&err.to_string()) => {
                attempt += 1;
                let backoff_ms = 600u64 * (1u64 << attempt);
                warn!(attempt, backoff_ms, "YouTube HTTP 429 during import; backing off");
                tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
            }
            Err(err) => return Err(err),
        }
    }
}

/// Parses relative YouTube history group labels (e.g. `"Today"`, `"Yesterday"`, `"Dec 30"`)
/// into a monotonically decreasing anchor timestamp.
fn history_group_anchor(label: &str, group_idx: usize, now_ts: i64) -> i64 {
    let lower = label.trim().to_lowercase();
    let offset_days = if lower.contains("today") {
        0
    } else if lower.contains("yesterday") {
        1
    } else {
        (group_idx as i64).saturating_add(2)
    };
    now_ts - offset_days * 86_400
}

/// Executes a read-only, ephemeral Google-to-Local account import.
/// Ownership of `session` is taken directly and `session.wipe()` is guaranteed on every exit path.
#[allow(clippy::too_many_arguments)]
pub async fn run_google_import<F>(
    mut session: GoogleSession,
    options: GoogleImportOptions,
    account_id: String,
    db: Database,
    cache: MemoryCache,
    thumbnail_cache: ThumbnailCache,
    auth_client: AuthClient,
    innertube: InnerTubeClient,
    manager: Arc<GoogleImportManager>,
    cancel: Arc<AtomicBool>,
    mut on_progress: F,
) -> GoogleImportSummary
where
    F: FnMut(GoogleImportProgress) + Send,
{
    let mode = if options.mode.eq_ignore_ascii_case("replace") {
        "replace".to_string()
    } else {
        "merge".to_string()
    };
    let history_limit = options.history_limit.clamp(50, 5000);
    let mut progress = GoogleImportProgress {
        stage: "starting".to_string(),
        message: "Connected to Google (ephemeral in-memory session only).".to_string(),
        percent: 5,
        running: true,
        ..Default::default()
    };

    let emit = |p: &GoogleImportProgress, cb: &mut F| {
        manager.update(p.clone());
        cb(p.clone());
    };
    emit(&progress, &mut on_progress);

    let mut profile_updated = false;
    let mut cancelled = false;
    let mut fatal_error: Option<String> = None;

    // 1. Profile Identity (optional).
    if options.import_profile && !cancel.load(Ordering::SeqCst) {
        progress.stage = "profile".to_string();
        progress.message = "Fetching YouTube profile name, handle & avatar...".to_string();
        progress.percent = 10;
        emit(&progress, &mut on_progress);

        match with_rate_limit_retry(&cancel, || auth_client.fetch_account_profile(&session)).await {
            Ok(profile) => {
                let mut local_avatar = profile.avatar_url.clone();
                if let Some(ref url) = profile.avatar_url {
                    if let Ok(bytes) = innertube.http_client().get(url).send().await {
                        if let Ok(buf) = bytes.bytes().await {
                            let _ = thumbnail_cache.put(url, &buf);
                            local_avatar = Some(url.clone());
                        }
                    }
                }
                if db
                    .update_local_account_profile(
                        &account_id,
                        &profile.display_name,
                        profile.handle.as_deref(),
                        local_avatar.as_deref(),
                    )
                    .is_ok()
                {
                    profile_updated = true;
                }
            }
            Err(err) => {
                warn!(error = %err, "Google import profile step skipped");
            }
        }
    }

    // 2. Complete Subscriptions (`/guide` + paginated `FEchannels`).
    if options.import_subscriptions && !cancel.load(Ordering::SeqCst) {
        progress.stage = "subscriptions".to_string();
        progress.message = "Importing subscribed channels...".to_string();
        progress.percent = 22;
        emit(&progress, &mut on_progress);

        match with_rate_limit_retry(&cancel, || {
            innertube.fetch_subscribed_channels_paginated(&session, 15)
        })
        .await
        {
            Ok(channels) => {
                if mode == "replace" {
                    if let Ok(existing) = db.load_local_subscriptions(&account_id) {
                        for ch in existing {
                            let _ = db.remove_local_subscription(&account_id, &ch.id);
                        }
                    }
                }
                for mut ch in channels {
                    if ch.id.trim().is_empty() {
                        continue;
                    }
                    ch.is_subscribed = true;
                    if db.save_local_subscription(&account_id, &ch).is_ok() {
                        progress.subscriptions_imported += 1;
                    }
                }
                progress.message = format!(
                    "Imported {} subscribed channels.",
                    progress.subscriptions_imported
                );
                emit(&progress, &mut on_progress);
            }
            Err(err) => {
                if cancel.load(Ordering::SeqCst) {
                    cancelled = true;
                } else {
                    fatal_error.get_or_insert_with(|| format!("Subscriptions import failed: {err}"));
                }
            }
        }
    }

    // 3. Paginated Watch History (`FEhistory`).
    if options.import_history && !cancelled && !cancel.load(Ordering::SeqCst) {
        progress.stage = "history".to_string();
        progress.message = format!("Importing watch history (up to {history_limit} items)...");
        progress.percent = 40;
        emit(&progress, &mut on_progress);

        let now_ts = Utc::now().timestamp();
        let mut cont: Option<String> = None;
        let mut seen_ids = std::collections::HashSet::new();
        let mut global_idx: i64 = 0;

        for page_idx in 0..60 {
            if cancel.load(Ordering::SeqCst) {
                cancelled = true;
                break;
            }
            if progress.history_imported >= history_limit {
                break;
            }
            let page_res = with_rate_limit_retry(&cancel, || {
                innertube.fetch_history(&session, cont.as_deref())
            })
            .await;

            match page_res {
                Ok(page) => {
                    let mut added_page = 0usize;
                    for (g_idx, group) in page.groups.into_iter().enumerate() {
                        let base_ts = history_group_anchor(&group.label, page_idx * 4 + g_idx, now_ts);
                        for mut v in group.videos {
                            if progress.history_imported >= history_limit {
                                break;
                            }
                            if v.id.is_empty() || !seen_ids.insert(v.id.clone()) {
                                continue;
                            }
                            let ts = base_ts - global_idx;
                            global_idx += 1;
                            let pct = if v.percent_watched > 0 {
                                v.percent_watched
                            } else {
                                90
                            };
                            v.percent_watched = pct;
                            v.updated_at = ts;
                            let dur = v.duration_seconds.unwrap_or(0);
                            let watched_secs = if dur > 0 {
                                (dur as f64 * (pct as f64 / 100.0)).round() as u64
                            } else {
                                0
                            };
                            let _ = db.upsert_video_metadata(&v);
                            let _ = db.upsert_watch_progress(&WatchProgress {
                                video_id: v.id,
                                channel_id: v.channel_id,
                                watched_seconds: watched_secs,
                                duration_seconds: dur,
                                percent: pct,
                                is_watched: pct >= 85,
                                last_watched_at: ts,
                                synced_to_google: false,
                            });
                            progress.history_imported += 1;
                            added_page += 1;
                        }
                    }
                    let frac = (progress.history_imported as f64 / history_limit as f64).min(1.0);
                    progress.percent = (40.0 + frac * 22.0) as u8;
                    progress.message = format!(
                        "Imported {} watch history videos...",
                        progress.history_imported
                    );
                    emit(&progress, &mut on_progress);

                    if page.continuation.is_none() || (added_page == 0 && page_idx > 0) {
                        break;
                    }
                    cont = page.continuation;
                }
                Err(err) => {
                    if cancel.load(Ordering::SeqCst) {
                        cancelled = true;
                    } else {
                        warn!(error = %err, "Watch history pagination stopped early");
                    }
                    break;
                }
            }
        }
    }

    // 4. Liked Videos (`VLLL`).
    if options.import_liked && !cancelled && !cancel.load(Ordering::SeqCst) {
        progress.stage = "liked".to_string();
        progress.message = "Importing Liked Videos...".to_string();
        progress.percent = 66;
        emit(&progress, &mut on_progress);

        let mut cont: Option<String> = None;
        let mut seen = std::collections::HashSet::new();
        for _ in 0..20 {
            if cancel.load(Ordering::SeqCst) {
                cancelled = true;
                break;
            }
            match with_rate_limit_retry(&cancel, || {
                innertube.fetch_playlist_page(Some(&session), "VLLL", cont.as_deref())
            })
            .await
            {
                Ok(page) => {
                    let mut added = 0usize;
                    for v in page.videos {
                        if v.id.is_empty() || !seen.insert(v.id.clone()) {
                            continue;
                        }
                        let _ = db.upsert_video_metadata(&v);
                        if db.set_local_rating(&account_id, &v.id, "LIKE").is_ok() {
                            progress.liked_imported += 1;
                            added += 1;
                        }
                    }
                    progress.message = format!("Imported {} Liked Videos...", progress.liked_imported);
                    emit(&progress, &mut on_progress);
                    if page.continuation.is_none() || added == 0 {
                        break;
                    }
                    cont = page.continuation;
                }
                Err(err) => {
                    warn!(error = %err, "Liked Videos import stopped early");
                    break;
                }
            }
        }
    }

    // 5. Watch Later (`VLWL` -> local system playlist `"WL"`).
    if options.import_watch_later && !cancelled && !cancel.load(Ordering::SeqCst) {
        progress.stage = "watch_later".to_string();
        progress.message = "Importing Watch Later playlist...".to_string();
        progress.percent = 76;
        emit(&progress, &mut on_progress);

        let _ = db.ensure_system_playlist(&account_id, "WL", "Watch Later");
        if mode == "replace" {
            let _ = db.clear_local_playlist_items(&account_id, "WL");
        }

        let mut cont: Option<String> = None;
        let mut seen = std::collections::HashSet::new();
        for _ in 0..20 {
            if cancel.load(Ordering::SeqCst) {
                cancelled = true;
                break;
            }
            match with_rate_limit_retry(&cancel, || {
                innertube.fetch_playlist_page(Some(&session), "VLWL", cont.as_deref())
            })
            .await
            {
                Ok(page) => {
                    let mut added = 0usize;
                    for v in page.videos {
                        if v.id.is_empty() || !seen.insert(v.id.clone()) {
                            continue;
                        }
                        if db.add_video_to_local_playlist(&account_id, "WL", &v).is_ok() {
                            progress.watch_later_imported += 1;
                            added += 1;
                        }
                    }
                    progress.message = format!(
                        "Imported {} Watch Later videos...",
                        progress.watch_later_imported
                    );
                    emit(&progress, &mut on_progress);
                    if page.continuation.is_none() || added == 0 {
                        break;
                    }
                    cont = page.continuation;
                }
                Err(err) => {
                    warn!(error = %err, "Watch Later import stopped early");
                    break;
                }
            }
        }
    }

    // 6. User & Saved Playlists (`FEplaylist_aggregation`).
    if options.import_playlists && !cancelled && !cancel.load(Ordering::SeqCst) {
        progress.stage = "playlists".to_string();
        progress.message = "Importing saved playlists...".to_string();
        progress.percent = 85;
        emit(&progress, &mut on_progress);

        match with_rate_limit_retry(&cancel, || innertube.fetch_user_playlists(&session)).await {
            Ok(playlists) => {
                for pl in playlists.into_iter().take(30) {
                    if cancel.load(Ordering::SeqCst) {
                        cancelled = true;
                        break;
                    }
                    if pl.id.is_empty() || pl.id == "WL" || pl.id == "LL" || pl.id == "VLWL" || pl.id == "VLLL" {
                        continue;
                    }
                    let clean_id = pl.id.strip_prefix("VL").unwrap_or(&pl.id).to_string();
                    let _ = db.upsert_local_playlist(
                        &account_id,
                        &clean_id,
                        &pl.title,
                        pl.channel_title.as_deref(),
                        pl.thumbnail_url.as_deref(),
                        false,
                    );
                    if mode == "replace" {
                        let _ = db.clear_local_playlist_items(&account_id, &clean_id);
                    }
                    progress.playlists_imported += 1;

                    let mut cont: Option<String> = None;
                    let mut count = 0usize;
                    for _ in 0..4 {
                        if cancel.load(Ordering::SeqCst) || count >= 200 {
                            break;
                        }
                        if let Ok(page) = innertube
                            .fetch_playlist_page(Some(&session), &clean_id, cont.as_deref())
                            .await
                        {
                            let mut added = 0usize;
                            for v in page.videos {
                                if count >= 200 {
                                    break;
                                }
                                if db.add_video_to_local_playlist(&account_id, &clean_id, &v).is_ok() {
                                    progress.playlist_items_imported += 1;
                                    count += 1;
                                    added += 1;
                                }
                            }
                            if page.continuation.is_none() || added == 0 {
                                break;
                            }
                            cont = page.continuation;
                        } else {
                            break;
                        }
                    }
                    progress.message = format!(
                        "Imported {} playlists ({} videos)...",
                        progress.playlists_imported, progress.playlist_items_imported
                    );
                    emit(&progress, &mut on_progress);
                }
            }
            Err(err) => {
                warn!(error = %err, "Playlists import skipped");
            }
        }
    }

    // Explicitly wipe the ephemeral Google session BEFORE rebuilding local feeds!
    session.wipe();
    drop(session);

    // 7. Rebuild local interest clusters & clear Home feed cache.
    progress.stage = "rebuilding_feed".to_string();
    progress.message = "Google session wiped from memory. Rebuilding your local For You engine...".to_string();
    progress.percent = 95;
    emit(&progress, &mut on_progress);

    if let Ok(signals) = db.build_local_feed_signals(&account_id) {
        let _ = db.save_interest_clusters(&account_id, &signals.interest_clusters);
    }
    let _ = db.clear_active_feed_cache();
    cache.clear();

    let message = if cancelled {
        format!(
            "Import cancelled (session wiped): {} subs, {} history, {} liked, {} Watch Later, {} playlists saved.",
            progress.subscriptions_imported,
            progress.history_imported,
            progress.liked_imported,
            progress.watch_later_imported,
            progress.playlists_imported,
        )
    } else {
        format!(
            "Import complete (Google session wiped): {} subs, {} history, {} liked, {} Watch Later, {} playlists ({} videos).",
            progress.subscriptions_imported,
            progress.history_imported,
            progress.liked_imported,
            progress.watch_later_imported,
            progress.playlists_imported,
            progress.playlist_items_imported,
        )
    };

    let summary = GoogleImportSummary {
        account_id: account_id.clone(),
        imported_at: Utc::now().to_rfc3339(),
        mode,
        profile_updated,
        subscriptions_imported: progress.subscriptions_imported,
        history_imported: progress.history_imported,
        liked_imported: progress.liked_imported,
        watch_later_imported: progress.watch_later_imported,
        playlists_imported: progress.playlists_imported,
        playlist_items_imported: progress.playlist_items_imported,
        cancelled,
        message: message.clone(),
    };

    if let Ok(raw) = serde_json::to_string(&summary) {
        let _ = db.set_meta(&format!("last_google_import:{account_id}"), &raw);
    }

    progress.stage = if cancelled {
        "cancelled".to_string()
    } else if fatal_error.is_some()
        && progress.subscriptions_imported == 0
        && progress.history_imported == 0
        && progress.liked_imported == 0
    {
        "error".to_string()
    } else {
        "done".to_string()
    };
    progress.percent = 100;
    progress.running = false;
    progress.message = message;
    progress.summary = Some(summary.clone());
    progress.error = fatal_error;
    emit(&progress, &mut on_progress);

    info!(
        account_id = %summary.account_id,
        subs = summary.subscriptions_imported,
        history = summary.history_imported,
        liked = summary.liked_imported,
        watch_later = summary.watch_later_imported,
        playlists = summary.playlists_imported,
        cancelled = summary.cancelled,
        "Finished ephemeral Google-to-Local import"
    );

    summary
}
