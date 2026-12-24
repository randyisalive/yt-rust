use chrono::Utc;
use serde_json::Value;

use crate::models::VideoSummary;

/// Extracts a human-readable string from InnerTube's `simpleText`, `content`, or `runs` text objects.
pub fn extract_text(val: Option<&Value>) -> Option<String> {
    let val = val?;
    if let Some(s) = val.get("simpleText").and_then(|v| v.as_str()) {
        return Some(s.to_string());
    }
    if let Some(s) = val.get("content").and_then(|v| v.as_str()) {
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

/// Picks the best-fit thumbnail URL from an InnerTube `thumbnails` or `sources` array.
pub fn pick_thumbnail(val: Option<&Value>) -> Option<String> {
    let val = val?;
    let arr = val
        .get("thumbnails")
        .or_else(|| val.get("sources"))
        .and_then(|v| v.as_array())?;

    let chosen = arr
        .iter()
        .filter_map(|item| {
            let url = item.get("url")?.as_str()?;
            let width = item.get("width").and_then(|w| w.as_u64()).unwrap_or(0);
            Some((width, url))
        })
        .min_by_key(|(width, _)| {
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

/// Detects YouTube's official "Made with AI" / "Altered or synthetic content" disclosure flags
/// inside an InnerTube video renderer, lockup view model, or `/youtubei/v1/next` watch payload.
pub fn detect_ai_generated(node: &Value) -> bool {
    let raw = node.to_string().to_ascii_lowercase();
    raw.contains("howthiswasmadesectionviewmodel")
        || raw.contains("sounds or visuals were altered")
        || raw.contains("content was made with ai")
        || raw.contains("ai: content was made with ai")
        || raw.contains("altered or synthetic content")
        || raw.contains("alteredorssynthetic")
        || raw.contains("alteredorsynthetic")
        || raw.contains("syntheticcontent")
        || raw.contains("issyntheticmedia")
        || raw.contains("howthiscontentwasmade")
        || raw.contains("made with ai")
        || raw.contains("ai-generated")
        || raw.contains("ai_generated")
        || raw.contains("generated with ai")
        || raw.contains("created using ai")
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
    let is_ai_generated = detect_ai_generated(renderer);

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
        is_ai_generated,
        ai_score: if is_ai_generated { 100 } else { 0 },
        ai_reasons: if is_ai_generated {
            Some("YouTube 'Made with AI' disclosure".to_string())
        } else {
            None
        },
        user_ai_report: 0,
        updated_at: Utc::now().timestamp(),
    })
}

/// Parses YouTube's newer `lockupViewModel` renderer used on authenticated Home, Subscriptions, and History feeds.
pub fn parse_lockup_view_model(vm: &Value) -> Option<VideoSummary> {
    let content_type = vm
        .get("contentType")
        .and_then(|v| v.as_str())
        .unwrap_or("LOCKUP_CONTENT_TYPE_VIDEO");
    if content_type.contains("PLAYLIST") || content_type.contains("MIX") {
        return None;
    }

    let video_id = vm
        .get("contentId")
        .and_then(|v| v.as_str())
        .or_else(|| {
            vm.pointer("/rendererContext/commandContext/onTap/innertubeCommand/watchEndpoint/videoId")
                .and_then(|v| v.as_str())
        })?
        .to_string();

    if video_id.len() != 11 {
        return None;
    }

    let meta = vm
        .pointer("/metadata/lockupMetadataViewModel")
        .unwrap_or(&Value::Null);
    let title = extract_text(meta.get("title"))?;

    let thumbnail_vm = vm.pointer("/contentImage/thumbnailViewModel");
    let thumbnail_url = thumbnail_vm
        .and_then(|tv| pick_thumbnail(tv.get("image")))
        .or_else(|| Some(format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")));

    // Extract duration badge, live badge, and watched progress bar from thumbnailViewModel overlays.
    let mut duration_text: Option<String> = None;
    let mut is_live = false;
    let mut percent_watched: u8 = 0;

    if let Some(overlays) = thumbnail_vm
        .and_then(|tv| tv.get("overlays"))
        .and_then(|v| v.as_array())
    {
        for ov in overlays {
            if let Some(badges) = ov
                .pointer("/thumbnailOverlayBadgeViewModel/thumbnailBadges")
                .and_then(|v| v.as_array())
            {
                for b in badges {
                    if let Some(badge) = b.get("thumbnailBadgeViewModel") {
                        let txt = badge.get("text").and_then(|v| v.as_str()).unwrap_or("");
                        let style = badge
                            .get("badgeStyle")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        if style.contains("LIVE") || txt.eq_ignore_ascii_case("LIVE") {
                            is_live = true;
                        } else if !txt.is_empty() && duration_text.is_none() {
                            duration_text = Some(txt.to_string());
                        }
                    }
                }
            }
            if let Some(pct) = ov
                .pointer("/thumbnailBottomOverlayViewModel/progressBar/thumbnailOverlayProgressBarViewModel/startPercent")
                .and_then(|v| v.as_u64())
            {
                percent_watched = pct.clamp(0, 100) as u8;
            }
            // Some variants nest badges directly under thumbnailBottomOverlayViewModel.
            if let Some(badges) = ov
                .pointer("/thumbnailBottomOverlayViewModel/badges")
                .and_then(|v| v.as_array())
            {
                for b in badges {
                    if let Some(badge) = b.get("thumbnailBadgeViewModel") {
                        let txt = badge.get("text").and_then(|v| v.as_str()).unwrap_or("");
                        let style = badge
                            .get("badgeStyle")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        if style.contains("LIVE") || txt.eq_ignore_ascii_case("LIVE") {
                            is_live = true;
                        } else if !txt.is_empty() && duration_text.is_none() {
                            duration_text = Some(txt.to_string());
                        }
                    }
                }
            }
        }
    }

    let duration_seconds = duration_text.as_deref().and_then(parse_duration_seconds);

    // Extract channel name, view count, and published time from contentMetadataViewModel rows.
    let mut channel_title: Option<String> = None;
    let mut view_count_text: Option<String> = None;
    let mut published_text: Option<String> = None;
    let mut channel_id: Option<String> = meta
        .pointer("/image/decoratedAvatarViewModel/rendererContext/commandContext/onTap/innertubeCommand/browseEndpoint/browseId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let channel_avatar_url = meta
        .pointer("/image/decoratedAvatarViewModel/avatar/avatarViewModel/image")
        .and_then(|img| pick_thumbnail(Some(img)));

    if let Some(rows) = meta
        .pointer("/metadata/contentMetadataViewModel/metadataRows")
        .and_then(|v| v.as_array())
    {
        for (idx, row) in rows.iter().enumerate() {
            let Some(parts) = row.get("metadataParts").and_then(|v| v.as_array()) else {
                continue;
            };
            if idx == 0 && channel_title.is_none() {
                if let Some(first) = parts.first() {
                    channel_title = extract_text(first.get("text"));
                    if channel_id.is_none() {
                        channel_id = first
                            .pointer("/text/commandRuns/0/onTap/innertubeCommand/browseEndpoint/browseId")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                    }
                }
            } else {
                for part in parts {
                    if let Some(txt) = extract_text(part.get("text")) {
                        if txt.contains("view") || txt.contains("watching") {
                            if view_count_text.is_none() {
                                view_count_text = Some(txt);
                            }
                        } else if published_text.is_none() {
                            published_text = Some(txt);
                        }
                    }
                }
            }
        }
    }

    let is_ai_generated = detect_ai_generated(vm);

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
        is_short: content_type.contains("SHORT"),
        percent_watched,
        is_ai_generated,
        ai_score: if is_ai_generated { 100 } else { 0 },
        ai_reasons: if is_ai_generated {
            Some("YouTube 'Made with AI' disclosure".to_string())
        } else {
            None
        },
        user_ai_report: 0,
        updated_at: Utc::now().timestamp(),
    })
}

/// Recursively walks an InnerTube JSON payload to collect videos from `videoRenderer`,
/// `gridVideoRenderer`, `compactVideoRenderer`, `lockupViewModel`, and continuation tokens.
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
    if depth > 32 {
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

            if let Some(lockup) = map.get("lockupViewModel") {
                if let Some(video) = parse_lockup_view_model(lockup) {
                    if seen.insert(video.id.clone()) {
                        videos.push(video);
                    }
                }
                return;
            }

            if continuation.is_none() {
                if let Some(token) = map.get("continuationItemRenderer").and_then(|ci| {
                    ci.pointer("/continuationEndpoint/continuationCommand/token")
                        .and_then(|v| v.as_str())
                }) {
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
        assert_eq!(
            v.thumbnail_url.as_deref(),
            Some("https://i.ytimg.com/hq720.jpg")
        );
        assert_eq!(v.duration_seconds, Some(18 * 60 + 42));
        assert_eq!(v.percent_watched, 67);
        assert_eq!(cont.as_deref(), Some("CONT_TOKEN_99"));
    }

    #[test]
    fn parses_lockup_view_model_for_home_and_subscriptions() {
        let payload = json!({
            "richItemRenderer": {
                "content": {
                    "lockupViewModel": {
                        "contentId": "dQw4w9WgXcQ",
                        "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
                        "contentImage": {
                            "thumbnailViewModel": {
                                "image": {
                                    "sources": [
                                        { "url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg", "width": 720 }
                                    ]
                                },
                                "overlays": [
                                    {
                                        "thumbnailBottomOverlayViewModel": {
                                            "badges": [
                                                { "thumbnailBadgeViewModel": { "text": "3:33" } }
                                            ],
                                            "progressBar": {
                                                "thumbnailOverlayProgressBarViewModel": {
                                                    "startPercent": 52
                                                }
                                            }
                                        }
                                    }
                                ]
                            }
                        },
                        "metadata": {
                            "lockupMetadataViewModel": {
                                "title": { "content": "Never Gonna Give You Up" },
                                "image": {
                                    "decoratedAvatarViewModel": {
                                        "avatar": {
                                            "avatarViewModel": {
                                                "image": {
                                                    "sources": [{ "url": "https://yt3.ggpht.com/rick.jpg", "width": 68 }]
                                                }
                                            }
                                        },
                                        "rendererContext": {
                                            "commandContext": {
                                                "onTap": {
                                                    "innertubeCommand": {
                                                        "browseEndpoint": { "browseId": "UCuAXFkgsw1L7xaCfnd5JJOw" }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                },
                                "metadata": {
                                    "contentMetadataViewModel": {
                                        "metadataRows": [
                                            { "metadataParts": [{ "text": { "content": "Rick Astley" } }] },
                                            {
                                                "metadataParts": [
                                                    { "text": { "content": "1.6B views" } },
                                                    { "text": { "content": "15 years ago" } }
                                                ]
                                            }
                                        ]
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });

        let (videos, _) = parse_browse_feed(&payload);
        assert_eq!(videos.len(), 1);
        let v = &videos[0];
        assert_eq!(v.id, "dQw4w9WgXcQ");
        assert_eq!(v.title, "Never Gonna Give You Up");
        assert_eq!(v.channel_title.as_deref(), Some("Rick Astley"));
        assert_eq!(v.channel_id.as_deref(), Some("UCuAXFkgsw1L7xaCfnd5JJOw"));
        assert_eq!(v.duration_text.as_deref(), Some("3:33"));
        assert_eq!(v.percent_watched, 52);
        assert_eq!(v.view_count_text.as_deref(), Some("1.6B views"));
        assert_eq!(v.published_text.as_deref(), Some("15 years ago"));
    }

    #[test]
    fn parses_duration_strings() {
        assert_eq!(parse_duration_seconds("0:45"), Some(45));
        assert_eq!(parse_duration_seconds("12:34"), Some(754));
        assert_eq!(parse_duration_seconds("1:02:03"), Some(3723));
        assert_eq!(parse_duration_seconds("LIVE"), None);
    }

    #[test]
    fn detects_ai_generated_disclosures() {
        let flagged = json!({
            "videoId": "ai123456789",
            "title": { "simpleText": "Cat Plays Piano" },
            "badges": [{
                "metadataBadgeRenderer": {
                    "label": "Altered or synthetic content"
                }
            }]
        });
        assert!(detect_ai_generated(&flagged));

        let next_payload = json!({
            "howThisWasMadeSectionViewModel": {
                "sectionTitle": { "content": "How this was made" },
                "bodyText": { "content": "Sounds or visuals were altered or fully generated. Learn more" }
            }
        });
        assert!(detect_ai_generated(&next_payload));

        let normal = json!({
            "videoId": "norm1234567",
            "title": { "simpleText": "Building a Compiler in Rust" },
            "keywords": ["chemosynthesis"]
        });
        assert!(!detect_ai_generated(&normal));
    }
}
