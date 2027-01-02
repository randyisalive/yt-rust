use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tracing::info;

use crate::auth::session::GoogleSession;
use crate::auth::signer::{build_auth_headers, YOUTUBE_ORIGIN, YOUTUBE_WEB_CLIENT_VERSION};
use crate::error::{CoreError, Result};
use crate::innertube::client::{FeedPage, InnerTubeClient};
use crate::innertube::parser::{
    extract_text, parse_browse_feed, parse_browse_playlists, pick_thumbnail,
};
use crate::models::{Channel, PlaylistSummary, VideoSummary};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPage {
    pub channel: Channel,
    pub videos: Vec<VideoSummary>,
    pub playlists: Vec<PlaylistSummary>,
    pub continuation: Option<String>,
    pub tab: String,
    pub fetched_at: i64,
}

impl InnerTubeClient {
    /// Fetches authenticated `FEsubscriptions` chronological feed.
    pub async fn fetch_subscriptions(
        &self,
        session: &GoogleSession,
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        let payload = self.browse(Some(session), "FEsubscriptions", continuation).await?;
        let (videos, next_continuation) = parse_browse_feed(&payload);
        if videos.is_empty() {
            let mut keys = Vec::new();
            crate::innertube::client::collect_sample_renderer_keys(&payload, &mut keys, 0);
            tracing::warn!(sample_keys = ?keys, "Subscriptions browse parsed 0 videos");
        }
        info!(count = videos.len(), "Fetched Subscriptions feed");
        Ok(FeedPage {
            videos,
            continuation: next_continuation,
            topic_chips: Vec::new(),
            fetched_at: Utc::now().timestamp(),
        })
    }

    /// Fetches all subscribed channels from `/youtubei/v1/guide` for the sidebar.
    pub async fn fetch_guide_channels(&self, session: &GoogleSession) -> Result<Vec<Channel>> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/guide?prettyPrint=false");
        let body = json!({
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        });

        let headers = build_auth_headers(session, YOUTUBE_ORIGIN);
        let resp = self
            .http_client()
            .post(&url)
            .headers(headers)
            .json(&body)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Guide request failed: {e}")))?;

        if !resp.status().is_success() {
            return Err(CoreError::Internal(format!(
                "YouTube guide returned HTTP {}",
                resp.status()
            )));
        }

