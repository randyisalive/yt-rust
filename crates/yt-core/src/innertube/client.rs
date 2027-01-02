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
    filter_and_rank_continuation, rank_local_candidates_full, select_subscription_sample,
    CandidateSource, LocalFeedSignals, RankedFeedPool,
};
use crate::innertube::parser::parse_browse_feed;
use crate::models::{Channel, TopicChip, VideoSummary};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPage {
    pub videos: Vec<VideoSummary>,
    pub continuation: Option<String>,
    #[serde(default)]
    pub topic_chips: Vec<TopicChip>,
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

    /// Fetches Home feed (`FEwhat_to_watch`) or next continuation page.
    /// Runtime always passes `None` (no Google cookies).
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
            topic_chips: Vec::new(),
            fetched_at,
        })
    }

    /// Builds a personalized Home ("For You") feed for a Local Account without Google cookies.
    pub async fn fetch_local_home_feed(
        &self,
        subscribed_channels: &[Channel],
        seed_video_ids: &[String],
        continuation: Option<&str>,
    ) -> Result<FeedPage> {
        let mut signals = LocalFeedSignals::default();
        signals.seed_video_ids = seed_video_ids.iter().take(4).cloned().collect();
        signals.session_seed_ids = signals.seed_video_ids.clone();
        for ch in subscribed_channels {
            signals.subscribed_channel_ids.insert(ch.id.clone());
            signals.channel_affinity.entry(ch.id.clone()).or_insert(1.0);
        }
        self.fetch_local_home_feed_ranked(subscribed_channels, &signals, continuation)
            .await
    }

    /// Convenience wrapper over `fetch_local_home_pool` returning a single `FeedPage`.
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
                    topic_chips: Vec::new(),
                    fetched_at: Utc::now().timestamp(),
                }
            };
            page.videos = filter_and_rank_continuation(page.videos, signals);
            return Ok(page);
        }

        let now_secs = Utc::now().timestamp();
        let pool = self
            .fetch_local_home_pool(subscribed_channels, &[], signals, (now_secs.max(0) as u64) / 3600)
            .await?;

        Ok(FeedPage {
            videos: pool.videos,
            continuation: None,
            topic_chips: pool.topic_chips,
            fetched_at: now_secs,
        })
    }

    /// Stage 1 + 2 + 3 YouTube.com-style local "For You" candidate retrieval & ranking engine:
    /// 1) Stratified co-visitation graph walk (`/youtubei/v1/next` across up to 8 session + cluster seeds)
    /// 2) Indexed subscription upload pool (up to 8 sampled live/affinity/rotating subs + cached uploads)
    /// 3) Synthesized topic-cluster search discovery (up to 3 targeted queries for "New to you")
    /// 4) Continue Watching & saved intent recall (`want_to_watch` / `WL` / unfinished watches)
    /// 5) Controlled serendipity discovery (`FEwhat_to_watch` -> `FEtrending` fallback)
    pub async fn fetch_local_home_pool(
        &self,
        subscribed_channels: &[Channel],
        cached_sub_uploads: &[VideoSummary],
        signals: &LocalFeedSignals,
        refresh_nonce: u64,
    ) -> Result<RankedFeedPool> {
        let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
        let now_secs = Utc::now().timestamp();
        let rotation_bucket = ((now_secs.max(0) as u64) / 3600).wrapping_add(refresh_nonce);

        // Source 1: Stratified `/next` seeds (up to 3 session + up to 5 cluster-diverse = 8 max).
        let mut seed_specs: Vec<(String, CandidateSource)> = Vec::new();
        let mut seen_seeds = std::collections::HashSet::new();
        for (idx, vid) in signals.session_seed_ids.iter().take(3).enumerate() {
            if seen_seeds.insert(vid.clone()) {
                seed_specs.push((vid.clone(), CandidateSource::SessionSeed(idx)));
            }
        }
        for (idx, (vid, cluster_label)) in signals.cluster_seed_ids.iter().take(5).enumerate() {
            if seed_specs.len() >= 8 {
                break;
            }
            if seen_seeds.insert(vid.clone()) {
                seed_specs.push((
                    vid.clone(),
                    CandidateSource::ClusterSeed(idx, cluster_label.clone()),
                ));
            }
        }
        if seed_specs.is_empty() {
            for (idx, vid) in signals.seed_video_ids.iter().take(4).enumerate() {
                if seen_seeds.insert(vid.clone()) {
                    seed_specs.push((vid.clone(), CandidateSource::ClusterSeed(idx, String::new())));
                }
            }
        }

        let mut rec_handles = Vec::new();
        for (seed, source) in seed_specs {
            let client = self.clone();
            let permit_sem = sem.clone();
            rec_handles.push(tokio::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return (source, Vec::new());
                };
                let vids = client
                    .fetch_recommendations(None, &seed, None)
                    .await
                    .map(|p| p.videos)
                    .unwrap_or_default();
                (source, vids)
            }));
        }

        // Source 2: Expanded subscription sample (up to 8 channels, 8 videos each).
        let sampled_subs =
            select_subscription_sample(subscribed_channels, signals, 8, rotation_bucket);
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

        // Source 3: Synthesized topic-cluster search discovery (up to 3 targeted queries).
        let discovery_queries = signals.discovery_queries(3, rotation_bucket);
        let mut search_handles = Vec::new();
        for (label, query) in discovery_queries {
            let client = self.clone();
            let permit_sem = sem.clone();
            search_handles.push(tokio::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return (label, Vec::new());
                };
                let vids = client
                    .search(None, &query, None, None)
                    .await
                    .map(|p| p.videos.into_iter().take(18).collect())
                    .unwrap_or_default();
                (label, vids)
            }));
        }

        // Source 5: Serendipity discovery (`FEwhat_to_watch` -> `FEtrending` -> fallback search).
        let serendipity_client = self.clone();
        let serendipity_sem = sem.clone();
        let serendipity_handle = tokio::spawn(async move {
            let Ok(_permit) = serendipity_sem.acquire_owned().await else {
                return Vec::new();
            };
            if let Ok(home_page) = serendipity_client.fetch_home(None, None).await {
                if !home_page.videos.is_empty() {
                    return home_page.videos;
                }
            }
            if let Ok(payload) = serendipity_client.browse(None, "FEtrending", None).await {
                let (vids, _) = parse_browse_feed(&payload);
                if !vids.is_empty() {
                    return vids;
                }
            }
            serendipity_client
                .search(None, "popular videos", None, None)
                .await
                .map(|p| p.videos)
                .unwrap_or_default()
        });

        let mut candidates: Vec<(VideoSummary, CandidateSource)> = Vec::with_capacity(320);

        // Source 4: Continue Watching & saved intent recall.
        for v in &signals.saved_intent_videos {
            candidates.push((v.clone(), CandidateSource::ContinueOrSaved));
        }
        for v in cached_sub_uploads {
            candidates.push((v.clone(), CandidateSource::Subscription));
        }

        for h in rec_handles {
            if let Ok((source, list)) = h.await {
                for v in list {
                    candidates.push((v, source.clone()));
                }
            }
        }
        for h in sub_handles {
            if let Ok(list) = h.await {
                for v in list {
                    candidates.push((v, CandidateSource::Subscription));
                }
            }
        }
        for h in search_handles {
            if let Ok((label, list)) = h.await {
                let src = CandidateSource::TopicDiscovery(label);
                for v in list {
                    candidates.push((v, src.clone()));
                }
            }
        }
        if let Ok(serendipity) = serendipity_handle.await {
            for v in serendipity {
                candidates.push((v, CandidateSource::Serendipity));
            }
        }

        let raw_count = candidates.len();
        let pool = rank_local_candidates_full(candidates, signals, now_secs);

        info!(
            raw_candidates = raw_count,
            ranked_count = pool.videos.len(),
            topic_chips = pool.topic_chips.len(),
            subs = subscribed_channels.len(),
            session_seeds = signals.session_seed_ids.len(),
            cluster_seeds = signals.cluster_seed_ids.len(),
            clusters = signals.interest_clusters.len(),
            muted = signals.muted_topics.len(),
            blocked = signals.blocked_channel_ids.len(),
            "Built 3-stage YouTube-style Local Home FYP pool"
        );

        Ok(pool)
    }

    /// Expands an exhausted stateful FYP pool by fetching fresh cluster/search/serendipity videos
    /// while excluding already-served video IDs.
    pub async fn fetch_local_home_expansion(
        &self,
        signals: &LocalFeedSignals,
        exclude_ids: &std::collections::HashSet<String>,
        round: u64,
    ) -> Result<Vec<VideoSummary>> {
        let now_secs = Utc::now().timestamp();
        let queries = signals.discovery_queries(2, round.wrapping_add(1));
        let mut candidates: Vec<(VideoSummary, CandidateSource)> = Vec::new();

        for (label, query) in queries {
            if let Ok(page) = self.search(None, &query, None, None).await {
                let src = CandidateSource::TopicDiscovery(label);
                for v in page.videos {
                    if !exclude_ids.contains(&v.id) {
                        candidates.push((v, src.clone()));
                    }
                }
            }
        }

        if candidates.len() < 12 {
            if let Ok(home_page) = self.fetch_home(None, None).await {
                for v in home_page.videos {
                    if !exclude_ids.contains(&v.id) {
                        candidates.push((v, CandidateSource::Serendipity));
                    }
                }
            }
        }

        let ranked = rank_local_candidates_full(candidates, signals, now_secs);
        Ok(ranked.videos)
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
                topic_chips: Vec::new(),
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
            topic_chips: Vec::new(),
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
