use std::collections::HashMap;
use std::io::Read;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::cache::Database;
use crate::error::{CoreError, Result};

const META_ENABLED: &str = "access_lock:enabled";
const META_MODE: &str = "access_lock:mode";
const META_SALT: &str = "access_lock:salt";
const META_HASH: &str = "access_lock:hash";
const META_AUTO_LOCK_MINUTES: &str = "access_lock:auto_lock_minutes";

const KDF_ITERATIONS: u32 = 100_000;
const WEB_SESSION_TTL_SECS: i64 = 7 * 24 * 60 * 60;
const MAX_FAILED_ATTEMPTS: u32 = 5;
const COOLDOWN_SECS: i64 = 15;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessLockStatus {
    pub enabled: bool,
    pub unlocked: bool,
    pub mode: String,
    pub auto_lock_minutes: u32,
    pub env_managed: bool,
}

struct LockRuntimeState {
    desktop_unlocked: bool,
    web_tokens: HashMap<String, i64>,
    failed_attempts: u32,
    lockout_until: Option<i64>,
}

impl LockRuntimeState {
    fn new() -> Self {
        Self {
            desktop_unlocked: false,
            web_tokens: HashMap::new(),
            failed_attempts: 0,
            lockout_until: None,
        }
    }

    fn prune_expired_tokens(&mut self, now: i64) {
        self.web_tokens.retain(|_, exp| *exp > now);
    }
}

struct EffectiveLockConfig {
    enabled: bool,
    mode: String,
    salt: Vec<u8>,
    hash: [u8; 32],
    auto_lock_minutes: u32,
    env_managed: bool,
    env_secret: Option<String>,
}

/// Manages optional PIN / Password access locking for both the macOS desktop app
/// and the self-hosted `yt-server` web/API interface.
#[derive(Clone)]
pub struct AccessLockManager {
    db: Database,
    runtime: Arc<Mutex<LockRuntimeState>>,
}

impl AccessLockManager {
    pub fn new(db: Database) -> Self {
        Self {
            db,
            runtime: Arc::new(Mutex::new(LockRuntimeState::new())),
        }
    }