        let payload: Value = resp
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid guide JSON: {e}")))?;
        let channels = parse_guide_channels(&payload);
        info!(count = channels.len(), "Fetched subscribed channels from guide");
        Ok(channels)
    }

    /// Fetches all subscribed channels by combining `/youtubei/v1/guide` with paginated
    /// `FEchannels` browse so large subscription lists (100–1,000+) are not truncated.
    pub async fn fetch_subscribed_channels_paginated(
        &self,
        session: &GoogleSession,
        max_pages: usize,
    ) -> Result<Vec<Channel>> {
        let mut by_id = std::collections::HashMap::<String, Channel>::new();
        let mut order = Vec::<String>::new();

        if let Ok(guide) = self.fetch_guide_channels(session).await {
            for ch in guide {
                if !by_id.contains_key(&ch.id) {
                    order.push(ch.id.clone());
                    by_id.insert(ch.id.clone(), ch);
                }
            }
        }

        let mut continuation: Option<String> = None;
        for _ in 0..max_pages.max(1) {
            let payload = match self
                .browse(Some(session), "FEchannels", continuation.as_deref())
                .await
            {
                Ok(p) => p,
                Err(_) => break,
            };
            let (channels, next_cont) = parse_channels_browse(&payload);
            let mut added = 0usize;
            for ch in channels {
                if let Some(existing) = by_id.get_mut(&ch.id) {
                    if is_placeholder_channel_title(&existing.title, &ch.id)
                        && !is_placeholder_channel_title(&ch.title, &ch.id)
                    {
                        existing.title = ch.title;
                    }
                    if existing.avatar_url.is_none() {
                        existing.avatar_url = ch.avatar_url;
                    }
                    if existing.subscriber_count_text.is_none() {
                        existing.subscriber_count_text = ch.subscriber_count_text;
                    }
                    if existing.handle.is_none() {
                        existing.handle = ch.handle;
                    }
                } else {
                    order.push(ch.id.clone());
                    by_id.insert(ch.id.clone(), ch);
                    added += 1;
                }
            }
            if next_cont.is_none() || (added == 0 && continuation.is_some()) {
                break;
            }
            continuation = next_cont;
        }

        let out: Vec<Channel> = order.into_iter().filter_map(|id| by_id.remove(&id)).collect();
        info!(count = out.len(), "Fetched paginated subscribed channels");
        Ok(out)
    }

    /// Fetches a Channel page by `channel_id` and tab (`videos` | `live` | `shorts` | `playlists`).
    /// Works for both Google sessions (`Some`) and Local Accounts (`None`).
    pub async fn fetch_channel(
        &self,
        session: Option<&GoogleSession>,
        channel_id: &str,
        tab: &str,
        continuation: Option<&str>,
    ) -> Result<ChannelPage> {
        let params = match tab {
            "live" => Some("EgdzdHJlYW1z"),
            "shorts" => Some("EgZzaG9ydHPyBgUKA5oBAA%3D%3D"),
            "playlists" => Some("EglwbGF5bGlzdHPyBgQKAkIA"),
            _ => Some("EgZ2aWRlb3PyBgQKAjoA"),
        };

        let payload = self
            .browse_with_params(session, channel_id, params, continuation)
            .await?;
        let channel = parse_channel_metadata(&payload, channel_id);
        let fetched_at = Utc::now().timestamp();

        if tab == "playlists" {
            let (mut playlists, next_continuation) = parse_browse_playlists(&payload);
            for pl in &mut playlists {
                if pl.channel_id.is_none() {
                    pl.channel_id = Some(channel.id.clone());
                }
                if pl.channel_title.is_none() && channel.title != "Channel" {
                    pl.channel_title = Some(channel.title.clone());
                }
            }
            return Ok(ChannelPage {
                channel,
                videos: Vec::new(),
                playlists,
                continuation: next_continuation,
                tab: tab.to_string(),
                fetched_at,
            });
        }

        let (mut videos, next_continuation) = parse_browse_feed(&payload);
        for v in &mut videos {
            if v.channel_id.is_none() {
                v.channel_id = Some(channel.id.clone());
            }
            if v.channel_title.is_none() && channel.title != "Channel" {
                v.channel_title = Some(channel.title.clone());
            }
            if v.channel_avatar_url.is_none() {
                v.channel_avatar_url = channel.avatar_url.clone();
            }
        }

        Ok(ChannelPage {
            channel,
            videos,
            playlists: Vec::new(),
            continuation: next_continuation,
            tab: tab.to_string(),
            fetched_at,
        })
    }

    /// Subscribes or unsubscribes to a channel on the logged-in Google account.
    pub async fn set_channel_subscription(
        &self,
        session: &GoogleSession,
        channel_id: &str,
        subscribe: bool,
    ) -> Result<()> {
        let endpoint = if subscribe { "subscribe" } else { "unsubscribe" };
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/subscription/{endpoint}?prettyPrint=false");
        let body = json!({
            "channelIds": [channel_id],
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        });

        let headers = build_auth_headers(session, YOUTUBE_ORIGIN);
        let resp = self
            .http_client()
            .post(&url)
            .headers(headers)
            .json(&body)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Subscription mutation failed: {e}")))?;

        if !resp.status().is_success() {
            return Err(CoreError::Internal(format!(
                "YouTube subscription/{endpoint} returned HTTP {}",
                resp.status()
            )));
        }

        info!(channel_id = %channel_id, subscribe, "Updated channel subscription");
        Ok(())
    }
}

pub fn parse_guide_channels(payload: &Value) -> Vec<Channel> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    collect_guide_entries(payload, &mut out, &mut seen, 0);
    out
}

/// Parses `channelRenderer` / `gridChannelRenderer` entries and continuation token from `FEchannels`.
pub fn parse_channels_browse(payload: &Value) -> (Vec<Channel>, Option<String>) {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    collect_channel_renderers(payload, &mut out, &mut seen, 0);
    let cont = crate::innertube::parser::extract_continuation(payload);
    (out, cont)
}

