use chrono::Utc;
use serde_json::Value;

use crate::models::{PlaylistSummary, VideoSummary};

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

/// Returns true if `txt` looks like a YouTube relative upload/stream time string.
pub fn is_relative_time_text(txt: &str) -> bool {
    let lower = txt.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    lower.contains("ago")
        || lower.starts_with("streamed ")
        || lower.starts_with("premiered ")
        || lower.starts_with("scheduled ")
        || lower == "just now"
        || lower == "today"
        || lower == "yesterday"
        || lower.starts_with("uploaded ")
}

/// Attempts to extract a relative upload time phrase (e.g. `"2 days ago"`,
/// `"Streamed 3 hours ago"`) from a YouTube accessibility label when explicit
/// `publishedTimeText` metadata is omitted.
pub fn extract_published_from_accessibility(label: &str) -> Option<String> {
    let lower = label.to_ascii_lowercase();
    let units = [
        "second", "seconds", "minute", "minutes", "hour", "hours", "day", "days",
        "week", "weeks", "month", "months", "year", "years",
    ];
    let ago_pos = lower.find(" ago")?;
    let before = label[..ago_pos].trim_end();
    let tokens: Vec<&str> = before.split_whitespace().collect();
    if tokens.len() < 2 {
        return None;
    }
    let unit = tokens[tokens.len() - 1].to_ascii_lowercase();
    let num = tokens[tokens.len() - 2];
    if !units.contains(&unit.as_str()) || !num.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    // Preserve optional leading prefix like "Streamed" or "Premiered" right before the number.
    let prefix = if tokens.len() >= 3 {
        let p = tokens[tokens.len() - 3].to_ascii_lowercase();
        if p == "streamed" || p == "premiered" {
            Some(tokens[tokens.len() - 3])
        } else {
            None
        }
    } else {
        None
    };
    let phrase = match prefix {
        Some(p) => format!("{p} {num} {} ago", tokens[tokens.len() - 1]),
        None => format!("{num} {} ago", tokens[tokens.len() - 1]),
    };
    Some(phrase)
}

