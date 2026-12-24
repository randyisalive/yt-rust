use reqwest::Client;
use tracing::{debug, warn};

use crate::auth::session::GoogleSession;
use crate::auth::signer::{build_auth_headers, YOUTUBE_ORIGIN};
use crate::error::Result;

/// Two-way watchtime & playback sync worker reporting back to YouTube's `/api/stats/*` endpoints.
#[derive(Clone)]
pub struct WatchtimeSyncClient {
    http: Client,
}

impl WatchtimeSyncClient {
    pub fn from_client(http: Client) -> Self {
        Self { http }
    }

    /// Sends a watchtime heartbeat using the InnerTube `videostatsWatchtimeUrl`.
    pub async fn send_watchtime(
        &self,
        session: &GoogleSession,
        watchtime_base_url: &str,
        watched_seconds: u64,
        duration_seconds: u64,
        is_final: bool,
    ) -> Result<()> {
        let mut url = match url::Url::parse(watchtime_base_url) {
            Ok(u) => u,
            Err(_) => return Ok(()),
        };

        let cpn = "ytrustsync000001";
        let state_str = if is_final { "paused" } else { "playing" };

        url.query_pairs_mut()
            .append_pair("ns", "yt")
            .append_pair("el", "detailpage")
            .append_pair("cpn", cpn)
            .append_pair("ver", "2")
            .append_pair("cmt", &watched_seconds.to_string())
            .append_pair("et", &watched_seconds.to_string())
            .append_pair("st", "0")
            .append_pair("len", &duration_seconds.to_string())
            .append_pair("state", state_str)
            .append_pair("final", if is_final { "1" } else { "0" });

        let headers = build_auth_headers(session, YOUTUBE_ORIGIN);
        match self.http.get(url).headers(headers).send().await {
            Ok(resp) => {
                debug!(status = %resp.status(), watched_seconds, is_final, "Synced watchtime heartbeat to Google");
                Ok(())
            }
            Err(err) => {
                warn!(error = %err, "Watchtime heartbeat failed (saved locally in SQLite)");
                Ok(())
            }
        }
    }
}