    fn effective_config(&self) -> EffectiveLockConfig {
        let enabled = self
            .db
            .get_meta(META_ENABLED)
            .ok()
            .flatten()
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        let auto_lock_minutes = self
            .db
            .get_meta(META_AUTO_LOCK_MINUTES)
            .ok()
            .flatten()
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(0)
            .min(1440);

        if enabled {
            let mode = normalize_mode(
                self.db
                    .get_meta(META_MODE)
                    .ok()
                    .flatten()
                    .as_deref()
                    .unwrap_or("pin"),
            );
            let salt_hex = self.db.get_meta(META_SALT).ok().flatten().unwrap_or_default();
            let hash_hex = self.db.get_meta(META_HASH).ok().flatten().unwrap_or_default();
            if let (Ok(salt), Ok(hash_vec)) = (hex::decode(salt_hex), hex::decode(hash_hex)) {
                if hash_vec.len() == 32 && !salt.is_empty() {
                    let mut hash = [0u8; 32];
                    hash.copy_from_slice(&hash_vec);
                    return EffectiveLockConfig {
                        enabled: true,
                        mode,
                        salt,
                        hash,
                        auto_lock_minutes,
                        env_managed: false,
                        env_secret: None,
                    };
                }
            }
        }

        // Optional Docker/VPS environment variable fallback when DB lock is not configured.
        if let Ok(pin) = std::env::var("YT_ACCESS_PIN") {
            let trimmed = pin.trim().to_string();
            if !trimmed.is_empty() {
                let salt = b"yt-rust-env-pin-salt".to_vec();
                let hash = sha256(trimmed.as_bytes());
                return EffectiveLockConfig {
                    enabled: true,
                    mode: "pin".to_string(),
                    salt,
                    hash,
                    auto_lock_minutes,
                    env_managed: true,
                    env_secret: Some(trimmed),
                };
            }
        }
        if let Ok(password) = std::env::var("YT_ACCESS_PASSWORD") {
            let trimmed = password.trim().to_string();
            if !trimmed.is_empty() {
                let salt = b"yt-rust-env-pwd-salt".to_vec();
                let hash = sha256(trimmed.as_bytes());
                return EffectiveLockConfig {
                    enabled: true,
                    mode: "password".to_string(),
                    salt,
                    hash,
                    auto_lock_minutes,
                    env_managed: true,
                    env_secret: Some(trimmed),
                };
            }
        }

        let mode = normalize_mode(
            self.db
                .get_meta(META_MODE)
                .ok()
                .flatten()
                .as_deref()
                .unwrap_or("pin"),
        );
        EffectiveLockConfig {
            enabled: false,
            mode,
            salt: Vec::new(),
            hash: [0u8; 32],
            auto_lock_minutes,
            env_managed: false,
            env_secret: None,
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.effective_config().enabled
    }

    pub fn status_desktop(&self) -> AccessLockStatus {
        let cfg = self.effective_config();
        let unlocked = if !cfg.enabled {
            true
        } else {
            self.runtime
                .lock()
                .map(|rt| rt.desktop_unlocked)
                .unwrap_or(false)
        };
        AccessLockStatus {
            enabled: cfg.enabled,
            unlocked,
            mode: cfg.mode,
            auto_lock_minutes: cfg.auto_lock_minutes,
            env_managed: cfg.env_managed,
        }
    }

    pub fn status_web(&self, token: Option<&str>) -> AccessLockStatus {
        let cfg = self.effective_config();
        let unlocked = if !cfg.enabled {
            true
        } else {
            match token {
                Some(t) => self.is_valid_web_token(t),
                None => false,
            }
        };
        AccessLockStatus {
            enabled: cfg.enabled,
            unlocked,
            mode: cfg.mode,
            auto_lock_minutes: cfg.auto_lock_minutes,
            env_managed: cfg.env_managed,
        }
    }

    pub fn is_valid_web_token(&self, token: &str) -> bool {
        if token.is_empty() {
            return false;
        }
        let now = Utc::now().timestamp();
        let Ok(mut rt) = self.runtime.lock() else {
            return false;
        };
        rt.prune_expired_tokens(now);
        rt.web_tokens
            .get(token)
            .map(|exp| *exp > now)
            .unwrap_or(false)
    }

    pub fn issue_web_token(&self) -> String {
        let token = hex::encode(random_bytes_32());
        let exp = Utc::now().timestamp() + WEB_SESSION_TTL_SECS;
        if let Ok(mut rt) = self.runtime.lock() {
            rt.prune_expired_tokens(Utc::now().timestamp());
            rt.web_tokens.insert(token.clone(), exp);
        }
        token
    }

    pub fn revoke_web_token(&self, token: &str) {
        if let Ok(mut rt) = self.runtime.lock() {
            rt.web_tokens.remove(token);
        }
    }

    pub fn revoke_all_web_tokens(&self) {
        if let Ok(mut rt) = self.runtime.lock() {
            rt.web_tokens.clear();
        }
    }

    fn verify_secret_against(&self, cfg: &EffectiveLockConfig, secret: &str) -> Result<()> {
        let now = Utc::now().timestamp();
        {
            let rt = self.runtime.lock().expect("access lock mutex poisoned");
            if let Some(until) = rt.lockout_until {
                if now < until {
                    let remain = until - now;
                    return Err(CoreError::Internal(format!(
                        "Too many incorrect attempts. Try again in {remain}s."
                    )));
                }
            }
        }

        let candidate = secret.trim();
        let matches = if cfg.env_managed {
            match cfg.env_secret.as_deref() {
                Some(expected) => ct_eq(&sha256(candidate.as_bytes()), &sha256(expected.as_bytes())),
                None => false,
            }
        } else {
            let derived = derive_lock_hash(&cfg.salt, candidate);
            ct_eq(&derived, &cfg.hash)
        };

        let mut rt = self.runtime.lock().expect("access lock mutex poisoned");
        if matches {
            rt.failed_attempts = 0;
            rt.lockout_until = None;
            Ok(())
        } else {
            rt.failed_attempts = rt.failed_attempts.saturating_add(1);
            if rt.failed_attempts >= MAX_FAILED_ATTEMPTS {
                rt.lockout_until = Some(now + COOLDOWN_SECS);
                rt.failed_attempts = 0;
                Err(CoreError::Internal(format!(
                    "Incorrect {}. Locked for {COOLDOWN_SECS}s.",
                    if cfg.mode == "pin" { "PIN" } else { "password" }
                )))
            } else {
                let left = MAX_FAILED_ATTEMPTS - rt.failed_attempts;
                Err(CoreError::Internal(format!(
                    "Incorrect {}. {left} attempt{} remaining.",
                    if cfg.mode == "pin" { "PIN" } else { "password" },
                    if left == 1 { "" } else { "s" }
                )))
            }
        }
    }

    pub fn verify_and_unlock_desktop(&self, secret: &str) -> Result<AccessLockStatus> {
        let cfg = self.effective_config();
        if !cfg.enabled {
            return Ok(self.status_desktop());
        }
        self.verify_secret_against(&cfg, secret)?;
        if let Ok(mut rt) = self.runtime.lock() {
            rt.desktop_unlocked = true;
        }
        Ok(self.status_desktop())
    }

    pub fn verify_and_unlock_web(&self, secret: &str) -> Result<String> {
        let cfg = self.effective_config();
        if !cfg.enabled {
            return Ok(self.issue_web_token());
        }
        self.verify_secret_against(&cfg, secret)?;
        Ok(self.issue_web_token())
    }

    pub fn lock_desktop(&self) -> AccessLockStatus {
        if let Ok(mut rt) = self.runtime.lock() {
            rt.desktop_unlocked = false;
        }
        self.status_desktop()
    }

    pub fn configure(
        &self,
        current_secret: Option<&str>,
        new_secret: &str,
        mode: &str,
        auto_lock_minutes: u32,
    ) -> Result<Option<String>> {
        let existing = self.effective_config();
        if existing.env_managed {
            return Err(CoreError::Internal(
                "Access lock is managed by YT_ACCESS_PIN / YT_ACCESS_PASSWORD environment variable."
                    .to_string(),
            ));
        }

        if existing.enabled {
            let current = current_secret.unwrap_or("");
            if current.trim().is_empty() {
                return Err(CoreError::Internal(format!(
                    "Enter your current {} to update lock settings.",
                    if existing.mode == "pin" { "PIN" } else { "password" }
                )));
            }
            self.verify_secret_against(&existing, current)?;
        }

        let normalized_mode = normalize_mode(mode);
        let trimmed = new_secret.trim();
        validate_secret(trimmed, &normalized_mode)?;

        let salt = random_bytes_16();
        let hash = derive_lock_hash(&salt, trimmed);
        let clamped_minutes = auto_lock_minutes.min(1440);

        self.db.set_meta(META_ENABLED, "1")?;
        self.db.set_meta(META_MODE, &normalized_mode)?;
        self.db.set_meta(META_SALT, &hex::encode(salt))?;
        self.db.set_meta(META_HASH, &hex::encode(hash))?;
        self.db
            .set_meta(META_AUTO_LOCK_MINUTES, &clamped_minutes.to_string())?;

        // Keep desktop unlocked and rotate web session tokens cleanly.
        let fresh_token = {
            let mut rt = self.runtime.lock().expect("access lock mutex poisoned");
            rt.desktop_unlocked = true;
            rt.failed_attempts = 0;
            rt.lockout_until = None;
            rt.web_tokens.clear();
            let token = hex::encode(random_bytes_32());
            rt.web_tokens
                .insert(token.clone(), Utc::now().timestamp() + WEB_SESSION_TTL_SECS);
            token
        };

        Ok(Some(fresh_token))
    }

    pub fn update_auto_lock_minutes(&self, minutes: u32) -> Result<()> {
        self.db
            .set_meta(META_AUTO_LOCK_MINUTES, &minutes.min(1440).to_string())?;
        Ok(())
    }

    pub fn disable(&self, current_secret: Option<&str>) -> Result<()> {
        let existing = self.effective_config();
        if existing.env_managed {
            return Err(CoreError::Internal(
                "Access lock is managed by YT_ACCESS_PIN / YT_ACCESS_PASSWORD environment variable."
                    .to_string(),
            ));
        }
        if existing.enabled {
            let current = current_secret.unwrap_or("");
            self.verify_secret_against(&existing, current)?;
        }
        self.db.set_meta(META_ENABLED, "0")?;
        self.db.set_meta(META_SALT, "")?;
        self.db.set_meta(META_HASH, "")?;
        if let Ok(mut rt) = self.runtime.lock() {
            rt.desktop_unlocked = true;
            rt.failed_attempts = 0;
            rt.lockout_until = None;
            rt.web_tokens.clear();
        }
        Ok(())
    }
}

fn normalize_mode(mode: &str) -> String {
    if mode.eq_ignore_ascii_case("password") {
        "password".to_string()
    } else {
        "pin".to_string()
    }
}

fn validate_secret(secret: &str, mode: &str) -> Result<()> {
    if mode == "pin" {
        if !(4..=8).contains(&secret.len()) || !secret.bytes().all(|b| b.is_ascii_digit()) {
            return Err(CoreError::Internal(
                "PIN must be 4 to 8 numeric digits (0-9).".to_string(),
            ));
        }
    } else if secret.chars().count() < 4 || secret.chars().count() > 128 {
        return Err(CoreError::Internal(
            "Password must be between 4 and 128 characters.".to_string(),
        ));
    }
    Ok(())
}

/// Constant-time slice equality check.
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Iterated salted SHA-256 key derivation (`KDF_ITERATIONS = 100,000`).
pub fn derive_lock_hash(salt: &[u8], secret: &str) -> [u8; 32] {
    let mut buf = Vec::with_capacity(salt.len() + secret.len() + 32);
    buf.extend_from_slice(salt);
    buf.extend_from_slice(secret.as_bytes());
    let mut state = sha256(&buf);
    for round in 0..KDF_ITERATIONS {
        buf.clear();
        buf.extend_from_slice(&state);
        buf.extend_from_slice(salt);
        buf.extend_from_slice(&round.to_be_bytes());
        state = sha256(&buf);
    }
    state
}

fn fill_random(out: &mut [u8]) {
    if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
        if f.read_exact(out).is_ok() {
            return;
        }
    }
    // Fallback entropy mixer if /dev/urandom is unavailable.
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut seed = Vec::with_capacity(64);
    seed.extend_from_slice(&nanos.to_le_bytes());
    seed.extend_from_slice(&std::process::id().to_le_bytes());
    seed.extend_from_slice(&(out.as_ptr() as usize).to_le_bytes());
    let mut digest = sha256(&seed);
    for chunk in out.chunks_mut(32) {
        let len = chunk.len();
        chunk.copy_from_slice(&digest[..len]);
        digest = sha256(&digest);
    }
}

