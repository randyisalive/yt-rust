use tauri::State;
use yt_core::{PlaybackStreamSet, ProxyStats, StreamFormat};

use crate::AppState;

fn cache_key(video_id: &str) -> String {
    format!("v2:{video_id}")
}

#[tauri::command]
pub async fn resolve_video_player(
    state: State<'_, AppState>,
    video_id: String,
    force_refresh: bool,
) -> Result<PlaybackStreamSet, String> {
    let key = cache_key(&video_id);
    let mut stream_set = if !force_refresh {
        if let Some(raw) = state.cache.get_player_json(&key).await {
            if let Ok(cached) = serde_json::from_str::<PlaybackStreamSet>(&raw) {
                cached
            } else {
                resolve_and_cache(&state, &video_id).await?
            }
        } else {
            resolve_and_cache(&state, &video_id).await?
        }
    } else {
        resolve_and_cache(&state, &video_id).await?
    };

    // Rewrite googlevideo URLs to local Rust proxy URLs with matching client User-Agent.
    rewrite_formats_through_proxy(&state, &video_id, &mut stream_set.progressive_formats);
    rewrite_formats_through_proxy(&state, &video_id, &mut stream_set.video_formats);
    rewrite_formats_through_proxy(&state, &video_id, &mut stream_set.audio_formats);

    Ok(stream_set)
}

#[tauri::command]
pub async fn prefetch_video(state: State<'_, AppState>, video_id: String) -> Result<bool, String> {
    let key = cache_key(&video_id);
    if state.cache.get_player_json(&key).await.is_some() {
        return Ok(false);
    }
    let _ = resolve_and_cache(&state, &video_id).await?;
    Ok(true)
}

#[tauri::command]
pub fn get_proxy_base_url(state: State<'_, AppState>) -> String {
    state.stream_proxy.base_url().to_string()
}

#[tauri::command]
pub fn get_proxy_stats(state: State<'_, AppState>) -> ProxyStats {
    state.stream_proxy.stats()
}

/// Returns a single lightweight H.264/MP4 stream URL routed through the local Rust proxy
/// for spotless, control-free muted `<video>` hover previews on feed cards.
#[tauri::command]
pub async fn get_preview_stream_url(
    state: State<'_, AppState>,
    video_id: String,
) -> Result<Option<String>, String> {
    let key = cache_key(&video_id);
    let stream_set = if let Some(raw) = state.cache.get_player_json(&key).await {
        if let Ok(cached) = serde_json::from_str::<PlaybackStreamSet>(&raw) {
            cached
        } else {
            resolve_and_cache(&state, &video_id).await?
        }
    } else {
        resolve_and_cache(&state, &video_id).await?
    };

    // YouTube PO-Token blocks itag 160 (144p) & often 134 (360p) on unauthenticated ANDROID/IOS.
    // Prefer progressive MP4 -> 480p H.264 (itag 135) -> 720p H.264 (itag 136) -> >=480p H.264.
    let pick = stream_set
        .progressive_formats
        .iter()
        .filter(|f| f.mime_type.starts_with("video/mp4") && (f.height.unwrap_or(0) <= 720))
        .min_by_key(|f| f.height.unwrap_or(9999))
        .or_else(|| stream_set.video_formats.iter().find(|f| f.itag == 135))
        .or_else(|| stream_set.video_formats.iter().find(|f| f.itag == 136))
        .or_else(|| {
            stream_set
                .video_formats
                .iter()
                .filter(|f| {
                    f.mime_type.starts_with("video/mp4")
                        && f.codec.starts_with("avc1")
                        && f.height.unwrap_or(0) >= 480
                })
                .min_by_key(|f| f.height.unwrap_or(9999))
        })
        .or_else(|| {
            stream_set
                .video_formats
                .iter()
                .find(|f| f.mime_type.starts_with("video/mp4"))
        });

    let Some(fmt) = pick else {
        return Ok(None);
    };

    let url = state.stream_proxy.register_stream(
        &video_id,
        fmt.itag,
        fmt.url.clone(),
        fmt.user_agent.clone(),
        fmt.content_length,
    );
    Ok(Some(url))
}

async fn resolve_and_cache(state: &AppState, video_id: &str) -> Result<PlaybackStreamSet, String> {
    let session = state.session_store.load().ok().flatten();
    let stream_set = state
        .player_resolver
        .resolve(session.as_ref(), video_id)
        .await
        .map_err(|e| e.to_string())?;

    if let Ok(json) = serde_json::to_string(&stream_set) {
        state
            .cache
            .insert_player_json(cache_key(video_id), json)
            .await;
    }

    Ok(stream_set)
}

fn rewrite_formats_through_proxy(
    state: &AppState,
    video_id: &str,
    formats: &mut [StreamFormat],
) {
    for fmt in formats.iter_mut() {
        if fmt.url.starts_with("https://") {
            fmt.url = state.stream_proxy.register_stream(
                video_id,
                fmt.itag,
                fmt.url.clone(),
                fmt.user_agent.clone(),
                fmt.content_length,
            );
        }
    }
}
