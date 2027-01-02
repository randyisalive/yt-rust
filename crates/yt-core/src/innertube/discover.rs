use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tracing::info;

use crate::auth::session::GoogleSession;
use crate::auth::signer::{
    build_auth_headers, DEFAULT_USER_AGENT, YOUTUBE_ORIGIN, YOUTUBE_WEB_CLIENT_VERSION,
};
use crate::error::{CoreError, Result};
use crate::innertube::client::{FeedPage, InnerTubeClient};
use crate::innertube::parser::{extract_text, parse_browse_feed, pick_thumbnail};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentItem {
    pub id: String,
    pub author: String,
    pub author_avatar_url: Option<String>,
    pub text: String,
    pub published_text: Option<String>,
    pub like_count_text: Option<String>,
}

impl InnerTubeClient {
    /// Searches YouTube via authenticated `/youtubei/v1/search`.
    pub async fn search(
        &self,
        session: Option<&GoogleSession>,
        query: &str,
        params: Option<&str>,
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/search?prettyPrint=false");
        let mut body = json!({
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        });
        if let Some(token) = continuation {
            body["continuation"] = json!(token);
        } else {
            body["query"] = json!(query);
            if let Some(p) = params {
                body["params"] = json!(p);
            }
        }

        let mut req = self
            .http_client()
            .post(&url)
            .header("Origin", YOUTUBE_ORIGIN)
            .header("Referer", format!("{YOUTUBE_ORIGIN}/"))
            .header("User-Agent", DEFAULT_USER_AGENT)
            .header("X-YouTube-Client-Name", "1")
            .header("X-YouTube-Client-Version", YOUTUBE_WEB_CLIENT_VERSION)
            .json(&body);
        if let Some(sess) = session {
            req = req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
        }

        let resp = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Search failed: {e}")))?;

        let status = resp.status();
        let raw_text = resp
            .text()
            .await
            .map_err(|e| CoreError::Internal(format!("Search response read failed: {e}")))?;

        if !status.is_success() {
            tracing::warn!(query = %query, %status, "YouTube search returned non-2xx HTTP status");
            return Err(CoreError::Internal(format!(
                "YouTube search failed (HTTP {status}). Please try again shortly or sign in with Google."
            )));
        }

        let trimmed = raw_text.trim_start();
        if trimmed.starts_with('<') {
            tracing::warn!(query = %query, "YouTube search returned HTML instead of JSON (rate limit / verification)");
            return Err(CoreError::Internal(
                "YouTube returned a verification or rate-limit page instead of search results. Try again later or sign in with Google.".to_string(),
            ));
        }

        let payload: Value = serde_json::from_str(&raw_text)
            .map_err(|e| CoreError::Internal(format!("Invalid search JSON: {e}")))?;
        let (videos, next_cont) = parse_browse_feed(&payload);
        if videos.is_empty() {
            let mut keys = Vec::new();
            crate::innertube::client::collect_sample_renderer_keys(&payload, &mut keys, 0);
            tracing::warn!(query = %query, sample_keys = ?keys, "YouTube search parsed 0 videos");
        }
        info!(query = %query, count = videos.len(), "Executed YouTube search");

        Ok(FeedPage {
            videos,
            continuation: next_cont,
            topic_chips: Vec::new(),
            fetched_at: chrono::Utc::now().timestamp(),
        })
    }

    /// Low-latency search autocomplete suggestions from Google suggest endpoint.
    pub async fn search_suggestions(&self, query: &str) -> Result<Vec<String>> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let mut url = url::Url::parse("https://suggestqueries-clients6.youtube.com/complete/search")
            .map_err(|e| CoreError::Internal(e.to_string()))?;
        url.query_pairs_mut()
            .append_pair("client", "firefox")
            .append_pair("ds", "yt")
            .append_pair("q", trimmed);

        let resp = self
            .http_client()
            .get(url)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Suggestions failed: {e}")))?;

        let payload: Value = resp
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid suggestions JSON: {e}")))?;

