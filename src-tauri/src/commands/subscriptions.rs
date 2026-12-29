use std::time::Instant;

use serde::{Deserialize, Serialize};
use tauri::State;
use yt_core::{
    is_placeholder_channel_title, AiChannelPlaylist, Channel, FeedKind, PlaylistSummary,
    VideoSummary,
};

use crate::commands::feed::FeedResponse;
use crate::AppState;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPageResponse {
    pub channel: Channel,
    pub videos: Vec<VideoSummary>,
    pub playlists: Vec<PlaylistSummary>,
    pub ai_playlists: Vec<AiChannelPlaylist>,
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

    let session = state.session_store.load().map_err(|e| e.to_string())?;
    let mut page = if let Some(sess) = session {
        state
            .innertube
            .fetch_subscriptions(&sess, None)
            .await
            .map_err(|e| e.to_string())?
    } else if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let subs = state.db.load_local_subscriptions(&active_id).unwrap_or_default();
        state
            .innertube
            .fetch_local_subscriptions_feed(&subs)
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
    if state.db.is_active_account_local() {
        return Ok(FeedResponse {
            videos: Vec::new(),
            continuation: None,
            source: "empty".to_string(),
            is_stale: false,
            fetched_at: None,
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        });
    }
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
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let mut channels = state
            .db
            .load_local_subscriptions(&active_id)
            .map_err(|e| e.to_string())?;
        for ch in &mut channels {
            if is_placeholder_channel_title(&ch.title, &ch.id) {
                if let Ok(page) = state
                    .innertube
                    .fetch_channel(None, &ch.id, "videos", None)
                    .await
                {
                    if !is_placeholder_channel_title(&page.channel.title, &ch.id) {
                        ch.title = page.channel.title.clone();
                        ch.handle = page.channel.handle.clone().or(ch.handle.clone());
                        ch.avatar_url = page.channel.avatar_url.clone().or(ch.avatar_url.clone());
                        ch.banner_url = page.channel.banner_url.clone().or(ch.banner_url.clone());
                        ch.is_subscribed = true;
                        let _ = state.db.save_local_subscription(&active_id, ch);
                    }
                }
            }
        }
        return Ok(channels);
    }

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
    let session = state.session_store.load().ok().flatten();

    let mut page = state
        .innertube
        .fetch_channel(session.as_ref(), &channel_id, &tab, continuation.as_deref())
        .await
        .map_err(|e| e.to_string())?;

    if is_placeholder_channel_title(&page.channel.title, &channel_id) {
        if let Ok(Some(cached)) = state.db.get_cached_channel(&channel_id) {
            if !is_placeholder_channel_title(&cached.title, &channel_id) {
                page.channel.title = cached.title;
            }
            if page.channel.avatar_url.is_none() {
                page.channel.avatar_url = cached.avatar_url;
            }
            if page.channel.handle.is_none() {
                page.channel.handle = cached.handle;
            }
            if page.channel.banner_url.is_none() {
                page.channel.banner_url = cached.banner_url;
            }
        }
    }

    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let is_sub = state
            .db
            .is_local_subscribed(&active_id, &channel_id)
            .unwrap_or(false);
        page.channel.is_subscribed = is_sub;
        if is_sub {
            let _ = state.db.save_local_subscription(&active_id, &page.channel);
        }
    }
    let _ = state.db.save_subscribed_channels(&[page.channel.clone()]);

    let mut videos = page.videos;
    let playlists = page.playlists;
    if tab != "playlists" {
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
    }

    let ai_playlists = state
        .db
        .list_ai_channel_playlists(&channel_id)
        .unwrap_or_default();
    let watched_count = videos.iter().filter(|v| v.percent_watched >= 85).count();
    let total_count = if tab == "playlists" {
        playlists.len()
    } else {
        videos.len()
    };

    Ok(ChannelPageResponse {
        channel: page.channel,
        videos,
        playlists,
        ai_playlists,
        continuation: page.continuation,
        tab: page.tab,
        watched_count,
        total_count,
    })
}

#[tauri::command]
pub async fn generate_ai_channel_playlist(
    state: State<'_, AppState>,
    channel_id: String,
    channel_title: String,
    prompt: Option<String>,
    language: Option<String>,
) -> Result<AiChannelPlaylist, String> {
    let session = state.session_store.load().ok().flatten();
    let mut candidates = state
        .db
        .list_channel_cached_videos(&channel_id, 50)
        .unwrap_or_default();

    if candidates.len() < 5 {
        if let Ok(vid_page) = state
            .innertube
            .fetch_channel(session.as_ref(), &channel_id, "videos", None)
            .await
        {
            let mut seen: std::collections::HashSet<String> =
                candidates.iter().map(|v| v.id.clone()).collect();
            for v in vid_page.videos {
                if !v.is_live && !v.is_short && seen.insert(v.id.clone()) {
                    let _ = state.db.upsert_video_metadata(&v);
                    candidates.push(v);
                }
            }
        }
    }

    state
        .smart_cache
        .generate_ai_channel_playlist(
            &channel_id,
            &channel_title,
            &candidates,
            prompt.as_deref(),
            language.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_ai_channel_playlist(
    state: State<'_, AppState>,
    channel_id: String,
    playlist_id: String,
) -> Result<Vec<AiChannelPlaylist>, String> {
    state
        .db
        .delete_ai_channel_playlist(&channel_id, &playlist_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_channel_subscription(
    state: State<'_, AppState>,
    channel_id: String,
    subscribe: bool,
) -> Result<bool, String> {
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        if subscribe {
            let channel = match state.db.get_cached_channel(&channel_id).ok().flatten() {
                Some(ch) => ch,
                None => state
                    .innertube
                    .fetch_channel(None, &channel_id, "videos", None)
                    .await
                    .map(|p| p.channel)
                    .unwrap_or_else(|_| Channel {
                        id: channel_id.clone(),
                        title: channel_id.clone(),
                        handle: None,
                        avatar_url: None,
                        banner_url: None,
                        subscriber_count_text: None,
                        is_subscribed: true,
                        has_new_content: false,
                        is_live: false,
                        updated_at: chrono::Utc::now().timestamp(),
                    }),
            };
            state
                .db
                .save_local_subscription(&active_id, &channel)
                .map_err(|e| e.to_string())?;
        } else {
            state
                .db
                .remove_local_subscription(&active_id, &channel_id)
                .map_err(|e| e.to_string())?;
        }
        let _ = state.db.clear_feed_cache();
        state.cache.clear();
        return Ok(subscribe);
    }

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
