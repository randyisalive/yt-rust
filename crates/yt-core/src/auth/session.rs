use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use keyring::Entry;
use serde::{Deserialize, Serialize};
use tracing::{info, warn};

use crate::error::{CoreError, Result};

const KEYRING_SERVICE: &str = "com.ytrust.desktop";
const KEYRING_ACCOUNT: &str = "google-session-v1";

/// Required YouTube/Google session cookies stored strictly inside the user's local app data
/// (or native OS Keychain for Developer-ID signed builds). Never exposed to React.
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
}

pub trait SessionStore: Send + Sync {
    fn save(&self, session: &GoogleSession) -> Result<()>;
    fn load(&self) -> Result<Option<GoogleSession>>;
    fn clear(&self) -> Result<()>;
}

/// Owner-only (`0600`) local file session store inside the app data directory.
/// Matches Chrome/Firefox/Safari's local cookie storage model and avoids macOS login-keychain
/// password prompts on ad-hoc / unsigned builds and across app rebuilds.
pub struct FileSessionStore {
    path: PathBuf,
}

impl FileSessionStore {
    pub fn new(path: impl AsRef<Path>) -> Self {
        Self {
            path: path.as_ref().to_path_buf(),
        }
    }
}

impl SessionStore for FileSessionStore {
    fn save(&self, session: &GoogleSession) -> Result<()> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string(session)?;
        let tmp_path = self.path.with_extension("json.tmp");
        std::fs::write(&tmp_path, json.as_bytes())?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600));
        }

        std::fs::rename(&tmp_path, &self.path)?;
        info!(path = %self.path.display(), "Google session saved locally (0600, no keychain prompt)");
        Ok(())
    }

    fn load(&self) -> Result<Option<GoogleSession>> {
        if !self.path.exists() {
            return Ok(None);
        }
        let raw = std::fs::read_to_string(&self.path)?;
        let session: GoogleSession = serde_json::from_str(&raw)?;
        Ok(Some(session))
    }

    fn clear(&self) -> Result<()> {
        if self.path.exists() {
            std::fs::remove_file(&self.path)?;
            info!(path = %self.path.display(), "Google session file removed");
        }
        Ok(())
    }
}

/// In-memory caching wrapper around any `SessionStore` so the backing store is read
/// at most once per app launch instead of on every IPC call.
pub struct CachingSessionStore<S: SessionStore> {
    inner: S,
    cache: Mutex<Option<Option<GoogleSession>>>,
}

impl<S: SessionStore> CachingSessionStore<S> {
    pub fn new(inner: S) -> Self {
        Self {
            inner,
            cache: Mutex::new(None),
        }
    }
}

impl<S: SessionStore> SessionStore for CachingSessionStore<S> {
    fn save(&self, session: &GoogleSession) -> Result<()> {
        self.inner.save(session)?;
        *self.cache.lock().expect("session cache mutex poisoned") = Some(Some(session.clone()));
        Ok(())
    }

    fn load(&self) -> Result<Option<GoogleSession>> {
        {
            let guard = self.cache.lock().expect("session cache mutex poisoned");
            if let Some(cached) = guard.as_ref() {
                return Ok(cached.clone());
            }
        }
        let loaded = self.inner.load()?;
        *self.cache.lock().expect("session cache mutex poisoned") = Some(loaded.clone());
        Ok(loaded)
    }

    fn clear(&self) -> Result<()> {
        self.inner.clear()?;
        *self.cache.lock().expect("session cache mutex poisoned") = Some(None);
        Ok(())
    }
}

/// Native OS Keychain storage (best suited for consistently Developer-ID signed releases).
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
    fn caching_file_store_roundtrip_with_0600_perms() {
        let tmp = std::env::temp_dir().join(format!(
            "yt-rust-session-test-{}.json",
            Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let store = CachingSessionStore::new(FileSessionStore::new(&tmp));
        assert!(store.load().unwrap().is_none());

        let session = GoogleSession::from_cookie_pairs(vec![
            ("__Secure-3PAPISID".into(), "sec_sap".into()),
            ("__Secure-3PSID".into(), "sec_sid".into()),
        ])
        .unwrap();
        store.save(&session).unwrap();
        assert!(store.load().unwrap().is_some());

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&tmp).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }

        store.clear().unwrap();
        assert!(store.load().unwrap().is_none());
        assert!(!tmp.exists());
    }
}