        let out = payload
            .get(1)
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .take(8)
                    .collect()
            })
            .unwrap_or_default();
        Ok(out)
    }

    /// Fetches a YouTube playlist (`VLWL` for Watch Later, `VLLL` for Liked Videos, or `VL<id>`).
    pub async fn fetch_playlist(
        &self,
        session: Option<&GoogleSession>,
        playlist_id: &str,
    ) -> Result<FeedPage> {
        self.fetch_playlist_page(session, playlist_id, None).await
    }

    /// Fetches a single page of a YouTube playlist with optional continuation token.
    pub async fn fetch_playlist_page(
        &self,
        session: Option<&GoogleSession>,
        playlist_id: &str,
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        let browse_id = if playlist_id.starts_with("VL") {
            playlist_id.to_string()
        } else {
            format!("VL{playlist_id}")
        };
        let payload = self.browse(session, &browse_id, continuation).await?;
        let (videos, next_cont) = parse_browse_feed(&payload);
        Ok(FeedPage {
            videos,
            continuation: next_cont,
            topic_chips: Vec::new(),
            fetched_at: chrono::Utc::now().timestamp(),
        })
    }

    /// Fetches user-created and saved playlists from `FEplaylist_aggregation` (with `FElibrary` fallback).
    pub async fn fetch_user_playlists(
        &self,
        session: &GoogleSession,
    ) -> Result<Vec<crate::models::PlaylistSummary>> {
        let mut seen = std::collections::HashSet::new();
        let mut out = Vec::new();
        for browse_id in ["FEplaylist_aggregation", "FElibrary"] {
            if let Ok(payload) = self.browse(Some(session), browse_id, None).await {
                let (playlists, _) = crate::innertube::parser::parse_browse_playlists(&payload);
                for pl in playlists {
                    if !pl.id.is_empty() && seen.insert(pl.id.clone()) {
                        out.push(pl);
                    }
                }
            }
            if !out.is_empty() {
                break;
            }
        }
        Ok(out)
    }

    /// Sends Like / Dislike / Remove rating mutation to the logged-in Google account.
    pub async fn rate_video(
        &self,
        session: &GoogleSession,
        video_id: &str,
        rating: &str,
    ) -> Result<()> {
        let path = match rating {
            "LIKE" => "like/like",
            "DISLIKE" => "like/dislike",
            _ => "like/removelike",
        };
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/{path}?prettyPrint=false");
        let body = json!({
            "target": { "videoId": video_id },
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
            .map_err(|e| CoreError::Internal(format!("Rating failed: {e}")))?;

        if !resp.status().is_success() {
            return Err(CoreError::Internal(format!(
                "YouTube {path} returned HTTP {}",
                resp.status()
            )));
        }
        Ok(())
    }

    /// Evaluates YouTube's `/youtubei/v1/next` watch metadata with the full multi-signal AI engine
    /// (`howThisWasMadeSectionViewModel` + title/description/hashtag/channel-reputation scoring).
    pub async fn evaluate_video_ai(
        &self,
        session: Option<&GoogleSession>,
        video_id: &str,
        fallback_title: &str,
        channel_is_flagged: bool,
        channel_confirmed_ai_count: u64,
        user_override: Option<i8>,
    ) -> Result<crate::ai_engine::AiEvaluation> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/next?prettyPrint=false");
        let body = json!({
            "videoId": video_id,
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        });

        let mut req = self
            .http_client()
            .post(&url)
            .header("Origin", YOUTUBE_ORIGIN)
            .header("Referer", format!("{YOUTUBE_ORIGIN}/watch?v={video_id}"))
            .header("User-Agent", DEFAULT_USER_AGENT)
            .header("X-YouTube-Client-Name", "1")
            .header("X-YouTube-Client-Version", YOUTUBE_WEB_CLIENT_VERSION)
            .json(&body);
        if let Some(sess) = session {
            req = req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
        }

        let payload: Value = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("AI check next request failed: {e}")))?
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid next JSON: {e}")))?;

        let mut extracted_title = fallback_title.to_string();
        let mut extracted_desc = String::new();
        extract_next_title_and_desc(&payload, &mut extracted_title, &mut extracted_desc, 0);

        Ok(crate::ai_engine::evaluate_ai_signals(
            Some(&payload),
            &extracted_title,
            &extracted_desc,
            channel_is_flagged,
            channel_confirmed_ai_count,
            user_override,
        ))
    }

    /// Fetches related / recommended videos shown on YouTube's watch sidebar via `/youtubei/v1/next`.
    /// Supports infinite scroll via `continuation`.
    pub async fn fetch_recommendations(
        &self,
        session: Option<&GoogleSession>,
        video_id: &str,
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/next?prettyPrint=false");
        let mut body = json!({
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        });
        let is_continuation = continuation.is_some();
        if let Some(token) = continuation {
            body["continuation"] = json!(token);
        } else {
            body["videoId"] = json!(video_id);
        }

        let mut req = self
            .http_client()
            .post(&url)
            .header("Origin", YOUTUBE_ORIGIN)
            .header("Referer", format!("{YOUTUBE_ORIGIN}/watch?v={video_id}"))
            .header("User-Agent", DEFAULT_USER_AGENT)
            .header("X-YouTube-Client-Name", "1")
            .header("X-YouTube-Client-Version", YOUTUBE_WEB_CLIENT_VERSION)
            .json(&body);
        if let Some(sess) = session {
            req = req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
        }
        let payload: Value = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Recommendations next request failed: {e}")))?
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid recommendations JSON: {e}")))?;

        let (videos, next_continuation) =
            parse_recommendations_payload(&payload, video_id, is_continuation);
        info!(
            video_id = %video_id,
            count = videos.len(),
            has_more = next_continuation.is_some(),
            is_continuation,
            "Fetched watch recommendations"
        );
        Ok(FeedPage {
            videos,
            continuation: next_continuation,
            topic_chips: Vec::new(),
            fetched_at: chrono::Utc::now().timestamp(),
        })
    }

    /// Lazy-loads top-level comments for a video via `/youtubei/v1/next`.
    pub async fn fetch_comments(
        &self,
        session: Option<&GoogleSession>,
        video_id: &str,
    ) -> Result<Vec<CommentItem>> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/next?prettyPrint=false");
        let body = json!({
            "videoId": video_id,
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        });

        let mut req = self
            .http_client()
            .post(&url)
            .header("Origin", YOUTUBE_ORIGIN)
            .header("Referer", format!("{YOUTUBE_ORIGIN}/watch?v={video_id}"))
            .header("User-Agent", DEFAULT_USER_AGENT)
            .header("X-YouTube-Client-Name", "1")
            .header("X-YouTube-Client-Version", YOUTUBE_WEB_CLIENT_VERSION)
            .json(&body);
        if let Some(sess) = session {
            req = req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
        }
        let next_payload: Value = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Comments next request failed: {e}")))?
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid next JSON: {e}")))?;

        let Some(token) = find_comments_continuation(&next_payload, 0) else {
            return Ok(Vec::new());
        };

        let mut cont_req = self.http_client().post(&url).json(&json!({
            "continuation": token,
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        }));
        if let Some(sess) = session {
            cont_req = cont_req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
        }
        let comments_payload: Value = cont_req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Comments continuation failed: {e}")))?
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid comments JSON: {e}")))?;

        let mut comments = Vec::new();
        collect_comments(&comments_payload, &mut comments, 0);
        Ok(comments)
    }
}

