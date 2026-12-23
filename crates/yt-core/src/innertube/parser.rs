use chrono::Utc;
use serde_json::Value;

use crate::models::VideoSummary;

/// Extracts a human-readable string from InnerTube's `simpleText` or `runs` text objects.
pub fn extract_text(val: Option<&Value>) -> Option<String> {
    let val = val?;
    if let Some(s) = val.get("simpleText").and_then(|v| v.as_str()) {
        return Some(s.to_string());
    }
    if let Some(runs) = val.get("runs").and_then(|v| v.as_array()) {
        let joined: String = runs
            .iter()
            .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
            .collect();
        if !joined.is_empty() {
            return Some(joined);
        }
    }
    None
}

/// Picks the best-fit thumbnail URL from an InnerTube `thumbnails` array.
/// Uses the largest thumbnail up to a reasonable display resolution.
pub fn pick_thumbnail(val: Option<&Value>) -> Option<String> {
    let arr = val?.get("thumbnails")?.as_array()?;
    let chosen = arr
        .iter()
        .filter_map(|item| {
            let url = item.get("url")?.as_str()?;
            let width = item.get("width").and_then(|w| w.as_u64()).unwrap_or(0);
            Some((width, url))
        })
        .min_by_key(|(width, _)| {
            // Prefer ~480–720px wide thumbnails to stay sharp while minimizing memory.
            if *width == 0 {
                5000
            } else if *width >= 480 {
                *width - 480
            } else {
                480 - *width + 1000
            }
        })
        .or_else(|| {
            arr.last()
                .and_then(|item| item.get("url").and_then(|u| u.as_str()).map(|u| (0, u)))
        })?;

    let url = chosen.1;
    if url.starts_with("//") {
        Some(format!("https:{url}"))
    } else {
        Some(url.to_string())
    }
}

/// Parses `"12:34"` or `"1:02:03"` into total seconds.
pub fn parse_duration_seconds(text: &str) -> Option<u64> {
    let mut total: u64 = 0;
    for part in text.trim().split(':') {
        let n: u64 = part.parse().ok()?;
        total = total.checked_mul(60)?.checked_add(n)?;
    }
    Some(total)
}

/// Extracts `thumbnailOverlayResumePlaybackRenderer.percentDurationWatched` (0..=100).
pub fn extract_percent_watched(renderer: &Value) -> u8 {
    let overlays = match renderer.get("thumbnailOverlays").and_then(|v| v.as_array()) {
        Some(arr) => arr,
        None => return 0,
    };

    for overlay in overlays {
        if let Some(pct) = overlay
            .pointer("/thumbnailOverlayResumePlaybackRenderer/percentDurationWatched")
            .and_then(|v| v.as_u64())
        {
            return pct.clamp(0, 100) as u8;
        }
    }
    0
}

fn is_live_video(renderer: &Value) -> bool {
    if let Some(badges) = renderer.get("badges").and_then(|v| v.as_array()) {
        for badge in badges {
            if let Some(style) = badge
                .pointer("/metadataBadgeRenderer/style")
                .and_then(|v| v.as_str())
            {
                if style.contains("LIVE") {
                    return true;
                }
            }
        }
    }
    if let Some(overlays) = renderer.get("thumbnailOverlays").and_then(|v| v.as_array()) {
        for overlay in overlays {
            if let Some(style) = overlay
                .pointer("/thumbnailOverlayTimeStatusRenderer/style")
                .and_then(|v| v.as_str())
            {
                if style == "LIVE" {
                    return true;
                }
            }
        }
    }
    false
}

