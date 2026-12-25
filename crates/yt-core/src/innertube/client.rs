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
use crate::innertube::parser::parse_browse_feed;
use crate::models::VideoSummary;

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

    /// Fetches authenticated personalized Home feed (`FEwhat_to_watch`) or next continuation page.
    pub async fn fetch_home(
        &self,
        session: &GoogleSession,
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
            "Fetched authenticated Home feed"
        );

        Ok(FeedPage {
            videos,
            continuation: next_continuation,
            fetched_at,
        })
    }

    /// Generic authenticated `/youtubei/v1/browse` helper reused by Subscriptions, History & Channels.
    pub async fn browse(
        &self,
        session: &GoogleSession,
        browse_id: &str,
        continuation: Option<&str>,
    ) -> Result<Value> {
        self.browse_with_params(session, browse_id, None, continuation)
            .await
    }

    pub async fn browse_with_params(
        &self,
        session: &GoogleSession,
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

        let headers = build_auth_headers(session, YOUTUBE_ORIGIN);
        let response = self
            .http
            .post(&url)
            .headers(headers)
            .header("Content-Type", "application/json")
            .body(body_bytes)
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