fn extract_next_title_and_desc(node: &Value, title: &mut String, desc: &mut String, depth: usize) {
    if depth > 18 || (!title.is_empty() && !desc.is_empty()) {
        return;
    }
    match node {
        Value::Object(map) => {
            if let Some(primary) = map.get("videoPrimaryInfoRenderer") {
                if title.is_empty() {
                    if let Some(t) = extract_text(primary.get("title")) {
                        *title = t;
                    }
                }
            }
            if let Some(secondary) = map.get("videoSecondaryInfoRenderer") {
                if desc.is_empty() {
                    if let Some(d) = extract_text(secondary.get("attributedDescription"))
                        .or_else(|| extract_text(secondary.get("description")))
                    {
                        *desc = d;
                    }
                }
            }
            for v in map.values() {
                extract_next_title_and_desc(v, title, desc, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                extract_next_title_and_desc(item, title, desc, depth + 1);
            }
        }
        _ => {}
    }
}

fn find_comments_continuation(node: &Value, depth: usize) -> Option<String> {
    if depth > 20 {
        return None;
    }
    match node {
        Value::Object(map) => {
            if let Some(isr) = map.get("itemSectionRenderer") {
                if isr.get("sectionIdentifier").and_then(|v| v.as_str()) == Some("comment-item-section") {
                    return isr
                        .pointer("/contents/0/continuationItemRenderer/continuationEndpoint/continuationCommand/token")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                }
            }
            for v in map.values() {
                if let Some(found) = find_comments_continuation(v, depth + 1) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for item in arr {
                if let Some(found) = find_comments_continuation(item, depth + 1) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn collect_comments(node: &Value, out: &mut Vec<CommentItem>, depth: usize) {
    if depth > 20 || out.len() >= 40 {
        return;
    }
    match node {
        Value::Object(map) => {
            if let Some(cr) = map.get("commentRenderer") {
                let id = cr
                    .get("commentId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let author = extract_text(cr.get("authorText")).unwrap_or_else(|| "User".into());
                let text = extract_text(cr.get("contentText")).unwrap_or_default();
                if !id.is_empty() && !text.is_empty() {
                    out.push(CommentItem {
                        id,
                        author,
                        author_avatar_url: pick_thumbnail(cr.get("authorThumbnail")),
                        text,
                        published_text: extract_text(cr.get("publishedTimeText")),
                        like_count_text: extract_text(cr.get("voteCount")),
                    });
                }
                return;
            }
            for v in map.values() {
                collect_comments(v, out, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_comments(item, out, depth + 1);
            }
        }
        _ => {}
    }
}

/// Parses watch-page recommendations and their pagination continuation token.
/// On initial loads, strictly targets `secondaryResults` so comments continuation
/// tokens under `primaryResults` are never picked up by mistake.
pub fn parse_recommendations_payload(
    payload: &Value,
    video_id: &str,
    is_continuation: bool,
) -> (Vec<crate::models::VideoSummary>, Option<String>) {
    let target = if is_continuation {
        payload
            .pointer("/onResponseReceivedEndpoints")
            .unwrap_or(payload)
    } else {
        payload
            .pointer("/contents/twoColumnWatchNextResults/secondaryResults/secondaryResults")
            .unwrap_or(payload)
    };

    let (mut videos, mut next_cont) = parse_browse_feed(target);
    if videos.is_empty() && !std::ptr::eq(target, payload) {
        let (fallback_videos, _) = parse_browse_feed(payload);
        videos = fallback_videos;
        if is_continuation {
            let (_, fallback_cont) = parse_browse_feed(payload);
            next_cont = fallback_cont;
        }
    }
    videos.retain(|v| v.id != video_id);
    (videos, next_cont)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_recommendations_without_leaking_comments_continuation() {
        let payload = json!({
            "contents": {
                "twoColumnWatchNextResults": {
                    "results": {
                        "results": {
                            "contents": [{
                                "continuationItemRenderer": {
                                    "continuationEndpoint": {
                                        "continuationCommand": { "token": "COMMENTS_TOKEN_BAD" }
                                    }
                                }
                            }]
                        }
                    },
                    "secondaryResults": {
                        "secondaryResults": {
                            "results": [
                                {
                                    "compactVideoRenderer": {
                                        "videoId": "currentVid0",
                                        "title": { "simpleText": "Current Video" }
                                    }
                                },
                                {
                                    "compactVideoRenderer": {
                                        "videoId": "recVid11111",
                                        "title": { "simpleText": "Recommended One" }
                                    }
                                },
                                {
                                    "continuationItemRenderer": {
                                        "continuationEndpoint": {
                                            "continuationCommand": { "token": "RECS_CONT_OK" }
                                        }
                                    }
                                }
                            ]
                        }
                    }
                }
            }
        });

        let (videos, cont) = parse_recommendations_payload(&payload, "currentVid0", false);
        assert_eq!(videos.len(), 1);
        assert_eq!(videos[0].id, "recVid11111");
        assert_eq!(cont.as_deref(), Some("RECS_CONT_OK"));
    }

    #[test]
    fn parses_recommendations_continuation_response() {
        let payload = json!({
            "onResponseReceivedEndpoints": [{
                "appendContinuationItemsAction": {
                    "continuationItems": [
                        {
                            "compactVideoRenderer": {
                                "videoId": "recVid22222",
                                "title": { "simpleText": "Recommended Two" }
                            }
                        },
                        {
                            "continuationItemRenderer": {
                                "continuationEndpoint": {
                                    "continuationCommand": { "token": "RECS_CONT_PAGE3" }
                                }
                            }
                        }
                    ]
                }
            }]
        });

        let (videos, cont) = parse_recommendations_payload(&payload, "currentVid0", true);
        assert_eq!(videos.len(), 1);
        assert_eq!(videos[0].id, "recVid22222");
        assert_eq!(cont.as_deref(), Some("RECS_CONT_PAGE3"));
    }

    #[test]
    fn parses_recommendations_continuation_from_show_more_button() {
        let payload = json!({
            "contents": {
                "twoColumnWatchNextResults": {
                    "secondaryResults": {
                        "secondaryResults": {
                            "results": [
                                {
                                    "compactVideoRenderer": {
                                        "videoId": "recVid33333",
                                        "title": { "simpleText": "Recommended Three" }
                                    }
                                },
                                {
                                    "continuationItemRenderer": {
                                        "button": {
                                            "buttonRenderer": {
                                                "command": {
                                                    "continuationCommand": { "token": "RECS_BTN_CONT" }
                                                }
                                            }
                                        }
                                    }
                                }
                            ]
                        }
                    }
                }
            }
        });

        let (videos, cont) = parse_recommendations_payload(&payload, "currentVid0", false);
        assert_eq!(videos.len(), 1);
        assert_eq!(videos[0].id, "recVid33333");
        assert_eq!(cont.as_deref(), Some("RECS_BTN_CONT"));
    }
}