/// Parses a `videoRenderer`, `gridVideoRenderer`, or `compactVideoRenderer` into `VideoSummary`.
pub fn parse_video_renderer(renderer: &Value) -> Option<VideoSummary> {
    let video_id = renderer.get("videoId")?.as_str()?.to_string();
    let title = extract_text(renderer.get("title"))?;

    let owner_run = renderer
        .pointer("/ownerText/runs/0")
        .or_else(|| renderer.pointer("/longBylineText/runs/0"))
        .or_else(|| renderer.pointer("/shortBylineText/runs/0"));

    let channel_title = owner_run
        .and_then(|r| r.get("text").and_then(|t| t.as_str()).map(|s| s.to_string()))
        .or_else(|| extract_text(renderer.get("ownerText")));

    let channel_id = owner_run
        .and_then(|r| {
            r.pointer("/navigationEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
        })
        .map(|s| s.to_string());

    let channel_avatar_url = pick_thumbnail(
        renderer
            .pointer("/channelThumbnailSupportedRenderers/channelThumbnailWithLinkRenderer/thumbnail")
            .or_else(|| renderer.get("channelThumbnail")),
    );

    let thumbnail_url = pick_thumbnail(renderer.get("thumbnail"))
        .or_else(|| Some(format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")));

    let duration_text = extract_text(renderer.get("lengthText"));
    let duration_seconds = duration_text.as_deref().and_then(parse_duration_seconds);

    let view_count_text = extract_text(renderer.get("shortViewCountText"))
        .or_else(|| extract_text(renderer.get("viewCountText")));
    let published_text = extract_text(renderer.get("publishedTimeText"));

    let is_live = is_live_video(renderer);
    let is_short = renderer
        .pointer("/navigationEndpoint/reelWatchEndpoint")
        .is_some();

    let percent_watched = extract_percent_watched(renderer);

    Some(VideoSummary {
        id: video_id,
        channel_id,
        channel_title,
        channel_avatar_url,
        title,
        thumbnail_url,
        duration_seconds,
        duration_text,
        view_count_text,
        published_text,
        is_live,
        is_short,
        percent_watched,
        updated_at: Utc::now().timestamp(),
    })
}

/// Recursively walks an InnerTube JSON payload to collect videos from `richGridRenderer`,
/// `sectionListRenderer`, `itemSectionRenderer`, and continuation responses.
pub fn parse_browse_feed(payload: &Value) -> (Vec<VideoSummary>, Option<String>) {
    let mut videos = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut continuation = None;

    collect_videos_and_continuation(payload, &mut videos, &mut seen, &mut continuation, 0);

    (videos, continuation)
}

pub fn extract_continuation(payload: &Value) -> Option<String> {
    let (_, token) = parse_browse_feed(payload);
    token
}

fn collect_videos_and_continuation(
    node: &Value,
    videos: &mut Vec<VideoSummary>,
    seen: &mut std::collections::HashSet<String>,
    continuation: &mut Option<String>,
    depth: usize,
) {
    if depth > 24 {
        return;
    }

    match node {
        Value::Object(map) => {
            for key in ["videoRenderer", "gridVideoRenderer", "compactVideoRenderer"] {
                if let Some(renderer) = map.get(key) {
                    if let Some(video) = parse_video_renderer(renderer) {
                        if seen.insert(video.id.clone()) {
                            videos.push(video);
                        }
                    }
                    return;
                }
            }

            // Capture the first valid bottom-of-feed continuation token.
            if continuation.is_none() {
                if let Some(token) = map
                    .get("continuationItemRenderer")
                    .and_then(|ci| {
                        ci.pointer("/continuationEndpoint/continuationCommand/token")
                            .and_then(|v| v.as_str())
                    })
                {
                    *continuation = Some(token.to_string());
                }
            }

            for val in map.values() {
                collect_videos_and_continuation(val, videos, seen, continuation, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_videos_and_continuation(item, videos, seen, continuation, depth + 1);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_rich_grid_video_with_watched_bar_and_continuation() {
        let payload = json!({
            "contents": {
                "twoColumnBrowseResultsRenderer": {
                    "tabs": [{
                        "tabRenderer": {
                            "content": {
                                "richGridRenderer": {
                                    "contents": [
                                        {
                                            "richItemRenderer": {
                                                "content": {
                                                    "videoRenderer": {
                                                        "videoId": "abc123XYZ00",
                                                        "title": { "runs": [{ "text": "Rust Async Deep Dive" }] },
                                                        "ownerText": {
                                                            "runs": [{
                                                                "text": "Systems Lab",
                                                                "navigationEndpoint": {
                                                                    "browseEndpoint": { "browseId": "UCsystems01" }
                                                                }
                                                            }]
                                                        },
                                                        "thumbnail": {
                                                            "thumbnails": [
                                                                { "url": "https://i.ytimg.com/small.jpg", "width": 320 },
                                                                { "url": "https://i.ytimg.com/hq720.jpg", "width": 720 }
                                                            ]
                                                        },
                                                        "lengthText": { "simpleText": "18:42" },
                                                        "shortViewCountText": { "simpleText": "42K views" },
                                                        "publishedTimeText": { "simpleText": "2 days ago" },
                                                        "thumbnailOverlays": [
                                                            {
                                                                "thumbnailOverlayResumePlaybackRenderer": {
                                                                    "percentDurationWatched": 67
                                                                }
                                                            }
                                                        ]
                                                    }
                                                }
                                            }
                                        },
                                        {
                                            "continuationItemRenderer": {
                                                "continuationEndpoint": {
                                                    "continuationCommand": { "token": "CONT_TOKEN_99" }
                                                }
                                            }
                                        }
                                    ]
                                }
                            }
                        }
                    }]
                }
            }
        });

        let (videos, cont) = parse_browse_feed(&payload);
        assert_eq!(videos.len(), 1);
        let v = &videos[0];
        assert_eq!(v.id, "abc123XYZ00");
        assert_eq!(v.title, "Rust Async Deep Dive");
        assert_eq!(v.channel_id.as_deref(), Some("UCsystems01"));
        assert_eq!(v.channel_title.as_deref(), Some("Systems Lab"));
        assert_eq!(v.thumbnail_url.as_deref(), Some("https://i.ytimg.com/hq720.jpg"));
        assert_eq!(v.duration_seconds, Some(18 * 60 + 42));
        assert_eq!(v.percent_watched, 67);
        assert_eq!(cont.as_deref(), Some("CONT_TOKEN_99"));
    }

    #[test]
    fn parses_duration_strings() {
        assert_eq!(parse_duration_seconds("0:45"), Some(45));
        assert_eq!(parse_duration_seconds("12:34"), Some(754));
        assert_eq!(parse_duration_seconds("1:02:03"), Some(3723));
        assert_eq!(parse_duration_seconds("LIVE"), None);
    }
}
