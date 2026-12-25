use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tracing::{debug, info, warn};
use url::Url;
use yt_core::auth::YOUTUBE_ORIGIN;
use yt_core::{Account, GoogleSession};

use crate::AppState;

const AUTH_WINDOW_LABEL: &str = "google-auth";
const GOOGLE_LOGIN_URL: &str =
    "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&continue=https%3A%2F%2Fwww.youtube.com%2F";
const GOOGLE_ADD_ACCOUNT_URL: &str =
    "https://accounts.google.com/AddSession?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F";
const AUTH_EVENT_NAME: &str = "auth:state-changed";

static AUTH_FLOW_RUNNING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthState {
    pub is_authenticated: bool,
    pub account: Option<Account>,
    #[serde(default)]
    pub accounts: Vec<Account>,
    pub has_keychain_session: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn build_auth_state(state: &AppState, error: Option<String>) -> AuthState {
    let has_keychain_session = state
        .session_store
        .load()
        .map(|opt| opt.is_some())
        .unwrap_or(false);
    let account = state.db.get_active_account().ok().flatten();
    let accounts = state.db.list_accounts().unwrap_or_default();

    AuthState {
        is_authenticated: account
            .as_ref()
            .map(|a| a.is_local || has_keychain_session)
            .unwrap_or(false),
        account,
        accounts,
        has_keychain_session,
        error,
    }
}

#[tauri::command]
pub fn get_auth_state(state: State<'_, AppState>) -> Result<AuthState, String> {
    Ok(build_auth_state(&state, None))
}

struct WebViewSnapshot {
    host: Option<String>,
    cookies: Vec<(String, String)>,
    cookie_names: Vec<String>,
    errors: Vec<String>,
}

async fn read_auth_snapshot(app: &AppHandle) -> Option<WebViewSnapshot> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let app_clone = app.clone();

    let scheduled = app.run_on_main_thread(move || {
        let Some(win) = app_clone.get_webview_window(AUTH_WINDOW_LABEL) else {
            let _ = tx.send(None);
            return;
        };

        let host = win.url().ok().and_then(|u| u.host_str().map(|s| s.to_string()));
        let mut cookies_map = std::collections::BTreeMap::<String, String>::new();
        let mut errors = Vec::new();

        match win.cookies() {
            Ok(all) => {
                for c in &all {
                    let domain = c.domain().unwrap_or("");
                    if domain.ends_with("google.com") {
                        cookies_map.insert(c.name().to_string(), c.value().to_string());
                    }
                }
                for c in &all {
                    let domain = c.domain().unwrap_or("");
                    if domain.ends_with("youtube.com") {
                        cookies_map.insert(c.name().to_string(), c.value().to_string());
                    }
                }
            }
            Err(err) => {
                errors.push(format!("cookies(): {err}"));
            }
        }

        for raw_url in [
            "https://accounts.google.com",
            "https://youtube.com",
            "https://m.youtube.com",
            YOUTUBE_ORIGIN,
        ] {
            if let Ok(parsed) = Url::parse(raw_url) {
                match win.cookies_for_url(parsed) {
                    Ok(list) => {
                        for c in list {
                            cookies_map.insert(c.name().to_string(), c.value().to_string());
                        }
                    }
                    Err(err) => {
                        errors.push(format!("cookies_for_url({raw_url}): {err}"));
                    }
                }
            }
        }

        let cookie_names: Vec<String> = cookies_map.keys().cloned().collect();
        let cookies: Vec<(String, String)> = cookies_map.into_iter().collect();

        let _ = tx.send(Some(WebViewSnapshot {
            host,
            cookies,
            cookie_names,
            errors,
        }));
    });

    if scheduled.is_err() {
        return None;
    }

    rx.await.ok().flatten()
}

