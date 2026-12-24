use serde::{Deserialize, Serialize};

use crate::auth::signer::YOUTUBE_WEB_CLIENT_VERSION;

/// Dynamic InnerTube client context allowing version overrides without recompiling.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientConfig {
    pub web_client_version: String,
    pub hl: String,
    pub gl: String,
}

impl Default for ClientConfig {
    fn default() -> Self {
        Self {
            web_client_version: YOUTUBE_WEB_CLIENT_VERSION.to_string(),
            hl: "en".to_string(),
            gl: "US".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: Option<String>,
    pub release_notes: Option<String>,
}

/// Simple SemVer comparison (`X.Y.Z`) returning true if `latest` is strictly newer than `current`.
pub fn is_newer_semver(current: &str, latest: &str) -> bool {
    let parse = |s: &str| -> (u32, u32, u32) {
        let clean = s.trim().trim_start_matches('v').split('-').next().unwrap_or("0.0.0");
        let mut parts = clean.split('.').map(|p| p.parse::<u32>().unwrap_or(0));
        (
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
        )
    };
    parse(latest) > parse(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions() {
        assert!(is_newer_semver("0.9.0", "v0.9.1"));
        assert!(is_newer_semver("0.9.9", "1.0.0"));
        assert!(!is_newer_semver("1.0.0", "v1.0.0"));
        assert!(!is_newer_semver("1.0.0", "0.9.5"));
    }
}
