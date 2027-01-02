use std::collections::BTreeMap;
use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tracing::info;

/// Ephemeral YouTube/Google session cookies held strictly in memory for one-time
/// data imports. Never persisted to disk or OS Keychain, and wiped automatically on drop.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoogleSession {
    pub sapisid: String,
    pub cookies: BTreeMap<String, String>,
    pub created_at: i64,
}

impl GoogleSession {
    /// Constructs an in-memory session from cookie name/value pairs captured from an
    /// isolated import flow. Returns `None` if mandatory authenticated YouTube cookies are missing.
    pub fn from_cookie_pairs(pairs: impl IntoIterator<Item = (String, String)>) -> Option<Self> {
        let mut cookies = BTreeMap::new();
        for (k, v) in pairs {
            let key = k.trim();
            let val = v.trim();
            if !key.is_empty() && !val.is_empty() {
                cookies.insert(key.to_string(), val.to_string());
            }
        }

        let sapisid = cookies
            .get("SAPISID")
            .or_else(|| cookies.get("__Secure-3PAPISID"))
            .or_else(|| cookies.get("__Secure-1PAPISID"))
            .cloned()?;

        let has_sid = cookies.contains_key("SID")
            || cookies.contains_key("__Secure-1PSID")
            || cookies.contains_key("__Secure-3PSID")
            || cookies.contains_key("SSID")
            || cookies.contains_key("HSID")
            || cookies.contains_key("APISID")
            || cookies.contains_key("LOGIN_INFO");

        if !has_sid {
            return None;
        }

        Some(Self {
            sapisid,
            cookies,
            created_at: Utc::now().timestamp(),
        })
    }

    pub fn cookie_header(&self) -> String {
        self.cookies
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("; ")
    }

    pub fn has_required_tokens(&self) -> bool {
        !self.sapisid.is_empty() && !self.cookies.is_empty()
    }

    /// Explicitly clears all cookie material from memory.
    pub fn wipe(&mut self) {
        self.sapisid.clear();
        for val in self.cookies.values_mut() {
            val.clear();
        }
        self.cookies.clear();
    }
}

impl Drop for GoogleSession {
    fn drop(&mut self) {
        self.wipe();
    }
}

/// Deletes legacy persistent Google session files (`sessions.json`, `sessions.json.tmp`,
/// `session.json`) from `data_dir` when migrating to local-first v1.0.0.
pub fn purge_legacy_session_files(data_dir: &Path) {
    for name in ["sessions.json", "sessions.json.tmp", "session.json", "session.json.tmp"] {
        let path = data_dir.join(name);
        if path.exists() {
            match std::fs::remove_file(&path) {
                Ok(()) => info!(path = %path.display(), "Purged legacy persistent Google session file"),
                Err(err) => tracing::warn!(path = %path.display(), error = %err, "Failed to purge legacy session file"),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_required_cookies() {
        let missing = GoogleSession::from_cookie_pairs(vec![("SID".into(), "abc".into())]);
        assert!(missing.is_none());

        let valid = GoogleSession::from_cookie_pairs(vec![
            ("SAPISID".into(), "sap123".into()),
            ("SID".into(), "sid456".into()),
            ("HSID".into(), "hsid789".into()),
        ])
        .expect("valid session");
        assert_eq!(valid.sapisid, "sap123");
        assert!(valid.cookie_header().contains("SAPISID=sap123"));
        assert!(valid.has_required_tokens());
    }

    #[test]
    fn wipe_clears_all_cookie_material() {
        let mut session = GoogleSession::from_cookie_pairs(vec![
            ("SAPISID".into(), "sap_secret".into()),
            ("SID".into(), "sid_secret".into()),
        ])
        .unwrap();
        assert!(session.has_required_tokens());
        session.wipe();
        assert!(!session.has_required_tokens());
        assert!(session.sapisid.is_empty());
        assert!(session.cookies.is_empty());
    }

    #[test]
    fn purge_legacy_session_files_removes_vault_files() {
        let dir = std::env::temp_dir().join(format!(
            "yt-rust-purge-test-{}",
            Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["sessions.json", "sessions.json.tmp", "session.json"] {
            std::fs::write(dir.join(name), "{}").unwrap();
        }
        std::fs::write(dir.join("keep.txt"), "keep").unwrap();

        purge_legacy_session_files(&dir);

        assert!(!dir.join("sessions.json").exists());
        assert!(!dir.join("sessions.json.tmp").exists());
        assert!(!dir.join("session.json").exists());
        assert!(dir.join("keep.txt").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
