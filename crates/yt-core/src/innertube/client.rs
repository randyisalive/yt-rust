use std::time::Duration;

use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tracing::{debug, info};

use crate::auth::session::GoogleSession;
use crate::auth::signer::{build_auth_headers, YOUTUBE_ORIGIN, YOUTUBE_WEB_CLIENT_VERSION};
use crate::bandwidth::BandwidthTracker;
use crate::error::{CoreError, Result};
use crate::innertube::local_rank::{
    filter_and_rank_continuation, rank_local_candidates, select_subscription_sample,
    CandidateSource, LocalFeedSignals,
};
use crate::innertube::parser::parse_browse_feed;
use crate::models::{Channel, VideoSummary};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPage {
    pub videos: Vec<VideoSummary>,
    pub continuation: Option<String>,
    pub fetched_at: i64,
}

/// High-throughput HTTP/2 InnerTube client sharing a pooled `reqwest::Client`.
#[derive(Clone)]
pub struct InnerTubeClient {
    http: Client,
    bandwidth: Option<BandwidthTracker>,
}

impl Default for InnerTubeClient {
    fn default() -> Self {
        Self::new()
    }
}

impl InnerTubeClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .pool_max_idle_per_host(12)
            .tcp_keepalive(Duration::from_secs(45))
            .timeout(Duration::from_secs(15))
            .gzip(true)
            .brotli(true)
            .build()
            .expect("failed to build InnerTube HTTP/2 client");

        Self {
            http,
            bandwidth: None,
        }
    }

    pub fn from_client(http: Client) -> Self {
        Self {
            http,
            bandwidth: None,
        }
    }

    pub fn with_bandwidth(mut self, tracker: BandwidthTracker) -> Self {
        self.bandwidth = Some(tracker);
        self
    }

    pub fn http_client(&self) -> &Client {
        &self.http
    }

    /// Pre-warms DNS + TLS + HTTP/2 connection to `www.youtube.com` on process startup.
    pub async fn prewarm(&self) {
        let url = format!("{YOUTUBE_ORIGIN}/generate_204");
        match self.http.get(&url).timeout(Duration::from_secs(5)).send().await {
            Ok(resp) => debug!(status = %resp.status(), "Pre-warmed YouTube TLS/HTTP2 connection"),
            Err(err) => debug!(error = %err, "YouTube pre-warm skipped"),
        }
    }

    /// Fetches personalized Home feed (`FEwhat_to_watch`) or next continuation page.
    /// Accepts `None` for unauthenticated / Local Account browsing.
    pub async fn fetch_home(
        &self,
        session: Option<&GoogleSession>,
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        let payload = self.browse(session, "FEwhat_to_watch", continuation).await?;
        let (videos, next_continuation) = parse_browse_feed(&payload);
        let fetched_at = Utc::now().timestamp();

        if videos.is_empty() {
            let mut keys = Vec::new();
            collect_sample_renderer_keys(&payload, &mut keys, 0);
            tracing::warn!(sample_keys = ?keys, "Home browse parsed 0 videos");
        }

        info!(
            count = videos.len(),
            has_more = next_continuation.is_some(),
            is_continuation = continuation.is_some(),
            authenticated = session.is_some(),
            "Fetched Home feed"
        );

        Ok(FeedPage {
            videos,
            continuation: next_continuation,
            fetched_at,
        })
    }

    /// Builds a personalized Home ("For You") feed for a Local Account without Google cookies.
    /// Delegates to `fetch_local_home_feed_ranked` using the provided seed video IDs.
    pub async fn fetch_local_home_feed(
        &self,
        subscribed_channels: &[Channel],
        seed_video_ids: &[String],
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        let mut signals = LocalFeedSignals::default();
        signals.seed_video_ids = seed_video_ids.iter().take(4).cloned().collect();
        for ch in subscribed_channels {
            signals.subscribed_channel_ids.insert(ch.id.clone());
            signals.channel_affinity.entry(ch.id.clone()).or_insert(1.0);
        }
        self.fetch_local_home_feed_ranked(subscribed_channels, &signals, continuation)
            .await
    }

    /// Builds a scored, diversified, and personalized Home ("For You") feed for a Local Account:
    /// - Samples up to 6 subscribed channels (live/new-content + affinity + 2 hourly rotating exploration slots)
    /// - Fetches related videos from all up to 4 clean watch/like/save seed videos
    /// - Pulls public discovery backfill (`FEwhat_to_watch` -> `FEtrending` -> search) for infinite scroll
    /// - Suppresses disliked, muted-topic, and AI-flagged items before ranking
    /// - Scores candidates by source prior, multi-source consensus, channel affinity, keyword match,
    ///   recency decay, watch state, and format, then runs a greedy channel-diversity re-ranking pass.
    pub async fn fetch_local_home_feed_ranked(
        &self,
        subscribed_channels: &[Channel],
        signals: &LocalFeedSignals,
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        if let Some(token) = continuation {
            let mut page = if let Some(raw) = token.strip_prefix("local:search:") {
                let mut p = self.search(None, "", None, Some(raw)).await?;
                p.continuation = p.continuation.map(|c| format!("local:search:{c}"));
                p
            } else {
                let raw = token.strip_prefix("local:browse:").unwrap_or(token);
                let payload = self.browse(None, "FEwhat_to_watch", Some(raw)).await?;
                let (videos, next_cont) = parse_browse_feed(&payload);
                FeedPage {
                    videos,
                    continuation: next_cont.map(|c| format!("local:browse:{c}")),
                    fetched_at: Utc::now().timestamp(),
                }
            };
            page.videos = filter_and_rank_continuation(page.videos, signals);
            return Ok(page);
        }

        let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(6));
        let now_secs = Utc::now().timestamp().max(0) as u64;
        let rotation_bucket = now_secs / 3600;

        // 1. Sample up to 6 subscribed channels (avoiding alphabetical bias) and fetch latest uploads.
        let sampled_subs = select_subscription_sample(subscribed_channels, signals, 6, rotation_bucket);
        let mut sub_handles = Vec::new();
        for ch in sampled_subs {
            let client = self.clone();
            let permit_sem = sem.clone();
            sub_handles.push(tokio::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return Vec::new();
                };
                match client.fetch_channel(None, &ch.id, "videos", None).await {
                    Ok(page) => page
                        .videos
                        .into_iter()
                        .take(8)
                        .map(|mut v| {
                            v.channel_id.get_or_insert_with(|| ch.id.clone());
                            v.channel_title.get_or_insert_with(|| ch.title.clone());
                            if v.channel_avatar_url.is_none() {
                                v.channel_avatar_url = ch.avatar_url.clone();
                            }
                            v
                        })
                        .collect(),
                    Err(_) => Vec::new(),
                }
            }));
        }

        // 2. Fetch recommendations from all up to 4 recent local watch/like/save seed videos.
        let mut rec_handles = Vec::new();
        for (seed_idx, seed) in signals.seed_video_ids.iter().take(4).cloned().enumerate() {
            let client = self.clone();
            let permit_sem = sem.clone();
            rec_handles.push(tokio::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return (seed_idx, Vec::new());
                };
                let vids = client
                    .fetch_recommendations(None, &seed, None)
                    .await
                    .map(|p| p.videos)
                    .unwrap_or_default();
                (seed_idx, vids)
            }));
        }

        let mut candidates: Vec<(VideoSummary, CandidateSource)> = Vec::new();
        for h in sub_handles {
            if let Ok(list) = h.await {
                for v in list {
                    candidates.push((v, CandidateSource::Subscription));
                }
            }
        }
        for h in rec_handles {
            if let Ok((seed_idx, list)) = h.await {
                for v in list {
                    candidates.push((v, CandidateSource::SeedRelated(seed_idx)));
                }
            }
        }

        // 3. Always fetch a discovery page to blend fresh broader topics & supply infinite-scroll continuation.
        let mut next_continuation: Option<String> = None;
        let mut disc_videos = Vec::new();
        if let Ok(home_page) = self.fetch_home(None, None).await {
            if !home_page.videos.is_empty() {
                disc_videos = home_page.videos;
                next_continuation = home_page
                    .continuation
                    .map(|c| format!("local:browse:{c}"));
            }
        }
        if disc_videos.is_empty() {
            if let Ok(payload) = self.browse(None, "FEtrending", None).await {
                let (vids, cont) = parse_browse_feed(&payload);
                if !vids.is_empty() {
                    disc_videos = vids;
                    next_continuation = cont.map(|c| format!("local:browse:{c}"));
                }
            }
        }
        if disc_videos.is_empty() {
            if let Ok(search_page) = self.search(None, "popular videos", None, None).await {
                disc_videos = search_page.videos;
                next_continuation = search_page
                    .continuation
                    .map(|c| format!("local:search:{c}"));
            }
        }
        for v in disc_videos {
            candidates.push((v, CandidateSource::Discovery));
        }

        let ranked = rank_local_candidates(candidates, signals);

        info!(
            count = ranked.len(),
            subs = subscribed_channels.len(),
            seeds = signals.seed_video_ids.len(),
            affinity_channels = signals.channel_affinity.len(),
            keywords = signals.keyword_weights.len(),
            muted = signals.muted_topics.len(),
            has_more = next_continuation.is_some(),
            "Built ranked Local Account Home feed"
        );

        Ok(FeedPage {
            videos: ranked,
            continuation: next_continuation,
            fetched_at: Utc::now().timestamp(),
        })
    }

    /// Aggregates latest uploads across locally subscribed channels concurrently (round-robin interleaved).
    pub async fn fetch_local_subscriptions_feed(
        &self,
        subscribed_channels: &[Channel],
    ) -> Result<FeedPage> {
        if subscribed_channels.is_empty() {
            return Ok(FeedPage {
                videos: Vec::new(),
                continuation: None,
                fetched_at: Utc::now().timestamp(),
            });
        }

        let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(6));
        let mut handles = Vec::new();
        for ch in subscribed_channels.iter().take(16).cloned() {
            let client = self.clone();
            let permit_sem = sem.clone();
            handles.push(tokio::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return Vec::new();
                };
                match client.fetch_channel(None, &ch.id, "videos", None).await {
                    Ok(page) => {
                        let title = page.channel.title.clone();
                        let avatar = page.channel.avatar_url.clone().or(ch.avatar_url.clone());
                        page.videos
                            .into_iter()
                            .take(10)
                            .map(|mut v| {
                                v.channel_id.get_or_insert_with(|| ch.id.clone());
                                v.channel_title.get_or_insert_with(|| {
                                    if !title.is_empty() {
                                        title.clone()
                                    } else {
                                        ch.title.clone()
                                    }
                                });
                                if v.channel_avatar_url.is_none() {
                                    v.channel_avatar_url = avatar.clone();
                                }
                                v
                            })
                            .collect()
                    }
                    Err(_) => Vec::new(),
                }
            }));
        }

        let mut lists = Vec::new();
        for h in handles {
            if let Ok(list) = h.await {
                if !list.is_empty() {
                    lists.push(list);
                }
            }
        }

        let mut seen = std::collections::HashSet::new();
        let mut videos = Vec::new();
        let max_len = lists.iter().map(|l| l.len()).max().unwrap_or(0);
        for i in 0..max_len {
            for list in &lists {
                if let Some(v) = list.get(i) {
                    if !v.id.is_empty() && seen.insert(v.id.clone()) {
                        videos.push(v.clone());
                    }
                }
            }
        }

        info!(
            channels = subscribed_channels.len(),
            count = videos.len(),
            "Fetched Local Account Subscriptions feed"
        );

        Ok(FeedPage {
            videos,
            continuation: None,
            fetched_at: Utc::now().timestamp(),
        })
    }

    /// Generic `/youtubei/v1/browse` helper reused by Subscriptions, History, Channels & Local discovery.
    pub async fn browse(
        &self,
        session: Option<&GoogleSession>,
        browse_id: &str,
        continuation: Option<&str>,
    ) -> Result<Value> {
        self.browse_with_params(session, browse_id, None, continuation)
            .await
    }

    pub async fn browse_with_params(
        &self,
        session: Option<&GoogleSession>,
        browse_id: &str,
        params: Option<&str>,
        continuation: Option<&str>,
    ) -> Result<Value> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/browse?prettyPrint=false");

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
            body["browseId"] = json!(browse_id);
            if let Some(p) = params {
                body["params"] = json!(p);
            }
        }

        let body_bytes = serde_json::to_vec(&body)
            .map_err(|e| CoreError::Internal(format!("Serialize browse JSON: {e}")))?;
        let tx_len = body_bytes.len() as u64;

        let mut req = self
            .http
            .post(&url)
            .header("Content-Type", "application/json")
            .body(body_bytes);

        if let Some(sess) = session {
            req = req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
        } else {
            req = req
                .header("Origin", YOUTUBE_ORIGIN)
                .header("Referer", format!("{YOUTUBE_ORIGIN}/"))
                .header("X-YouTube-Client-Name", "1")
                .header("X-YouTube-Client-Version", YOUTUBE_WEB_CLIENT_VERSION)
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                );
        }

        let response = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("InnerTube browse request failed: {e}")))?;

        if !response.status().is_success() {
            if let Some(ref bw) = self.bandwidth {
                bw.record_upstream(0, tx_len);
            }
            return Err(CoreError::Internal(format!(
                "YouTube browse returned HTTP {}",
                response.status()
            )));
        }

        let resp_bytes = response
            .bytes()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid browse body: {e}")))?;

        if let Some(ref bw) = self.bandwidth {
            bw.record_upstream(resp_bytes.len() as u64, tx_len);
        }

        serde_json::from_slice::<Value>(&resp_bytes)
            .map_err(|e| CoreError::Internal(format!("Invalid browse JSON: {e}")))
    }
}

pub(crate) fn collect_sample_renderer_keys(
    node: &Value,
    out: &mut Vec<String>,
    depth: usize,
) {
    if depth > 12 || out.len() >= 25 {
        return;
    }
    match node {
        Value::Object(map) => {
            for (k, v) in map {
                if (k.ends_with("Renderer") || k.ends_with("ViewModel"))
                    && !out.contains(k)
                    && out.len() < 25
                {
                    out.push(k.clone());
                }
                collect_sample_renderer_keys(v, out, depth + 1);
            }
        }
        Value::Array(arr) => {
            for item in arr.iter().take(5) {
                collect_sample_renderer_keys(item, out, depth + 1);
            }
        }
        _ => {}
    }
}
