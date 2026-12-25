use std::time::Instant;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tracing::{debug, warn};
use yt_core::{FeedKind, FeedPage, VideoSummary};

use crate::AppState;

const HOME_CACHE_KEY: &str = "home:default";
const HOME_STALE_AFTER_SECS: i64 = 120;
const HOME_UPDATED_EVENT: &str = "feed:home-updated";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedResponse {
    pub videos: Vec<VideoSummary>,
    pub continuation: Option<String>,
    pub source: String, // "memory" | "sqlite" | "network" | "empty"
    pub is_stale: bool,
    pub fetched_at: Option<i64>,
    pub latency_ms: f64,
}

#[tauri::command]
pub async fn get_home_feed(
    app: AppHandle,
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<FeedResponse, String> {
    let start = Instant::now();

    if !force_refresh {
        // L1: moka in-memory cache (nanoseconds / sub-ms IPC).
        if let Some(raw) = state.cache.get_feed_json(HOME_CACHE_KEY).await {
            if let Ok(page) = serde_json::from_str::<FeedPage>(&raw) {
                let is_stale = (Utc::now().timestamp() - page.fetched_at) > HOME_STALE_AFTER_SECS;
                if is_stale {
                    spawn_home_refresh(app.clone());
                }
                return Ok(FeedResponse {
                    videos: page.videos,
                    continuation: page.continuation,
                    source: "memory".to_string(),
                    is_stale,
                    fetched_at: Some(page.fetched_at),
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
        }

        // L2: SQLite WAL persistent cache (<10ms cold start).
        if let Ok((videos, continuation, fetched_at)) =
            state.db.load_feed_page(FeedKind::Home, "", 120)
        {
            if !videos.is_empty() {
                let fetched_ts = fetched_at.unwrap_or(0);
                let is_stale = (Utc::now().timestamp() - fetched_ts) > HOME_STALE_AFTER_SECS;

                let page = FeedPage {
                    videos: videos.clone(),
                    continuation: continuation.clone(),
                    fetched_at: fetched_ts,
                };
                if let Ok(json) = serde_json::to_string(&page) {
                    state
                        .cache
                        .insert_feed_json(HOME_CACHE_KEY.to_string(), json)
                        .await;
                }

                // Always revalidate in the background when returning disk cache so fresh videos stream in.
                if is_stale {
                    spawn_home_refresh(app.clone());
                }

                return Ok(FeedResponse {
                    videos,
                    continuation,
                    source: "sqlite".to_string(),
                    is_stale,
                    fetched_at,
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
        }
    }

    // Fallback / forced live network fetch from Google InnerTube or Local Account feed engine.
    let session = state.session_store.load().map_err(|e| e.to_string())?;
    let mut page = if let Some(sess) = session {
        state
            .innertube
            .fetch_home(Some(&sess), None)
            .await
            .map_err(|e| e.to_string())?
    } else if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let subs = state.db.load_local_subscriptions(&active_id).unwrap_or_default();
        let seeds = collect_local_seed_video_ids(&state, &active_id);
        state
            .innertube
            .fetch_local_home_feed(&subs, &seeds, None)
            .await
            .map_err(|e| e.to_string())?
    } else {
        return Ok(FeedResponse {
            videos: Vec::new(),
            continuation: None,
            source: "empty".to_string(),
            is_stale: false,
            fetched_at: None,
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        });
    };

    for v in &mut page.videos {
        if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
            v.percent_watched = wp.percent.max(v.percent_watched);
        }
    }

    persist_home_page(&state, &page, false).await;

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
pub async fn load_more_home_feed(
    state: State<'_, AppState>,
    continuation: String,
) -> Result<FeedResponse, String> {
    let start = Instant::now();
    let session = state.session_store.load().map_err(|e| e.to_string())?;
    let mut page = if let Some(sess) = session {
        state
            .innertube
            .fetch_home(Some(&sess), Some(&continuation))
            .await
            .map_err(|e| e.to_string())?
    } else if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let subs = state.db.load_local_subscriptions(&active_id).unwrap_or_default();
        let seeds = collect_local_seed_video_ids(&state, &active_id);
        state
            .innertube
            .fetch_local_home_feed(&subs, &seeds, Some(&continuation))
            .await
            .map_err(|e| e.to_string())?
    } else {
        return Err("Sign in or create a local account to load more videos".to_string());
    };

    for v in &mut page.videos {
        if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
            v.percent_watched = wp.percent.max(v.percent_watched);
        }
    }

    persist_home_page(&state, &page, true).await;

    Ok(FeedResponse {
        videos: page.videos,
        continuation: page.continuation,
        source: "network".to_string(),
        is_stale: false,
        fetched_at: Some(page.fetched_at),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

async fn persist_home_page(state: &AppState, page: &FeedPage, append: bool) {
    if let Err(err) = state.db.save_feed_page(
        FeedKind::Home,
        "",
        &page.videos,
        page.continuation.as_deref(),
        page.fetched_at,
        append,
    ) {
        warn!(error = %err, "Failed saving Home feed page to SQLite");
    }

    // Store combined first page (or full loaded slice) into L1 moka cache.
    if append {
        if let Ok((videos, cont, fetched_at)) = state.db.load_feed_page(FeedKind::Home, "", 200) {
            let merged = FeedPage {
                videos,
                continuation: cont,
                fetched_at: fetched_at.unwrap_or(page.fetched_at),
            };
            if let Ok(json) = serde_json::to_string(&merged) {
                state
                    .cache
                    .insert_feed_json(HOME_CACHE_KEY.to_string(), json)
                    .await;
            }
        }
    } else if let Ok(json) = serde_json::to_string(page) {
        state
            .cache
            .insert_feed_json(HOME_CACHE_KEY.to_string(), json)
            .await;
    }
}

fn collect_local_seed_video_ids(state: &AppState, account_id: &str) -> Vec<String> {
    let mut seeds = Vec::new();
    let mut seen = std::collections::HashSet::new();
    if let Ok(recent) = state.db.list_recent_watch_history(4) {
        for v in recent {
            if seen.insert(v.id.clone()) {
                seeds.push(v.id);
            }
        }
    }
    if seeds.len() < 4 {
        if let Ok(liked) = state.db.list_local_liked_videos(account_id, 4) {
            for v in liked {
                if seen.insert(v.id.clone()) {
                    seeds.push(v.id);
                }
            }
        }
    }
    seeds.truncate(4);
    seeds
}

fn spawn_home_refresh(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let start = Instant::now();
        let state = app.state::<AppState>();

        let res = match state.session_store.load() {
            Ok(Some(s)) => state.innertube.fetch_home(Some(&s), None).await,
            _ if state.db.is_active_account_local() => {
                let active_id = state.db.active_account_scope();
                let subs = state.db.load_local_subscriptions(&active_id).unwrap_or_default();
                let seeds = collect_local_seed_video_ids(&state, &active_id);
                state
                    .innertube
                    .fetch_local_home_feed(&subs, &seeds, None)
                    .await
            }
            _ => return,
        };

        match res {
            Ok(mut page) => {
                for v in &mut page.videos {
                    if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
                        v.percent_watched = wp.percent.max(v.percent_watched);
                    }
                }
                persist_home_page(&state, &page, false).await;
                let payload = FeedResponse {
                    videos: page.videos,
                    continuation: page.continuation,
                    source: "network".to_string(),
                    is_stale: false,
                    fetched_at: Some(page.fetched_at),
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                };
                let _ = app.emit(HOME_UPDATED_EVENT, payload);
                debug!("Background SWR Home feed refresh emitted");
            }
            Err(err) => {
                warn!(error = %err, "Background SWR Home feed refresh failed");
            }
        }
    });
}