fn classify_meta_segment(
    seg: &str,
    view_count_text: &mut Option<String>,
    published_text: &mut Option<String>,
) {
    let trimmed = seg.trim();
    if trimmed.is_empty() {
        return;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("view") || lower.contains("watching") {
        if view_count_text.is_none() {
            *view_count_text = Some(trimmed.to_string());
        }
    } else if is_relative_time_text(trimmed) {
        if published_text.is_none() {
            *published_text = Some(trimmed.to_string());
        }
    } else if view_count_text.is_some() && published_text.is_none() {
        *published_text = Some(trimmed.to_string());
    }
}

/// Parses a `videoRenderer`, `gridVideoRenderer`, `compactVideoRenderer`, or `playlistVideoRenderer` into `VideoSummary`.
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

    let mut view_count_text = extract_text(renderer.get("shortViewCountText"))
        .or_else(|| extract_text(renderer.get("viewCountText")));
    let mut published_text = extract_text(renderer.get("publishedTimeText"));

    // playlistVideoRenderer exposes views and uploaded time inside `videoInfo.runs`.
    if view_count_text.is_none() || published_text.is_none() {
        if let Some(runs) = renderer.pointer("/videoInfo/runs").and_then(|v| v.as_array()) {
            for run in runs {
                if let Some(txt) = run.get("text").and_then(|v| v.as_str()) {
                    for seg in txt.split(|c| c == '•' || c == '·') {
                        classify_meta_segment(seg, &mut view_count_text, &mut published_text);
                    }
                }
            }
        }
    }

    if published_text.is_none() {
        if let Some(label) = renderer
            .pointer("/title/accessibility/accessibilityData/label")
            .and_then(|v| v.as_str())
        {
            published_text = extract_published_from_accessibility(label);
        }
    }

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
        recommendation_reason: None,
        topic_cluster: None,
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
                let first_text = parts
                    .first()
                    .and_then(|first| extract_text(first.get("text")));
                let first_is_meta = first_text
                    .as_deref()
                    .map(|txt| {
                        let lower = txt.trim().to_ascii_lowercase();
                        lower.contains("view")
                            || lower.contains("watching")
                            || is_relative_time_text(txt)
                    })
                    .unwrap_or(false);

                if first_is_meta {
                    // On channel pages, row 0 contains views/uploaded time rather than channel name.
                    for part in parts {
                        if let Some(txt) = extract_text(part.get("text")) {
                            for seg in txt.split(|c| c == '•' || c == '·') {
                                classify_meta_segment(seg, &mut view_count_text, &mut published_text);
                            }
                        }
                    }
                } else {
                    if let Some(first) = parts.first() {
                        channel_title = first_text;
                        if channel_id.is_none() {
                            channel_id = first
                                .pointer("/text/commandRuns/0/onTap/innertubeCommand/browseEndpoint/browseId")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string());
                        }
                    }
                    // YouTube frequently packs views and uploaded time onto row 0 alongside the channel name.
                    for part in parts.iter().skip(1) {
                        if let Some(txt) = extract_text(part.get("text")) {
                            for seg in txt.split(|c| c == '•' || c == '·') {
                                classify_meta_segment(seg, &mut view_count_text, &mut published_text);
                            }
                        }
                    }
                }
            } else {
                for part in parts {
                    if let Some(txt) = extract_text(part.get("text")) {
                        for seg in txt.split(|c| c == '•' || c == '·') {
                            classify_meta_segment(seg, &mut view_count_text, &mut published_text);
                        }
                    }
                }
            }
        }
    }

    if published_text.is_none() {
        let a11y = meta
            .pointer("/title/accessibility/accessibilityData/label")
            .or_else(|| vm.pointer("/rendererContext/accessibilityContext/label"))
            .and_then(|v| v.as_str());
        if let Some(label) = a11y {
            published_text = extract_published_from_accessibility(label);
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
        recommendation_reason: None,
        topic_cluster: None,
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

/// Recursively walks an InnerTube Channel `Playlists` payload to collect creator playlists
/// from `gridPlaylistRenderer`, `playlistRenderer`, and modern `lockupViewModel` (`LOCKUP_CONTENT_TYPE_PLAYLIST`).
pub fn parse_browse_playlists(payload: &Value) -> (Vec<PlaylistSummary>, Option<String>) {
    let mut playlists = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut continuation = None;

    collect_playlists_and_continuation(payload, &mut playlists, &mut seen, &mut continuation, 0);

    (playlists, continuation)
}

pub fn parse_playlist_renderer(renderer: &Value) -> Option<PlaylistSummary> {
    let raw_id = renderer.get("playlistId")?.as_str()?.trim();
    if raw_id.is_empty() {
        return None;
    }
    let id = raw_id.strip_prefix("VL").unwrap_or(raw_id).to_string();
    let title = extract_text(renderer.get("title"))?;

    let thumbnail_url = pick_thumbnail(renderer.get("thumbnail"))
        .or_else(|| pick_thumbnail(renderer.pointer("/thumbnails/0")))
        .or_else(|| {
            renderer
                .pointer("/thumbnailRenderer/playlistVideoThumbnailRenderer/thumbnail")
                .and_then(|t| pick_thumbnail(Some(t)))
        });

    let video_count_text = extract_text(renderer.get("videoCountShortText"))
        .or_else(|| extract_text(renderer.get("videoCountText")))
        .or_else(|| {
            renderer
                .get("videoCount")
                .and_then(|v| v.as_str())
                .map(|c| format!("{c} videos"))
        });

    let owner_run = renderer
        .pointer("/shortBylineText/runs/0")
        .or_else(|| renderer.pointer("/longBylineText/runs/0"));
    let channel_title = owner_run
        .and_then(|r| r.get("text").and_then(|t| t.as_str()).map(|s| s.to_string()));
    let channel_id = owner_run
        .and_then(|r| {
            r.pointer("/navigationEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
        })
        .map(|s| s.to_string());

    let updated_text = extract_text(renderer.get("publishedTimeText"))
        .or_else(|| extract_text(renderer.pointer("/sidebarThumbnails/0")));

    Some(PlaylistSummary {
        id,
        title,
        thumbnail_url,
        video_count_text,
        channel_id,
        channel_title,
        updated_text,
    })
}

pub fn parse_playlist_lockup(vm: &Value) -> Option<PlaylistSummary> {
    let content_type = vm
        .get("contentType")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if !content_type.contains("PLAYLIST") {
        return None;
    }

    let raw_id = vm
        .get("contentId")
        .and_then(|v| v.as_str())
        .or_else(|| {
            vm.pointer("/rendererContext/commandContext/onTap/innertubeCommand/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
        })?
        .trim();
    if raw_id.is_empty() {
        return None;
    }
    let id = raw_id.strip_prefix("VL").unwrap_or(raw_id).to_string();

    let meta = vm
        .pointer("/metadata/lockupMetadataViewModel")
        .unwrap_or(&Value::Null);
    let title = extract_text(meta.get("title"))?;

    let thumb_vm = vm
        .pointer("/contentImage/collectionThumbnailViewModel/primaryThumbnail/thumbnailViewModel")
        .or_else(|| vm.pointer("/contentImage/thumbnailViewModel"));
    let thumbnail_url = thumb_vm.and_then(|tv| pick_thumbnail(tv.get("image")));

    let mut video_count_text: Option<String> = None;
    if let Some(overlays) = thumb_vm
        .and_then(|tv| tv.get("overlays"))
        .and_then(|v| v.as_array())
    {
        for ov in overlays {
            if let Some(badges) = ov
                .pointer("/thumbnailOverlayBadgeViewModel/thumbnailBadges")
                .and_then(|v| v.as_array())
            {
                for b in badges {
                    if let Some(txt) = b
                        .pointer("/thumbnailBadgeViewModel/text")
                        .and_then(|v| v.as_str())
                    {
                        if !txt.trim().is_empty() && video_count_text.is_none() {
                            video_count_text = Some(txt.trim().to_string());
                        }
                    }
                }
            }
        }
    }

    let mut channel_id: Option<String> = None;
    let mut channel_title: Option<String> = None;
    let mut updated_text: Option<String> = None;
    if let Some(rows) = meta
        .pointer("/metadata/contentMetadataViewModel/metadataRows")
        .and_then(|v| v.as_array())
    {
        for row in rows {
            let Some(parts) = row.get("metadataParts").and_then(|v| v.as_array()) else {
                continue;
            };
            for part in parts {
                let Some(txt) = extract_text(part.get("text")) else {
                    continue;
                };
                let trimmed = txt.trim();
                let lower = trimmed.to_ascii_lowercase();
                if lower.contains("view full playlist") {
                    continue;
                }
                if let Some(bid) = part
                    .pointer("/text/commandRuns/0/onTap/innertubeCommand/browseEndpoint/browseId")
                    .and_then(|v| v.as_str())
                {
                    if bid.starts_with("UC") && channel_id.is_none() {
                        channel_id = Some(bid.to_string());
                        channel_title = Some(trimmed.to_string());
                        continue;
                    }
                }
                if lower.contains("video") && video_count_text.is_none() {
                    video_count_text = Some(trimmed.to_string());
                } else if (is_relative_time_text(trimmed) || lower.contains("updated"))
                    && updated_text.is_none()
                {
                    updated_text = Some(trimmed.to_string());
                } else if channel_title.is_none() && !lower.contains("playlist") {
                    channel_title = Some(trimmed.to_string());
                }
            }
        }
    }

    Some(PlaylistSummary {
        id,
        title,
        thumbnail_url,
        video_count_text,
        channel_id,
        channel_title,
        updated_text,
    })
}

fn collect_playlists_and_continuation(
    node: &Value,
    playlists: &mut Vec<PlaylistSummary>,
    seen: &mut std::collections::HashSet<String>,
    continuation: &mut Option<String>,
    depth: usize,
) {
    if depth > 32 {
        return;
    }

    match node {
        Value::Object(map) => {
            for key in ["gridPlaylistRenderer", "playlistRenderer"] {
                if let Some(renderer) = map.get(key) {
                    if let Some(pl) = parse_playlist_renderer(renderer) {
                        if seen.insert(pl.id.clone()) {
                            playlists.push(pl);
                        }
                    }
                    return;
                }
            }

            if let Some(lockup) = map.get("lockupViewModel") {
                if let Some(pl) = parse_playlist_lockup(lockup) {
                    if seen.insert(pl.id.clone()) {
                        playlists.push(pl);
                    }
                    return;
                }
            }

            if continuation.is_none() {
                if let Some(token) = map.get("continuationItemRenderer").and_then(|ci| {
                    ci.pointer("/continuationEndpoint/continuationCommand/token")
                        .or_else(|| ci.pointer("/button/buttonRenderer/command/continuationCommand/token"))
                        .and_then(|v| v.as_str())
                }) {
                    *continuation = Some(token.to_string());
                }
            }

            for val in map.values() {
                collect_playlists_and_continuation(val, playlists, seen, continuation, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_playlists_and_continuation(item, playlists, seen, continuation, depth + 1);
            }
        }
        _ => {}
    }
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
            for key in [
                "videoRenderer",
                "gridVideoRenderer",
                "compactVideoRenderer",
                "playlistVideoRenderer",
            ] {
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
                        .or_else(|| ci.pointer("/button/buttonRenderer/command/continuationCommand/token"))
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

    #[test]
    fn parses_lockup_single_row_channel_views_and_uploaded_time() {
        let vm = json!({
            "contentId": "abcDEF12345",
            "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
            "metadata": {
                "lockupMetadataViewModel": {
                    "title": { "content": "Rust 2026 Highlights" },
                    "metadata": {
                        "contentMetadataViewModel": {
                            "metadataRows": [
                                {
                                    "metadataParts": [
                                        { "text": { "content": "Ferris Channel" } },
                                        { "text": { "content": "12K views" } },
                                        { "text": { "content": "3 hours ago" } }
                                    ]
                                }
                            ]
                        }
                    }
                }
            }
        });
        let v = parse_lockup_view_model(&vm).expect("parsed video");
        assert_eq!(v.channel_title.as_deref(), Some("Ferris Channel"));
        assert_eq!(v.view_count_text.as_deref(), Some("12K views"));
        assert_eq!(v.published_text.as_deref(), Some("3 hours ago"));
    }

    #[test]
    fn parses_lockup_combined_views_and_uploaded_time_bullet() {
        let vm = json!({
            "contentId": "xyzXYZ98765",
            "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
            "metadata": {
                "lockupMetadataViewModel": {
                    "title": { "content": "Combined Metadata" },
                    "metadata": {
                        "contentMetadataViewModel": {
                            "metadataRows": [
                                { "metadataParts": [{ "text": { "content": "Dev Log" } }] },
                                { "metadataParts": [{ "text": { "content": "42K views • 5 days ago" } }] }
                            ]
                        }
                    }
                }
            }
        });
        let v = parse_lockup_view_model(&vm).expect("parsed video");
        assert_eq!(v.view_count_text.as_deref(), Some("42K views"));
        assert_eq!(v.published_text.as_deref(), Some("5 days ago"));
    }

    #[test]
    fn falls_back_to_accessibility_label_for_uploaded_time() {
        let renderer = json!({
            "videoId": "acc12345678",
            "title": {
                "runs": [{ "text": "Accessibility Fallback" }],
                "accessibility": {
                    "accessibilityData": {
                        "label": "Accessibility Fallback by Some Channel 2 weeks ago 14 minutes"
                    }
                }
            },
            "shortViewCountText": { "simpleText": "9K views" }
        });
        let v = parse_video_renderer(&renderer).expect("parsed video");
        assert_eq!(v.published_text.as_deref(), Some("2 weeks ago"));
    }

    #[test]
    fn parses_channel_page_lockup_without_polluting_channel_title() {
        let vm = json!({
            "contentId": "chn12345678",
            "contentType": "LOCKUP_CONTENT_TYPE_VIDEO",
            "metadata": {
                "lockupMetadataViewModel": {
                    "title": { "content": "Channel Upload" },
                    "metadata": {
                        "contentMetadataViewModel": {
                            "metadataRows": [
                                {
                                    "metadataParts": [
                                        { "text": { "content": "103K views" } },
                                        { "text": { "content": "2 days ago" } }
                                    ]
                                }
                            ]
                        }
                    }
                }
            }
        });
        let v = parse_lockup_view_model(&vm).expect("parsed video");
        assert_eq!(v.channel_title, None);
        assert_eq!(v.view_count_text.as_deref(), Some("103K views"));
        assert_eq!(v.published_text.as_deref(), Some("2 days ago"));
    }

    #[test]
    fn parses_channel_creator_playlists_grid_and_lockup() {
        let payload = json!({
            "contents": [
                {
                    "gridPlaylistRenderer": {
                        "playlistId": "PLgrid12345",
                        "title": { "runs": [{ "text": "Dark Souls Lore" }] },
                        "videoCountShortText": { "simpleText": "14 videos" },
                        "thumbnail": {
                            "thumbnails": [{ "url": "https://i.ytimg.com/vi/abc/hqdefault.jpg", "width": 480 }]
                        }
                    }
                },
                {
                    "lockupViewModel": {
                        "contentId": "VLPLlockup67890",
                        "contentType": "LOCKUP_CONTENT_TYPE_PLAYLIST",
                        "contentImage": {
                            "collectionThumbnailViewModel": {
                                "primaryThumbnail": {
                                    "thumbnailViewModel": {
                                        "image": {
                                            "sources": [{ "url": "https://i.ytimg.com/vi/xyz/hq720.jpg", "width": 720 }]
                                        },
                                        "overlays": [{
                                            "thumbnailOverlayBadgeViewModel": {
                                                "thumbnailBadges": [{
                                                    "thumbnailBadgeViewModel": { "text": "8 videos" }
                                                }]
                                            }
                                        }]
                                    }
                                }
                            }
                        },
                        "metadata": {
                            "lockupMetadataViewModel": {
                                "title": { "content": "Best of Fizhy" },
                                "metadata": {
                                    "contentMetadataViewModel": {
                                        "metadataRows": [
                                            { "metadataParts": [{ "text": { "content": "Updated 3 days ago" } }] },
                                            { "metadataParts": [{ "text": { "content": "View full playlist" } }] }
                                        ]
                                    }
                                }
                            }
                        }
                    }
                },
                {
                    "continuationItemRenderer": {
                        "continuationEndpoint": {
                            "continuationCommand": { "token": "PL_CONT_1" }
                        }
                    }
                }
            ]
        });

        let (playlists, cont) = parse_browse_playlists(&payload);
        assert_eq!(playlists.len(), 2);
        assert_eq!(playlists[0].id, "PLgrid12345");
        assert_eq!(playlists[0].title, "Dark Souls Lore");
        assert_eq!(playlists[0].video_count_text.as_deref(), Some("14 videos"));
        assert_eq!(playlists[1].id, "PLlockup67890");
        assert_eq!(playlists[1].title, "Best of Fizhy");
        assert_eq!(playlists[1].video_count_text.as_deref(), Some("8 videos"));
        assert_eq!(playlists[1].updated_text.as_deref(), Some("Updated 3 days ago"));
        assert_eq!(cont.as_deref(), Some("PL_CONT_1"));
    }
}
