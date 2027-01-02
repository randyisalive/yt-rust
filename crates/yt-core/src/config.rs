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
