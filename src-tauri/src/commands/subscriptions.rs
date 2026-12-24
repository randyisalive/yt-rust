use std::time::Instant;

use serde::{Deserialize, Serialize};
use tauri::State;
use yt_core::{Channel, FeedKind, VideoSummary};

use crate::commands::feed::FeedResponse;
use crate::AppState;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPageResponse {
    pub channel: Channel,
    pub videos: Vec<VideoSummary>,
    pub continuation: Option<String>,
    pub tab: String,
    pub watched_count: usize,
    pub total_count: usize,
}

#[tauri::command]
pub async fn get_subscriptions_feed(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<FeedResponse, String> {
    let start = Instant::now();

    if !force_refresh {
        if let Ok((videos, continuation, fetched_at)) =
            state.db.load_feed_page(FeedKind::Subscriptions, "", 150)
        {
            if !videos.is_empty() {
                return Ok(FeedResponse {
                    videos,
                    continuation,
                    source: "sqlite".to_string(),
                    is_stale: false,
                    fetched_at,
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                });
            }
        }
    }

    let Some(session) = state.session_store.load().map_err(|e| e.to_string())? else {
        return Ok(FeedResponse {
            videos: Vec::new(),
            continuation: None,
            source: "empty".to_string(),
            is_stale: false,
            fetched_at: None,
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        });
    };

    let mut page = state
        .innertube
        .fetch_subscriptions(&session, None)
        .await
        .map_err(|e| e.to_string())?;

    for v in &mut page.videos {
        if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
            v.percent_watched = wp.percent.max(v.percent_watched);
        }
    }

    let _ = state.db.save_feed_page(
        FeedKind::Subscriptions,
        "",
        &page.videos,
        page.continuation.as_deref(),
        page.fetched_at,
        false,
    );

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
pub async fn load_more_subscriptions_feed(
    state: State<'_, AppState>,
    continuation: String,
) -> Result<FeedResponse, String> {
    let start = Instant::now();
    let session = state
        .session_store
        .load()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Sign in with Google to load more subscription videos".to_string())?;

    let mut page = state
        .innertube
        .fetch_subscriptions(&session, Some(&continuation))
        .await
        .map_err(|e| e.to_string())?;

    for v in &mut page.videos {
        if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
            v.percent_watched = wp.percent.max(v.percent_watched);
        }
    }

    let _ = state.db.save_feed_page(
        FeedKind::Subscriptions,
        "",
        &page.videos,
        page.continuation.as_deref(),
        page.fetched_at,
        true,
    );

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
pub async fn get_guide_channels(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<Vec<Channel>, String> {
    if !force_refresh {
        if let Ok(cached) = state.db.load_subscribed_channels() {
            if !cached.is_empty() {
                return Ok(cached);
            }
        }
    }

    let Some(session) = state.session_store.load().map_err(|e| e.to_string())? else {
        return Ok(Vec::new());
    };

    let channels = state
        .innertube
        .fetch_guide_channels(&session)
        .await
        .map_err(|e| e.to_string())?;
    let _ = state.db.save_subscribed_channels(&channels);
    Ok(channels)
}

#[tauri::command]
pub async fn get_channel_page(
    state: State<'_, AppState>,
    channel_id: String,
    tab: String,
    continuation: Option<String>,
) -> Result<ChannelPageResponse, String> {
    let session = state
        .session_store
        .load()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Sign in with Google to view channel videos".to_string())?;

    let page = state
        .innertube
        .fetch_channel(&session, &channel_id, &tab, continuation.as_deref())
        .await
        .map_err(|e| e.to_string())?;

    let mut videos = page.videos;
    // Merge instant local watch_progress ledger so watched badges update immediately.
    for v in &mut videos {
        if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
            v.percent_watched = wp.percent.max(v.percent_watched);
        }
    }

    let scope = format!("{channel_id}:{tab}");
    let _ = state.db.save_feed_page(
        FeedKind::ChannelVideos,
        &scope,
        &videos,
        page.continuation.as_deref(),
        page.fetched_at,
        continuation.is_some(),
    );

    let watched_count = videos.iter().filter(|v| v.percent_watched >= 85).count();
    let total_count = videos.len();

    Ok(ChannelPageResponse {
        channel: page.channel,
        videos,
        continuation: page.continuation,
        tab: page.tab,
        watched_count,
        total_count,
    })
}

#[tauri::command]
pub async fn set_channel_subscription(
    state: State<'_, AppState>,
    channel_id: String,
    subscribe: bool,
) -> Result<bool, String> {
    let session = state
        .session_store
        .load()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Sign in with Google to manage subscriptions".to_string())?;

    state
        .innertube
        .set_channel_subscription(&session, &channel_id, subscribe)
        .await
        .map_err(|e| e.to_string())?;
    Ok(subscribe)
}
