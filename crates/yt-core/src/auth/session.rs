use std::collections::BTreeMap;
use std::sync::Mutex;

use chrono::Utc;
use keyring::Entry;
use serde::{Deserialize, Serialize};
use tracing::{info, warn};

use crate::error::{CoreError, Result};

const KEYRING_SERVICE: &str = "com.ytrust.desktop";
const KEYRING_ACCOUNT: &str = "google-session-v1";

/// Required YouTube/Google session cookies stored strictly inside the OS Keychain.
/// Never serialized or sent to the React frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoogleSession {
    pub sapisid: String,
    pub cookies: BTreeMap<String, String>,
    pub created_at: i64,
}

impl GoogleSession {
    /// Constructs a session from cookie name/value pairs captured from the isolated sign-in window.
    /// Returns `None` if mandatory authenticated YouTube cookies are missing.
    pub fn from_cookie_pairs(pairs: impl IntoIterator<Item = (String, String)>) -> Option<Self> {
        let mut cookies = BTreeMap::new();
        for (k, v) in pairs {
            let key = k.trim();
            let val = v.trim();
            if !key.is_empty() && !val.is_empty() {
                cookies.insert(key.to_string(), val.to_string());
            }
        }

        // Google uses SAPISID (and/or __Secure-3PAPISID / __Secure-1PAPISID) for SAPISIDHASH signing.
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

    /// Formats the Cookie HTTP header value.
    pub fn cookie_header(&self) -> String {
        self.cookies
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("; ")
    }

    /// Quick structural check without hitting the network.
    pub fn has_required_tokens(&self) -> bool {
        !self.sapisid.is_empty() && !self.cookies.is_empty()
    }
}

pub trait SessionStore: Send + Sync {
    fn save(&self, session: &GoogleSession) -> Result<()>;
    fn load(&self) -> Result<Option<GoogleSession>>;
    fn clear(&self) -> Result<()>;
}

/// Native OS Keychain storage (macOS Keychain / Windows Credential Manager / Linux Secret Service).
pub struct KeyringSessionStore {
    service: String,
    account: String,
}

impl Default for KeyringSessionStore {
    fn default() -> Self {
        Self {
            service: KEYRING_SERVICE.to_string(),
            account: KEYRING_ACCOUNT.to_string(),
        }
    }
}

impl KeyringSessionStore {
    pub fn new(service: impl Into<String>, account: impl Into<String>) -> Self {
        Self {
            service: service.into(),
            account: account.into(),
        }
    }

    fn entry(&self) -> Result<Entry> {
        Entry::new(&self.service, &self.account)
            .map_err(|e| CoreError::Internal(format!("Keychain entry error: {e}")))
    }
}

impl SessionStore for KeyringSessionStore {
    fn save(&self, session: &GoogleSession) -> Result<()> {
        let json = serde_json::to_string(session)?;
        self.entry()?
            .set_password(&json)
            .map_err(|e| CoreError::Internal(format!("Failed to save session to Keychain: {e}")))?;
        info!("Google session saved securely to OS Keychain");
        Ok(())
    }

    fn load(&self) -> Result<Option<GoogleSession>> {
        let entry = self.entry()?;
        match entry.get_password() {
            Ok(raw) => {
                let session: GoogleSession = serde_json::from_str(&raw)?;
                Ok(Some(session))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => {
                warn!(error = %err, "Could not read session from OS Keychain");
                Err(CoreError::Internal(format!("Keychain read error: {err}")))
            }
        }
    }

    fn clear(&self) -> Result<()> {
        let entry = self.entry()?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {
                info!("Google session removed from OS Keychain");
                Ok(())
            }
            Err(err) => Err(CoreError::Internal(format!(
                "Failed to remove session from Keychain: {err}"
            ))),
        }
    }
}

/// Test-friendly in-memory session store.
#[derive(Default)]
pub struct InMemorySessionStore {
    inner: Mutex<Option<GoogleSession>>,
}

impl SessionStore for InMemorySessionStore {
    fn save(&self, session: &GoogleSession) -> Result<()> {
        *self.inner.lock().expect("session mutex poisoned") = Some(session.clone());
        Ok(())
    }

    fn load(&self) -> Result<Option<GoogleSession>> {
        Ok(self.inner.lock().expect("session mutex poisoned").clone())
    }

    fn clear(&self) -> Result<()> {
        *self.inner.lock().expect("session mutex poisoned") = None;
        Ok(())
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
    }

    #[test]
    fn in_memory_store_roundtrip() {
        let store = InMemorySessionStore::default();
        assert!(store.load().unwrap().is_none());
        let session = GoogleSession::from_cookie_pairs(vec![
            ("__Secure-3PAPISID".into(), "sec_sap".into()),
            ("__Secure-3PSID".into(), "sec_sid".into()),
        ])
        .unwrap();
        store.save(&session).unwrap();
        assert!(store.load().unwrap().is_some());
        store.clear().unwrap();
        assert!(store.load().unwrap().is_none());
    }
}