async fn open_auth_window(app: AppHandle, target_url: &str, clear_first: bool) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(AUTH_WINDOW_LABEL) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let login_url = Url::parse(target_url).map_err(|e| e.to_string())?;
    let auth_window = WebviewWindowBuilder::new(
        &app,
        AUTH_WINDOW_LABEL,
        WebviewUrl::External(login_url),
    )
    .title(if clear_first {
        "Add Google Account — yt-rust"
    } else {
        "Sign in with Google — yt-rust"
    })
    .inner_size(520.0, 680.0)
    .min_inner_size(420.0, 560.0)
    .center()
    .resizable(true)
    .build()
    .map_err(|e| format!("Failed to open Google sign-in window: {e}"))?;

    if clear_first {
        let _ = auth_window.clear_all_browsing_data();
        if let Ok(fresh_url) = Url::parse(GOOGLE_LOGIN_URL) {
            let _ = auth_window.navigate(fresh_url);
        }
    }

    if AUTH_FLOW_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut logged_missing_cookies = false;
        let mut completed = false;

        info!(clear_first, "Started Google sign-in polling loop");

        loop {
            tokio::time::sleep(Duration::from_millis(650)).await;

            if app_handle.get_webview_window(AUTH_WINDOW_LABEL).is_none() {
                info!("Google sign-in window closed before completion");
                break;
            }

            let Some(snapshot) = read_auth_snapshot(&app_handle).await else {
                info!("Google sign-in window disappeared while reading snapshot");
                break;
            };

            let on_youtube = snapshot
                .host
                .as_deref()
                .map(|h| h == "www.youtube.com" || h == "m.youtube.com" || h == "youtube.com")
                .unwrap_or(false);

            if !on_youtube {
                debug!(host = ?snapshot.host, "Auth window not on YouTube yet");
                continue;
            }

            if let Some(session) = GoogleSession::from_cookie_pairs(snapshot.cookies) {
                info!(
                    cookie_count = session.cookies.len(),
                    host = ?snapshot.host,
                    "Captured authenticated YouTube session cookies"
                );
                if let Some(win) = app_handle.get_webview_window(AUTH_WINDOW_LABEL) {
                    let _ = win.close();
                }
                completed = true;
                finalize_sign_in(&app_handle, session).await;
                break;
            }

            if !logged_missing_cookies {
                logged_missing_cookies = true;
                warn!(
                    host = ?snapshot.host,
                    cookie_count = snapshot.cookie_names.len(),
                    cookie_names = ?snapshot.cookie_names,
                    errors = ?snapshot.errors,
                    "On YouTube host but required SAPISID/SID cookies not found yet"
                );
            }
        }

        if !completed {
            let state = app_handle.state::<AppState>();
            let _ = app_handle.emit(AUTH_EVENT_NAME, build_auth_state(&state, None));
        }

        AUTH_FLOW_RUNNING.store(false, Ordering::SeqCst);
    });

    Ok(())
}

#[tauri::command]
pub async fn start_google_sign_in(app: AppHandle) -> Result<(), String> {
    open_auth_window(app, GOOGLE_LOGIN_URL, false).await
}

#[tauri::command]
pub async fn add_google_account(app: AppHandle) -> Result<(), String> {
    open_auth_window(app, GOOGLE_ADD_ACCOUNT_URL, true).await
}

async fn finalize_sign_in(app: &AppHandle, session: GoogleSession) {
    let state = app.state::<AppState>();

    let account = match state.auth_client.fetch_account_profile(&session).await {
        Ok(acc) => acc,
        Err(err) => {
            warn!(error = %err, "Could not fetch full account profile immediately; using fallback");
            Account {
                id: format!("google-{}", chrono::Utc::now().timestamp()),
                display_name: "YouTube Account".to_string(),
                handle: None,
                avatar_url: None,
                is_premium: false,
                is_local: false,
                updated_at: chrono::Utc::now().timestamp(),
            }
        }
    };

    if let Err(err) = state.account_sessions.save_for_account(&account.id, &session) {
        warn!(error = %err, "Failed to persist Google session in multi-account vault");
        let _ = app.emit(
            AUTH_EVENT_NAME,
            build_auth_state(&state, Some(format!("Failed saving session: {err}"))),
        );
        return;
    }

    if let Err(err) = state.db.upsert_account(&account) {
        warn!(error = %err, "Failed saving account profile to SQLite");
    }
    let _ = state.db.set_active_account_id(Some(&account.id));
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();

    let next_state = build_auth_state(&state, None);
    info!(
        account_id = %account.id,
        total_accounts = next_state.accounts.len(),
        is_premium = account.is_premium,
        "Emitting authenticated state to main window"
    );

    let _ = app.emit(AUTH_EVENT_NAME, next_state);
}