fn collect_channel_renderers(
    node: &Value,
    out: &mut Vec<Channel>,
    seen: &mut std::collections::HashSet<String>,
    depth: usize,
) {
    if depth > 24 {
        return;
    }
    match node {
        Value::Object(map) => {
            if let Some(cr) = map
                .get("channelRenderer")
                .or_else(|| map.get("gridChannelRenderer"))
            {
                let channel_id = cr
                    .get("channelId")
                    .and_then(|v| v.as_str())
                    .or_else(|| {
                        cr.pointer("/navigationEndpoint/browseEndpoint/browseId")
                            .and_then(|v| v.as_str())
                    });
                if let Some(cid) = channel_id {
                    if cid.starts_with("UC") && seen.insert(cid.to_string()) {
                        let title = extract_text(cr.get("title"))
                            .unwrap_or_else(|| cid.to_string());
                        let handle = extract_text(cr.get("subscriberCountText"))
                            .filter(|s| s.trim().starts_with('@'))
                            .or_else(|| {
                                extract_text(cr.get("videoCountText"))
                                    .filter(|s| s.trim().starts_with('@'))
                            });
                        let subscriber_count_text = extract_text(cr.get("videoCountText"))
                            .filter(|s| s.to_lowercase().contains("subscriber"))
                            .or_else(|| {
                                extract_text(cr.get("subscriberCountText"))
                                    .filter(|s| s.to_lowercase().contains("subscriber"))
                            });
                        let avatar_url = pick_thumbnail(cr.get("thumbnail"));
                        out.push(Channel {
                            id: cid.to_string(),
                            title,
                            handle,
                            avatar_url,
                            banner_url: None,
                            subscriber_count_text,
                            is_subscribed: true,
                            has_new_content: false,
                            is_live: false,
                            updated_at: Utc::now().timestamp(),
                        });
                    }
                }
                return;
            }
            for v in map.values() {
                collect_channel_renderers(v, out, seen, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_channel_renderers(item, out, seen, depth + 1);
            }
        }
        _ => {}
    }
}

fn collect_guide_entries(
    node: &Value,
    out: &mut Vec<Channel>,
    seen: &mut std::collections::HashSet<String>,
    depth: usize,
) {
    if depth > 20 {
        return;
    }
    match node {
        Value::Object(map) => {
            if let Some(entry) = map.get("guideEntryRenderer") {
                if let Some(channel_id) = entry
                    .pointer("/navigationEndpoint/browseEndpoint/browseId")
                    .and_then(|v| v.as_str())
                {
                    if channel_id.starts_with("UC") && seen.insert(channel_id.to_string()) {
                        let title = extract_text(entry.get("formattedTitle"))
                            .unwrap_or_else(|| channel_id.to_string());
                        let avatar_url = pick_thumbnail(entry.get("thumbnail"));
                        let presentation = entry
                            .get("presentationStyle")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let is_live = presentation.contains("LIVE");
                        let has_new_content = presentation.contains("NEW_CONTENT")
                            || entry.get("badges").is_some();

                        out.push(Channel {
                            id: channel_id.to_string(),
                            title,
                            handle: None,
                            avatar_url,
                            banner_url: None,
                            subscriber_count_text: None,
                            is_subscribed: true,
                            has_new_content,
                            is_live,
                            updated_at: Utc::now().timestamp(),
                        });
                    }
                }
            }
            for v in map.values() {
                collect_guide_entries(v, out, seen, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_guide_entries(item, out, seen, depth + 1);
            }
        }
        _ => {}
    }
}

pub fn is_placeholder_channel_title(title: &str, channel_id: &str) -> bool {
    let trimmed = title.trim();
    trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("channel")
        || trimmed.eq_ignore_ascii_case("unknown channel")
        || trimmed == channel_id
}

pub fn parse_channel_metadata(payload: &Value, channel_id: &str) -> Channel {
    let meta = payload.pointer("/metadata/channelMetadataRenderer");
    let header_c4 = payload.pointer("/header/c4TabbedHeaderRenderer");
    let header_page = payload.pointer("/header/pageHeaderRenderer");
    let micro = payload.pointer("/microformat/microformatDataRenderer");

    let non_empty = |s: Option<String>| {
        s.map(|v| v.trim().to_string())
            .filter(|v| !is_placeholder_channel_title(v, channel_id))
    };

    let title = non_empty(
        meta.and_then(|m| m.get("title").and_then(|v| v.as_str()).map(str::to_string)),
    )
    .or_else(|| non_empty(header_c4.and_then(|h| extract_text(h.get("title")))))
    .or_else(|| {
        non_empty(
            header_page.and_then(|h| h.get("pageTitle").and_then(|v| v.as_str()).map(str::to_string)),
        )
    })
    .or_else(|| {
        non_empty(header_page.and_then(|h| {
            extract_text(
                h.pointer("/content/pageHeaderViewModel/title/dynamicTextViewModel/text"),
            )
        }))
    })
    .or_else(|| {
        non_empty(
            micro.and_then(|m| m.get("title").and_then(|v| v.as_str()).map(str::to_string)),
        )
    })
    .unwrap_or_else(|| "Channel".to_string());

    let handle = meta
        .and_then(|m| m.get("vanityChannelUrl").and_then(|v| v.as_str()))
        .and_then(|u| u.rsplit('/').next().map(|s| s.to_string()))
        .or_else(|| header_c4.and_then(|h| extract_text(h.get("channelHandleText"))))
        .or_else(|| {
            header_page.and_then(|h| {
                let rows = h
                    .pointer("/content/pageHeaderViewModel/metadata/contentMetadataViewModel/metadataRows")
                    .and_then(|v| v.as_array())?;
                for row in rows {
                    if let Some(parts) = row.get("metadataParts").and_then(|v| v.as_array()) {
                        for part in parts {
                            if let Some(txt) = extract_text(part.get("text")) {
                                if txt.trim().starts_with('@') {
                                    return Some(txt.trim().to_string());
                                }
                            }
                        }
                    }
                }
                None
            })
        });

    let avatar_url = meta
        .and_then(|m| pick_thumbnail(m.get("avatar")))
        .or_else(|| header_c4.and_then(|h| pick_thumbnail(h.get("avatar"))))
        .or_else(|| {
            header_page.and_then(|h| {
                pick_thumbnail(
                    h.pointer("/content/pageHeaderViewModel/image/decoratedAvatarViewModel/avatar/avatarViewModel/image"),
                )
            })
        });

    let banner_url = header_c4
        .and_then(|h| pick_thumbnail(h.get("banner")))
        .or_else(|| {
            header_page.and_then(|h| {
                pick_thumbnail(
                    h.pointer("/content/pageHeaderViewModel/banner/imageBannerViewModel/image"),
                )
            })
        });
    let subscriber_count_text = header_c4.and_then(|h| extract_text(h.get("subscriberCountText")));

    let is_subscribed = header_c4
        .and_then(|h| {
            h.pointer("/subscribeButton/subscribeButtonRenderer/subscribed")
                .and_then(|v| v.as_bool())
        })
        .unwrap_or(false);

    Channel {
        id: channel_id.to_string(),
        title,
        handle,
        avatar_url,
        banner_url,
        subscriber_count_text,
        is_subscribed,
        has_new_content: false,
        is_live: false,
        updated_at: Utc::now().timestamp(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_page_header_view_model_channel_title_and_handle() {
        let payload = json!({
            "header": {
                "pageHeaderRenderer": {
                    "content": {
                        "pageHeaderViewModel": {
                            "title": {
                                "dynamicTextViewModel": {
                                    "text": { "content": "ARTE Concert" }
                                }
                            },
                            "metadata": {
                                "contentMetadataViewModel": {
                                    "metadataRows": [
                                        {
                                            "metadataParts": [
                                                { "text": { "content": "@ARTEConcert" } }
                                            ]
                                        }
                                    ]
                                }
                            }
                        }
                    }
                }
            }
        });
        let ch = parse_channel_metadata(&payload, "UCabc123");
        assert_eq!(ch.title, "ARTE Concert");
        assert_eq!(ch.handle.as_deref(), Some("@ARTEConcert"));
    }

    #[test]
    fn parses_microformat_channel_title_fallback() {
        let payload = json!({
            "microformat": {
                "microformatDataRenderer": {
                    "title": "Fizhy"
                }
            }
        });
        let ch = parse_channel_metadata(&payload, "UCxyz");
        assert_eq!(ch.title, "Fizhy");
        assert!(is_placeholder_channel_title("Channel", "UCxyz"));
        assert!(is_placeholder_channel_title("UCxyz", "UCxyz"));
        assert!(!is_placeholder_channel_title("Fizhy", "UCxyz"));
    }

    #[test]
    fn parses_guide_subscribed_channels() {
        let sample = json!({
            "items": [{
                "guideSubscriptionsSectionRenderer": {
                    "items": [{
                        "guideEntryRenderer": {
                            "formattedTitle": { "simpleText": "Rust Foundation" },
                            "navigationEndpoint": {
                                "browseEndpoint": { "browseId": "UCrustfoundation01" }
                            },
                            "presentationStyle": "GUIDE_ENTRY_PRESENTATION_STYLE_NEW_CONTENT",
                            "thumbnail": { "thumbnails": [{ "url": "https://yt3.ggpht.com/rust.jpg", "width": 88 }] }
                        }
                    }]
                }
            }]
        });

        let channels = parse_guide_channels(&sample);
        assert_eq!(channels.len(), 1);
        assert_eq!(channels[0].id, "UCrustfoundation01");
        assert_eq!(channels[0].title, "Rust Foundation");
        assert!(channels[0].has_new_content);
        assert!(channels[0].is_subscribed);
    }
}
