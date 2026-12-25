use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
#[cfg(feature = "os-keyring")]
use keyring::Entry;
use serde::{Deserialize, Serialize};
use tracing::info;
#[cfg(feature = "os-keyring")]
use tracing::warn;

#[cfg(feature = "os-keyring")]
use crate::error::CoreError;
use crate::error::Result;

#[cfg(feature = "os-keyring")]
const KEYRING_SERVICE: &str = "com.ytrust.desktop";
#[cfg(feature = "os-keyring")]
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
#[cfg(feature = "os-keyring")]
pub struct KeyringSessionStore {
    service: String,
    account: String,
}

#[cfg(feature = "os-keyring")]
impl Default for KeyringSessionStore {
    fn default() -> Self {
        Self {
            service: KEYRING_SERVICE.to_string(),
            account: KEYRING_ACCOUNT.to_string(),
        }
    }
}

#[cfg(feature = "os-keyring")]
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

#[cfg(feature = "os-keyring")]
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

/// Persistent multi-account session vault stored in `sessions.json` (`0600` perms).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AccountSessionVault {
    pub active_account_id: Option<String>,
    pub sessions: BTreeMap<String, GoogleSession>,
}

/// Manages 2+ Google/YouTube account sessions cleanly in a single owner-only (`0600`) file
/// with in-memory caching and automatic migration from legacy single-account `session.json`.
pub struct MultiAccountSessionStore {
    vault_path: PathBuf,
    legacy_path: Option<PathBuf>,
    state: Mutex<AccountSessionVault>,
}

impl MultiAccountSessionStore {
    pub fn open(vault_path: impl AsRef<Path>, legacy_session_path: Option<PathBuf>) -> Self {
        let vp = vault_path.as_ref().to_path_buf();
        let mut vault = if vp.exists() {
            std::fs::read_to_string(&vp)
                .ok()
                .and_then(|raw| serde_json::from_str::<AccountSessionVault>(&raw).ok())
                .unwrap_or_default()
        } else {
            AccountSessionVault::default()
        };

        // Seamless one-time migration from legacy single-account `session.json`.
        if vault.sessions.is_empty() {
            if let Some(ref lp) = legacy_session_path {
                if lp.exists() {
                    if let Ok(raw) = std::fs::read_to_string(lp) {
                        if let Ok(sess) = serde_json::from_str::<GoogleSession>(&raw) {
                            vault.active_account_id = Some("legacy".to_string());
                            vault.sessions.insert("legacy".to_string(), sess);
                            info!(from = %lp.display(), to = %vp.display(), "Migrated legacy session into multi-account vault");
                        }
                    }
                }
            }
        }

        let store = Self {
            vault_path: vp,
            legacy_path: legacy_session_path,
            state: Mutex::new(vault),
        };
        let _ = store.persist_locked(&store.state.lock().expect("vault mutex poisoned"));
        store
    }

    fn persist_locked(&self, vault: &AccountSessionVault) -> Result<()> {
        if let Some(parent) = self.vault_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string(vault)?;
        let tmp_path = self.vault_path.with_extension("json.tmp");
        std::fs::write(&tmp_path, json.as_bytes())?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600));
        }

        std::fs::rename(&tmp_path, &self.vault_path)?;
        Ok(())
    }

    pub fn save_for_account(&self, account_id: &str, session: &GoogleSession) -> Result<()> {
        let mut vault = self.state.lock().expect("vault mutex poisoned");
        vault.sessions.remove("legacy");
        vault
            .sessions
            .insert(account_id.to_string(), session.clone());
        vault.active_account_id = Some(account_id.to_string());
        self.persist_locked(&vault)?;
        info!(account_id = %account_id, total = vault.sessions.len(), "Saved account session to multi-account vault");
        Ok(())
    }

    pub fn set_active(&self, account_id: &str) -> Result<bool> {
        let mut vault = self.state.lock().expect("vault mutex poisoned");
        if !vault.sessions.contains_key(account_id) {
            return Ok(false);
        }
        vault.active_account_id = Some(account_id.to_string());
        self.persist_locked(&vault)?;
        Ok(true)
    }

    /// Sets the active account ID unconditionally (used for Local Accounts which intentionally
    /// have no entry in `vault.sessions`, guaranteeing zero Google cookies are sent while active).
    pub fn set_active_id(&self, account_id: Option<&str>) -> Result<()> {
        let mut vault = self.state.lock().expect("vault mutex poisoned");
        vault.active_account_id = account_id.map(|s| s.to_string());
        self.persist_locked(&vault)?;
        Ok(())
    }

    pub fn active_account_id(&self) -> Option<String> {
        self.state
            .lock()
            .expect("vault mutex poisoned")
            .active_account_id
            .clone()
    }

    pub fn list_account_ids(&self) -> Vec<String> {
        self.state
            .lock()
            .expect("vault mutex poisoned")
            .sessions
            .keys()
            .cloned()
            .collect()
    }

    pub fn load_for_account(&self, account_id: &str) -> Option<GoogleSession> {
        self.state
            .lock()
            .expect("vault mutex poisoned")
            .sessions
            .get(account_id)
            .cloned()
    }

    pub fn remove_account(&self, account_id: &str) -> Result<Option<String>> {
        let mut vault = self.state.lock().expect("vault mutex poisoned");
        vault.sessions.remove(account_id);
        if vault.active_account_id.as_deref() == Some(account_id) {
            vault.active_account_id = vault.sessions.keys().next().cloned();
        }
        let next_active = vault.active_account_id.clone();
        self.persist_locked(&vault)?;
        Ok(next_active)
    }

    pub fn clear_all(&self) -> Result<()> {
        let mut vault = self.state.lock().expect("vault mutex poisoned");
        vault.sessions.clear();
        vault.active_account_id = None;
        if self.vault_path.exists() {
            std::fs::remove_file(&self.vault_path)?;
        }
        if let Some(ref lp) = self.legacy_path {
            if lp.exists() {
                let _ = std::fs::remove_file(lp);
            }
        }
        Ok(())
    }
}

