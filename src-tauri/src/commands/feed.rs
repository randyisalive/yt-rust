use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tracing::{debug, warn};
use yt_core::{BlockedChannel, FeedKind, FeedPage, TopicChip, VideoSummary};

use crate::AppState;

const HOME_STALE_AFTER_SECS: i64 = 180;
const HOME_PAGE_SIZE: usize = 30;
const HOME_UPDATED_EVENT: &str = "feed:home-updated";

static FYP_REFRESH_NONCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedResponse {
    pub videos: Vec<VideoSummary>,
    pub continuation: Option<String>,
    #[serde(default)]
    pub topic_chips: Vec<TopicChip>,
    pub source: String, // "memory" | "sqlite" | "network" | "empty"
    pub is_stale: bool,
    pub fetched_at: Option<i64>,
    pub latency_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct FypPoolCache {
    pool_id: String,
    videos: Vec<VideoSummary>,
    topic_chips: Vec<TopicChip>,
    round: u64,
    fetched_at: i64,
}

fn home_cache_key(account_id: &str) -> String {
    format!("home:{account_id}")
}

fn fyp_pool_key(account_id: &str, pool_id: &str) -> String {
    format!("fyp:{account_id}:{pool_id}")
}

fn parse_fyp_cursor(token: &str) -> Option<(&str, usize)> {
    let rest = token.strip_prefix("local:fyp:")?;
    let (pool_id, off_str) = rest.rsplit_once(':')?;
    let offset = off_str.parse::<usize>().ok()?;
    Some((pool_id, offset))
}

#[tauri::command]
pub async fn get_home_feed(
    app: AppHandle,
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<FeedResponse, String> {
    let start = Instant::now();
    let active_id = state.db.active_account_scope();
    if active_id.is_empty() {
        return Ok(FeedResponse {
            videos: Vec::new(),
            continuation: None,
            topic_chips: Vec::new(),
            source: "empty".to_string(),
            is_stale: false,
            fetched_at: None,
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        });
    }

    let cache_key = home_cache_key(&active_id);

    if !force_refresh {
        // L1: moka in-memory cache.
        if let Some(raw) = state.cache.get_feed_json(&cache_key).await {
            if let Ok(page) = serde_json::from_str::<FeedPage>(&raw) {
                let is_stale = (Utc::now().timestamp() - page.fetched_at) > HOME_STALE_AFTER_SECS;
                if is_stale {
                    spawn_home_refresh(app.clone(), active_id.clone());
                }
                return Ok(FeedResponse {
                    videos: page.videos,
                    continuation: page.continuation,
                    topic_chips: page.topic_chips,
                    source: "memory".to_string(),
                    is_stale,
                    fetched_at: Some(page.fetched_at),
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
        }

        // L2: SQLite WAL persistent cache.
        if let Ok((videos, continuation, fetched_at)) =
            state.db.load_feed_page(FeedKind::Home, "", HOME_PAGE_SIZE)
        {
            if !videos.is_empty() {
                let fetched_ts = fetched_at.unwrap_or(0);
                let is_stale = (Utc::now().timestamp() - fetched_ts) > HOME_STALE_AFTER_SECS;
                let signals = state.db.build_local_feed_signals(&active_id).unwrap_or_default();
                let topic_chips = yt_core::innertube::compute_topic_chips(
                    &videos,
                    &signals.subscribed_channel_ids,
                );
                let page = FeedPage {
                    videos: videos.clone(),
                    continuation: continuation.clone(),
                    topic_chips: topic_chips.clone(),
                    fetched_at: fetched_ts,
                };
                if let Ok(json) = serde_json::to_string(&page) {
                    state.cache.insert_feed_json(cache_key, json).await;
                }
                if is_stale {
                    spawn_home_refresh(app.clone(), active_id.clone());
                }
                return Ok(FeedResponse {
                    videos,
                    continuation,
                    topic_chips,
                    source: "sqlite".to_string(),
                    is_stale,
                    fetched_at,
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
        }
    }

    let nonce = FYP_REFRESH_NONCE.fetch_add(1, Ordering::Relaxed);
    let page = build_and_persist_fyp_first_page(&state, &active_id, nonce).await?;

    Ok(FeedResponse {
        videos: page.videos,
        continuation: page.continuation,
        topic_chips: page.topic_chips,
        source: "network".to_string(),
        is_stale: false,
        fetched_at: Some(page.fetched_at),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

async fn build_and_persist_fyp_first_page(
    state: &AppState,
    active_id: &str,
    nonce: u64,
) -> Result<FeedPage, String> {
    let subs = state
        .db
        .load_local_subscriptions(active_id)
        .unwrap_or_default();
    let cached_uploads = state
        .db
        .list_cached_channel_uploads_for_subs(active_id, 60)
        .unwrap_or_default();
    let signals = state
        .db
        .build_local_feed_signals(active_id)
        .unwrap_or_default();
    let _ = state
        .db
        .save_interest_clusters(active_id, &signals.interest_clusters);

    let pool = state
        .innertube
        .fetch_local_home_pool(&subs, &cached_uploads, &signals, nonce)
        .await
        .map_err(|e| e.to_string())?;

    let fetched_at = Utc::now().timestamp();
    let pool_id = format!("{fetched_at}-{nonce}");
    let pool_cache = FypPoolCache {
        pool_id: pool_id.clone(),
        videos: pool.videos.clone(),
        topic_chips: pool.topic_chips.clone(),
        round: 0,
        fetched_at,
    };
    if let Ok(json) = serde_json::to_string(&pool_cache) {
        state
            .cache
            .insert_feed_json(fyp_pool_key(active_id, &pool_id), json)
            .await;
    }

    let first_slice: Vec<VideoSummary> = pool.videos.iter().take(HOME_PAGE_SIZE).cloned().collect();
    let served_ids: Vec<String> = first_slice.iter().map(|v| v.id.clone()).collect();
    let _ = state.db.record_feed_impressions(active_id, &served_ids);

    let next_cursor = Some(format!("local:fyp:{pool_id}:{}", first_slice.len()));
    let page = FeedPage {
        videos: first_slice,
        continuation: next_cursor,
        topic_chips: pool.topic_chips,
        fetched_at,
    };

    persist_home_page(state, active_id, &page, false).await;
    Ok(page)
}

#[tauri::command]
pub async fn load_more_home_feed(
    state: State<'_, AppState>,
    continuation: String,
) -> Result<FeedResponse, String> {
    let start = Instant::now();
    let active_id = state.db.active_account_scope();
    if active_id.is_empty() {
        return Err("Create a local account to load more videos".to_string());
    }

    if let Some((pool_id, offset)) = parse_fyp_cursor(&continuation) {
        let pkey = fyp_pool_key(&active_id, pool_id);
        let mut pool_cache = state
            .cache
            .get_feed_json(&pkey)
            .await
            .and_then(|raw| serde_json::from_str::<FypPoolCache>(&raw).ok())
            .unwrap_or_else(|| FypPoolCache {
                pool_id: pool_id.to_string(),
                videos: Vec::new(),
                topic_chips: Vec::new(),
                round: 0,
                fetched_at: Utc::now().timestamp(),
            });

        // Expand pool on demand when remaining unseen items drop below a page.
        if pool_cache.videos.len().saturating_sub(offset) < HOME_PAGE_SIZE {
            let signals = state
                .db
                .build_local_feed_signals(&active_id)
                .unwrap_or_default();
            let exclude: HashSet<String> = pool_cache.videos.iter().map(|v| v.id.clone()).collect();
            pool_cache.round += 1;
            if let Ok(extra) = state
                .innertube
                .fetch_local_home_expansion(&signals, &exclude, pool_cache.round)
                .await
            {
                pool_cache.videos.extend(extra);
                pool_cache.topic_chips = yt_core::innertube::compute_topic_chips(
                    &pool_cache.videos,
                    &signals.subscribed_channel_ids,
                );
                if let Ok(json) = serde_json::to_string(&pool_cache) {
                    state.cache.insert_feed_json(pkey, json).await;
                }
            }
        }

        let mut slice: Vec<VideoSummary> = pool_cache
            .videos
            .iter()
            .skip(offset)
            .take(HOME_PAGE_SIZE)
            .cloned()
            .collect();

        for v in &mut slice {
            if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
                v.percent_watched = wp.percent.max(v.percent_watched);
            }
        }

        let served_ids: Vec<String> = slice.iter().map(|v| v.id.clone()).collect();
        let _ = state.db.record_feed_impressions(&active_id, &served_ids);

        let next_offset = offset + slice.len();
        let next_cursor = if slice.is_empty() {
            None
        } else {
            Some(format!("local:fyp:{pool_id}:{next_offset}"))
        };

        let page = FeedPage {
            videos: slice,
            continuation: next_cursor,
            topic_chips: pool_cache.topic_chips,
            fetched_at: pool_cache.fetched_at,
        };
        persist_home_page(&state, &active_id, &page, true).await;

        return Ok(FeedResponse {
            videos: page.videos,
            continuation: page.continuation,
            topic_chips: page.topic_chips,
            source: "network".to_string(),
            is_stale: false,
            fetched_at: Some(page.fetched_at),
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        });
    }

    // Legacy continuation token fallback.
    let subs = state
        .db
        .load_local_subscriptions(&active_id)
        .unwrap_or_default();
    let signals = state
        .db
        .build_local_feed_signals(&active_id)
        .unwrap_or_default();
    let page = state
        .innertube
        .fetch_local_home_feed_ranked(&subs, &signals, Some(&continuation))
        .await
        .map_err(|e| e.to_string())?;
    persist_home_page(&state, &active_id, &page, true).await;

    Ok(FeedResponse {
        videos: page.videos,
        continuation: page.continuation,
        topic_chips: page.topic_chips,
        source: "network".to_string(),
        is_stale: false,
        fetched_at: Some(page.fetched_at),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

async fn persist_home_page(state: &AppState, active_id: &str, page: &FeedPage, append: bool) {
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

    let key = home_cache_key(active_id);
    if append {
        if let Ok((videos, cont, fetched_at)) = state.db.load_feed_page(FeedKind::Home, "", 200) {
            let merged = FeedPage {
                videos,
                continuation: cont,
                topic_chips: page.topic_chips.clone(),
                fetched_at: fetched_at.unwrap_or(page.fetched_at),
            };
            if let Ok(json) = serde_json::to_string(&merged) {
                state.cache.insert_feed_json(key, json).await;
            }
        }
    } else if let Ok(json) = serde_json::to_string(page) {
        state.cache.insert_feed_json(key, json).await;
    }
}

fn spawn_home_refresh(app: AppHandle, active_id: String) {
    tauri::async_runtime::spawn(async move {
        let start = Instant::now();
        let state = app.state::<AppState>();
        let nonce = FYP_REFRESH_NONCE.fetch_add(1, Ordering::Relaxed);
        match build_and_persist_fyp_first_page(&state, &active_id, nonce).await {
            Ok(page) => {
                let payload = FeedResponse {
                    videos: page.videos,
                    continuation: page.continuation,
                    topic_chips: page.topic_chips,
                    source: "network".to_string(),
                    is_stale: false,
                    fetched_at: Some(page.fetched_at),
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                };
                let _ = app.emit(HOME_UPDATED_EVENT, payload);
                debug!("Background SWR Local Home FYP refresh emitted");
            }
            Err(err) => {
                warn!(error = %err, "Background SWR Local Home FYP refresh failed");
            }
        }
    });
}

// ---- Recommendation Negative Feedback & Click Telemetry (100% Local) ----

#[tauri::command]
pub fn mark_not_interested(
    state: State<'_, AppState>,
    video_id: String,
    channel_id: Option<String>,
    reason: Option<String>,
) -> Result<(), String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .mark_not_interested(&active_id, &video_id, channel_id.as_deref(), reason.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_blocked_channel(
    state: State<'_, AppState>,
    channel_id: String,
    title: String,
    blocked: bool,
) -> Result<Vec<BlockedChannel>, String> {
    let active_id = state.db.active_account_scope();
    let list = state
        .db
        .set_blocked_channel(&active_id, &channel_id, &title, blocked)
        .map_err(|e| e.to_string())?;
    if blocked {
        let _ = state.db.clear_active_feed_cache();
        state.cache.clear();
    }
    Ok(list)
}

#[tauri::command]
pub fn list_blocked_channels(state: State<'_, AppState>) -> Result<Vec<BlockedChannel>, String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .list_blocked_channels(&active_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn record_feed_click(state: State<'_, AppState>, video_id: String) -> Result<(), String> {
    let active_id = state.db.active_account_scope();
    state
        .db
        .record_impression_click(&active_id, &video_id)
        .map_err(|e| e.to_string())
}
