use std::time::Duration;

use chrono::Utc;
use reqwest::Client;
use serde_json::{json, Value};
use tracing::{debug, info};

use crate::auth::session::GoogleSession;
use crate::auth::signer::{build_auth_headers, YOUTUBE_ORIGIN, YOUTUBE_WEB_CLIENT_VERSION};
use crate::error::{CoreError, Result};
use crate::models::Account;

/// Authenticated HTTP/2 client for Google account identity and YouTube Premium detection.
#[derive(Clone)]
pub struct AuthClient {
    http: Client,
}

impl Default for AuthClient {
    fn default() -> Self {
        Self::new()
    }
}

impl AuthClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .pool_max_idle_per_host(32)
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_nodelay(true)
            .tcp_keepalive(Duration::from_secs(30))
            .http2_adaptive_window(true)
            .http2_keep_alive_interval(Duration::from_secs(20))
            .http2_keep_alive_while_idle(true)
            .timeout(Duration::from_secs(15))
            .gzip(true)
            .brotli(true)
            .build()
            .expect("failed to build reqwest HTTP/2 client");

        Self { http }
    }

    pub fn inner_client(&self) -> &Client {
        &self.http
    }

    /// Calls `/youtubei/v1/account/account_menu` with the user's authenticated session
    /// to retrieve display name, channel handle, avatar, and YouTube Premium membership state.
    pub async fn fetch_account_profile(&self, session: &GoogleSession) -> Result<Account> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/account/account_menu?prettyPrint=false");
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
        let response = self
            .http
            .post(&url)
            .headers(headers)
            .json(&body)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Account menu request failed: {e}")))?;

        if !response.status().is_success() {
            return Err(CoreError::Internal(format!(
                "YouTube returned HTTP {} for account_menu",
                response.status()
            )));
        }

        let payload: Value = response
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid account_menu JSON: {e}")))?;

        let mut account = parse_account_menu(&payload)?;

        // Double-check Premium status via YouTube Home masthead/logo if account_menu didn't explicitly mark it.
        if !account.is_premium {
            if let Ok(home_premium) = self.detect_premium_from_home(session).await {
                account.is_premium = home_premium;
            }
        }

        info!(
            account_id = %account.id,
            display_name = %account.display_name,
            is_premium = account.is_premium,
            "Loaded Google account profile"
        );

        Ok(account)
    }

    /// Checks whether the authenticated YouTube Home page renders the Premium topbar logo or entitlement marker.
    async fn detect_premium_from_home(&self, session: &GoogleSession) -> Result<bool> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/browse?prettyPrint=false");
        let body = json!({
            "browseId": "FEwhat_to_watch",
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
        let response = self
            .http
            .post(&url)
            .headers(headers)
            .json(&body)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Home browse check failed: {e}")))?;

        if !response.status().is_success() {
            return Ok(false);
        }

        let raw = response
            .text()
            .await
            .map_err(|e| CoreError::Internal(format!("Failed reading browse body: {e}")))?;

        let is_premium = detect_premium_markers(&raw);
        debug!(is_premium, "Checked Premium markers on home browse response");
        Ok(is_premium)
    }
}

/// Parses account identity and Premium flags out of `/youtubei/v1/account/account_menu`.
pub fn parse_account_menu(payload: &Value) -> Result<Account> {
    let header = payload
        .pointer("/actions/0/openPopupAction/popup/multiPageMenuRenderer/header/activeAccountHeaderRenderer")
        .ok_or(CoreError::AuthRequired)?;

    let display_name = extract_text(header.get("accountName"))
        .unwrap_or_else(|| "Google Account".to_string());
    let handle = extract_text(header.get("channelHandle"))
        .or_else(|| extract_text(header.get("email")));
    let avatar_url = header
        .pointer("/accountPhoto/thumbnails")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.last())
        .and_then(|t| t.get("url"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string());

    // Derive a stable local ID from handle or display name (no email exposed unless needed).
    let id = handle
        .clone()
        .unwrap_or_else(|| format!("yt-{}", display_name.to_lowercase().replace(' ', "-")));

    let raw_str = payload.to_string();
    let is_premium = detect_premium_markers(&raw_str);

    Ok(Account {
        id,
        display_name,
        handle,
        avatar_url,
        is_premium,
        is_local: false,
        updated_at: Utc::now().timestamp(),
    })
}

fn extract_text(val: Option<&Value>) -> Option<String> {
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

/// Checks known InnerTube markers indicating an active YouTube Premium membership.
pub fn detect_premium_markers(raw_json: &str) -> bool {
    let lower = raw_json.to_ascii_lowercase();
    // Positive indicators emitted in authenticated InnerTube responses for Premium accounts:
    raw_json.contains("\"YOUTUBE_PREMIUM_LOGO\"")
        || raw_json.contains("\"RED_LOGO\"")
        || raw_json.contains("\"iconType\":\"YOUTUBE_PREMIUM\"")
        || lower.contains("youtube premium logo")
        || raw_json.contains("\"premiumStatus\":\"ACTIVE\"")
        || raw_json.contains("\"hasPremium\":true")
        || raw_json.contains("\"tooltip\":\"YouTube Premium\"")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_account_menu_and_premium_flag() {
        let sample = json!({
            "actions": [{
                "openPopupAction": {
                    "popup": {
                        "multiPageMenuRenderer": {
                            "header": {
                                "activeAccountHeaderRenderer": {
                                    "accountName": { "simpleText": "Alex Rivera" },
                                    "channelHandle": { "simpleText": "@alexrivera" },
                                    "accountPhoto": {
                                        "thumbnails": [
                                            { "url": "https://yt3.ggpht.com/s48.jpg" },
                                            { "url": "https://yt3.ggpht.com/s176.jpg" }
                                        ]
                                    }
                                }
                            },
                            "sections": [
                                { "compactLinkRenderer": { "icon": { "iconType": "YOUTUBE_PREMIUM_LOGO" } } }
                            ]
                        }
                    }
                }
            }]
        });

        let account = parse_account_menu(&sample).expect("parsed account");
        assert_eq!(account.display_name, "Alex Rivera");
        assert_eq!(account.handle.as_deref(), Some("@alexrivera"));
        assert_eq!(account.avatar_url.as_deref(), Some("https://yt3.ggpht.com/s176.jpg"));
        assert!(account.is_premium);
    }

    #[test]
    fn detects_missing_auth_header() {
        let empty = json!({});
        assert!(matches!(parse_account_menu(&empty), Err(CoreError::AuthRequired)));
    }
}