impl SessionStore for MultiAccountSessionStore {
    fn save(&self, session: &GoogleSession) -> Result<()> {
        let target_id = self
            .active_account_id()
            .unwrap_or_else(|| "default".to_string());
        self.save_for_account(&target_id, session)
    }

    fn load(&self) -> Result<Option<GoogleSession>> {
        let vault = self.state.lock().expect("vault mutex poisoned");
        match vault.active_account_id {
            Some(ref active) => Ok(vault.sessions.get(active).cloned()),
            None => Ok(None),
        }
    }

    fn clear(&self) -> Result<()> {
        self.clear_all()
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

    #[test]
    fn multi_account_vault_switches_and_removes_cleanly() {
        let nonce = Utc::now().timestamp_nanos_opt().unwrap_or(2);
        let vault_path = std::env::temp_dir().join(format!("yt-rust-vault-{nonce}.json"));
        let store = MultiAccountSessionStore::open(&vault_path, None);

        let s1 = GoogleSession::from_cookie_pairs(vec![
            ("SAPISID".into(), "sap1".into()),
            ("SID".into(), "sid1".into()),
        ])
        .unwrap();
        let s2 = GoogleSession::from_cookie_pairs(vec![
            ("SAPISID".into(), "sap2".into()),
            ("SID".into(), "sid2".into()),
        ])
        .unwrap();

        store.save_for_account("@first", &s1).unwrap();
        store.save_for_account("@second", &s2).unwrap();
        assert_eq!(store.active_account_id().as_deref(), Some("@second"));
        assert_eq!(store.list_account_ids().len(), 2);
        assert_eq!(store.load().unwrap().unwrap().sapisid, "sap2");

        assert!(store.set_active("@first").unwrap());
        assert_eq!(store.load().unwrap().unwrap().sapisid, "sap1");

        let next = store.remove_account("@first").unwrap();
        assert_eq!(next.as_deref(), Some("@second"));
        assert_eq!(store.load().unwrap().unwrap().sapisid, "sap2");

        store.clear_all().unwrap();
        assert!(store.load().unwrap().is_none());
        assert!(!vault_path.exists());
    }

    #[test]
    fn multi_account_vault_isolates_local_active_id() {
        let nonce = Utc::now().timestamp_nanos_opt().unwrap_or(3);
        let vault_path = std::env::temp_dir().join(format!("yt-rust-vault-local-{nonce}.json"));
        let store = MultiAccountSessionStore::open(&vault_path, None);

        let google = GoogleSession::from_cookie_pairs(vec![
            ("SAPISID".into(), "sap_g".into()),
            ("SID".into(), "sid_g".into()),
        ])
        .unwrap();
        store.save_for_account("@google", &google).unwrap();
        assert!(store.load().unwrap().is_some());

        // Switching to a local account ID must NOT leak the saved Google session cookies.
        store.set_active_id(Some("local-alice-1")).unwrap();
        assert_eq!(store.active_account_id().as_deref(), Some("local-alice-1"));
        assert!(store.load().unwrap().is_none());

        // Switching back restores Google session immediately.
        assert!(store.set_active("@google").unwrap());
        assert_eq!(store.load().unwrap().unwrap().sapisid, "sap_g");

        store.clear_all().unwrap();
    }
}
