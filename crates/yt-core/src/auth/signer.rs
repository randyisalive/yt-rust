use chrono::Utc;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE, COOKIE, ORIGIN, REFERER, USER_AGENT};
use sha1::{Digest, Sha1};

use crate::auth::session::GoogleSession;

pub const YOUTUBE_ORIGIN: &str = "https://www.youtube.com";
pub const YOUTUBE_WEB_CLIENT_NAME: &str = "1";
pub const YOUTUBE_WEB_CLIENT_VERSION: &str = "2.20250115.01.00";
pub const DEFAULT_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Generates YouTube's `SAPISIDHASH` authorization token:
/// `SAPISIDHASH <unix_ts>_<lowercase_hex(sha1("<unix_ts> <SAPISID> <origin>"))>`
pub fn sapisidhash(sapisid: &str, origin: &str, timestamp_secs: i64) -> String {
    let payload = format!("{timestamp_secs} {sapisid} {origin}");
    let mut hasher = Sha1::new();
    hasher.update(payload.as_bytes());
    let digest = hex::encode(hasher.finalize());
    format!("SAPISIDHASH {timestamp_secs}_{digest}")
}

/// Builds authenticated headers for first-party YouTube InnerTube requests.
pub fn build_auth_headers(session: &GoogleSession, origin: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    let ts = Utc::now().timestamp();
    let auth_value = sapisidhash(&session.sapisid, origin, ts);

    if let Ok(val) = HeaderValue::from_str(&auth_value) {
        headers.insert(AUTHORIZATION, val);
    }
    if let Ok(val) = HeaderValue::from_str(&session.cookie_header()) {
        headers.insert(COOKIE, val);
    }
    if let Ok(val) = HeaderValue::from_str(origin) {
        headers.insert(ORIGIN, val.clone());
        headers.insert("X-Origin", val.clone());
        headers.insert(REFERER, HeaderValue::from_str(&format!("{origin}/")).unwrap_or(val));
    }

    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(USER_AGENT, HeaderValue::from_static(DEFAULT_USER_AGENT));
    headers.insert(
        "X-Youtube-Client-Name",
        HeaderValue::from_static(YOUTUBE_WEB_CLIENT_NAME),
    );
    headers.insert(
        "X-Youtube-Client-Version",
        HeaderValue::from_static(YOUTUBE_WEB_CLIENT_VERSION),
    );

    headers
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_deterministic_sapisidhash() {
        let token = sapisidhash("test_sapisid", YOUTUBE_ORIGIN, 1_700_000_000);
        assert!(token.starts_with("SAPISIDHASH 1700000000_"));
        let hex_part = token.split('_').nth(1).expect("hex digest");
        assert_eq!(hex_part.len(), 40);
        assert!(hex_part.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
    }
}
