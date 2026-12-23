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
const AUTH_EVENT_NAME: &str = "auth:state-changed";

static AUTH_FLOW_RUNNING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthState {
    pub is_authenticated: bool,
    pub account: Option<Account>,
    pub has_keychain_session: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[tauri::command]
pub fn get_auth_state(state: State<'_, AppState>) -> Result<AuthState, String> {
    let has_keychain_session = state
        .session_store
        .load()
        .map(|opt| opt.is_some())
        .unwrap_or(false);
    let account = state.db.get_active_account().map_err(|e| e.to_string())?;

    Ok(AuthState {
        is_authenticated: has_keychain_session && account.is_some(),
        account,
        has_keychain_session,
        error: None,
    })
}

/// Snapshot of the auth WebView's current URL and relevant Google/YouTube cookies,
/// fetched safely on the OS main thread (required for reliable WKWebView cookie reads on macOS).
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

        // 1. Read ALL cookies in the WebView cookie store (avoids leading-dot domain mismatches in WKWebView).
        match win.cookies() {
            Ok(all) => {
                // First pass: google.com cookies
                for c in &all {
                    let domain = c.domain().unwrap_or("");
                    if domain.ends_with("google.com") {
                        cookies_map.insert(c.name().to_string(), c.value().to_string());
                    }
                }
                // Second pass: youtube.com cookies take precedence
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

        // 2. Also query explicit URL-scoped cookies as backup (e.g. Windows WebView2 / Linux WebKitGTK).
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

#[tauri::command]
pub async fn start_google_sign_in(app: AppHandle) -> Result<(), String> {
    // Focus existing auth window if already open.
    if let Some(existing) = app.get_webview_window(AUTH_WINDOW_LABEL) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let login_url = Url::parse(GOOGLE_LOGIN_URL).map_err(|e| e.to_string())?;
    let auth_window = WebviewWindowBuilder::new(
        &app,
        AUTH_WINDOW_LABEL,
        WebviewUrl::External(login_url),
    )
    .title("Sign in with Google — yt-rust")
    .inner_size(520.0, 680.0)
    .min_inner_size(420.0, 560.0)
    .center()
    .resizable(true)
    .build()
    .map_err(|e| format!("Failed to open Google sign-in window: {e}"))?;

    if AUTH_FLOW_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    let app_handle = app.clone();
    let _ = auth_window;

    tauri::async_runtime::spawn(async move {
        let mut logged_missing_cookies = false;
        let mut completed = false;

        info!("Started Google sign-in polling loop");

        loop {
            tokio::time::sleep(Duration::from_millis(650)).await;

            // Stop polling if user closed the sign-in window manually.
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
            let _ = app_handle.emit(
                AUTH_EVENT_NAME,
                AuthState {
                    is_authenticated: false,
                    account: None,
                    has_keychain_session: false,
                    error: None,
                },
            );
        }

        AUTH_FLOW_RUNNING.store(false, Ordering::SeqCst);
    });

    Ok(())
}

async fn finalize_sign_in(app: &AppHandle, session: GoogleSession) {
    let state = app.state::<AppState>();

    if let Err(err) = state.session_store.save(&session) {
        warn!(error = %err, "Failed to persist Google session in OS Keychain");
        let _ = app.emit(
            AUTH_EVENT_NAME,
            AuthState {
                is_authenticated: false,
                account: None,
                has_keychain_session: false,
                error: Some(format!("Failed saving session to Keychain: {err}")),
            },
        );
        return;
    }

    let account = match state.auth_client.fetch_account_profile(&session).await {
        Ok(acc) => acc,
        Err(err) => {
            warn!(error = %err, "Could not fetch full account profile immediately; using fallback");
            Account {
                id: "google-account".to_string(),
                display_name: "YouTube Account".to_string(),
                handle: None,
                avatar_url: None,
                is_premium: false,
                updated_at: chrono::Utc::now().timestamp(),
            }
        }
    };

    if let Err(err) = state.db.upsert_account(&account) {
        warn!(error = %err, "Failed saving account profile to SQLite");
    }

    info!(
        account_id = %account.id,
        is_premium = account.is_premium,
        "Emitting authenticated state to main window"
    );

    let _ = app.emit(
        AUTH_EVENT_NAME,
        AuthState {
            is_authenticated: true,
            account: Some(account),
            has_keychain_session: true,
            error: None,
        },
    );
}

#[tauri::command]
pub async fn refresh_account(state: State<'_, AppState>) -> Result<AuthState, String> {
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

    state.db.upsert_account(&account).map_err(|e| e.to_string())?;

    Ok(AuthState {
        is_authenticated: true,
        account: Some(account),
        has_keychain_session: true,
        error: None,
    })
}

#[tauri::command]
pub async fn sign_out(app: AppHandle, state: State<'_, AppState>) -> Result<AuthState, String> {
    state.session_store.clear().map_err(|e| e.to_string())?;
    state.db.clear_user_data().map_err(|e| e.to_string())?;
    state.cache.clear();

    let next_state = AuthState {
        is_authenticated: false,
        account: None,
        has_keychain_session: false,
        error: None,
    };

    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!("Signed out: cleared OS Keychain session, SQLite user tables, and L1 memory cache");
    Ok(next_state)
}