#[tauri::command]
pub async fn create_local_account(
    app: AppHandle,
    state: State<'_, AppState>,
    display_name: String,
    handle: Option<String>,
    avatar_url: Option<String>,
) -> Result<AuthState, String> {
    let trimmed = display_name.trim();
    if trimmed.is_empty() {
        return Err("Display name is required.".to_string());
    }
    if trimmed.chars().count() > 50 {
        return Err("Display name must be 50 characters or fewer.".to_string());
    }

    let account = state
        .db
        .create_local_account(trimmed, handle.as_deref(), avatar_url.as_deref())
        .map_err(|e| e.to_string())?;
    state
        .account_sessions
        .set_active_id(Some(&account.id))
        .map_err(|e| e.to_string())?;
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();

    let next_state = build_auth_state(&state, None);
    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!(account_id = %account.id, name = %account.display_name, "Created Local Account");
    Ok(next_state)
}

#[tauri::command]
pub async fn switch_account(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AuthState, String> {
    let account = state
        .db
        .get_account_by_id(&account_id)
        .map_err(|e| e.to_string())?;

    if account.as_ref().map(|a| a.is_local).unwrap_or(false) {
        state
            .account_sessions
            .set_active_id(Some(&account_id))
            .map_err(|e| e.to_string())?;
    } else {
        let found = state
            .account_sessions
            .set_active(&account_id)
            .map_err(|e| e.to_string())?;
        if !found {
            return Err(format!("No saved session found for account '{account_id}'."));
        }
    }

    state
        .db
        .set_active_account_id(Some(&account_id))
        .map_err(|e| e.to_string())?;
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();

    let next_state = build_auth_state(&state, None);
    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!(account_id = %account_id, "Switched active account");
    Ok(next_state)
}

#[tauri::command]
pub async fn remove_account(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AuthState, String> {
    let _ = state.account_sessions.remove_account(&account_id);
    state
        .db
        .delete_account(&account_id)
        .map_err(|e| e.to_string())?;
    let remaining = state.db.list_accounts().unwrap_or_default();
    let next_active = remaining.first().map(|a| a.id.clone());
    let _ = state.account_sessions.set_active_id(next_active.as_deref());
    let _ = state.db.set_active_account_id(next_active.as_deref());
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();

    let next_state = build_auth_state(&state, None);
    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!(removed = %account_id, next_active = ?next_active, "Removed saved account");
    Ok(next_state)
}

#[tauri::command]
pub async fn import_cookie_session(
    app: AppHandle,
    state: State<'_, AppState>,
    cookie_header: String,
) -> Result<AuthState, String> {
    let pairs: Vec<(String, String)> = cookie_header
        .split(';')
        .filter_map(|part| part.split_once('='))
        .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
        .collect();

    let session = GoogleSession::from_cookie_pairs(pairs).ok_or_else(|| {
        "Cookie string is missing required YouTube auth cookies (SAPISID and SID/SSID/HSID/LOGIN_INFO)."
            .to_string()
    })?;

    finalize_sign_in(&app, session).await;
    Ok(build_auth_state(&state, None))
}

#[tauri::command]
pub async fn refresh_account(state: State<'_, AppState>) -> Result<AuthState, String> {
    if state.db.is_active_account_local() {
        return Ok(build_auth_state(&state, None));
    }

    let session = state
        .session_store
        .load()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Not signed in".to_string())?;

    let account = state
        .auth_client
        .fetch_account_profile(&session)
        .await
        .map_err(|e| e.to_string())?;

    let _ = state.account_sessions.save_for_account(&account.id, &session);
    state.db.upsert_account(&account).map_err(|e| e.to_string())?;
    let _ = state.db.set_active_account_id(Some(&account.id));

    Ok(build_auth_state(&state, None))
}

#[tauri::command]
pub async fn sign_out(app: AppHandle, state: State<'_, AppState>) -> Result<AuthState, String> {
    state.account_sessions.clear_all().map_err(|e| e.to_string())?;
    state.db.clear_user_data().map_err(|e| e.to_string())?;
    state.cache.clear();

    let next_state = AuthState {
        is_authenticated: false,
        account: None,
        accounts: Vec::new(),
        has_keychain_session: false,
        error: None,
    };

    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!("Signed out of all saved accounts");
    Ok(next_state)
}