fn random_bytes_16() -> [u8; 16] {
    let mut out = [0u8; 16];
    fill_random(&mut out);
    out
}

fn random_bytes_32() -> [u8; 32] {
    let mut out = [0u8; 32];
    fill_random(&mut out);
    out
}

/// Pure-Rust FIPS 180-4 SHA-256 implementation (zero external dependencies).
pub fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];

    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    let mut w = [0u32; 64];
    for chunk in padded.chunks_exact(64) {
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let mut a = h[0];
        let mut b = h[1];
        let mut c = h[2];
        let mut d = h[3];
        let mut e = h[4];
        let mut f = h[5];
        let mut g = h[6];
        let mut hh = h[7];

        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_nist_vectors() {
        assert_eq!(
            hex::encode(sha256(b"")),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            hex::encode(sha256(b"abc")),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn configures_unlocks_locks_cooldown_and_disables() {
        let db = Database::open_in_memory().expect("in-memory db");
        let mgr = AccessLockManager::new(db);

        let initial = mgr.status_desktop();
        assert!(!initial.enabled);
        assert!(initial.unlocked);

        // Reject invalid PIN.
        assert!(mgr.configure(None, "12a4", "pin", 15).is_err());
        assert!(mgr.configure(None, "12", "pin", 15).is_err());

        // Enable valid 4-digit PIN.
        let tok = mgr
            .configure(None, "4829", "pin", 15)
            .expect("configure pin")
            .expect("web token");
        assert!(mgr.is_valid_web_token(&tok));

        // Lock desktop and verify status.
        let locked = mgr.lock_desktop();
        assert!(locked.enabled);
        assert!(!locked.unlocked);
        assert_eq!(locked.mode, "pin");
        assert_eq!(locked.auto_lock_minutes, 15);

        // 5 consecutive failures trigger cooldown.
        for _ in 0..4 {
            assert!(mgr.verify_and_unlock_desktop("0000").is_err());
        }
        let err = mgr.verify_and_unlock_desktop("0000").unwrap_err();
        assert!(err.to_string().contains("Locked for"));

        // Even the right PIN is blocked during cooldown.
        assert!(mgr.verify_and_unlock_desktop("4829").is_err());

        // Reset cooldown for remaining test assertions.
        mgr.runtime.lock().unwrap().lockout_until = None;

        // Correct PIN unlocks desktop.
        let unlocked = mgr.verify_and_unlock_desktop("4829").expect("unlock");
        assert!(unlocked.unlocked);

        // Change to password mode (old token should be revoked).
        let tok2 = mgr
            .configure(Some("4829"), "my-strong-pass", "password", 30)
            .expect("change to password")
            .expect("new token");
        assert!(!mgr.is_valid_web_token(&tok));
        assert!(mgr.is_valid_web_token(&tok2));

        // Disable requires current password.
        assert!(mgr.disable(Some("wrong")).is_err());
        mgr.disable(Some("my-strong-pass")).expect("disable");
        assert!(!mgr.status_desktop().enabled);
        assert!(!mgr.is_valid_web_token(&tok2));
    }
}