use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tracing::{info, warn};
use url::Url;
use yt_core::auth::YOUTUBE_ORIGIN;
use yt_core::{Account, GoogleSession, SessionStore};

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
    })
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
    let window_for_task = auth_window.clone();

    tauri::async_runtime::spawn(async move {
        let yt_url = Url::parse(YOUTUBE_ORIGIN).expect("valid youtube origin");
        let google_url = Url::parse("https://accounts.google.com").expect("valid google origin");

        loop {
            tokio::time::sleep(Duration::from_millis(650)).await;

            // Stop polling if user closed the sign-in window manually.
            if app_handle.get_webview_window(AUTH_WINDOW_LABEL).is_none() {
                info!("Google sign-in window closed before completion");
                break;
            }

            let current_host = window_for_task
                .url()
                .ok()
                .and_then(|u| u.host_str().map(|s| s.to_string()));

            // Wait until Google redirects back to YouTube.
            let on_youtube = current_host
                .as_deref()
                .map(|h| h == "www.youtube.com" || h == "m.youtube.com" || h == "youtube.com")
                .unwrap_or(false);

            if !on_youtube {
                continue;
            }

            let mut pairs: Vec<(String, String)> = Vec::new();
            if let Ok(cookies) = window_for_task.cookies_for_url(yt_url.clone()) {
                for c in cookies {
                    pairs.push((c.name().to_string(), c.value().to_string()));
                }
            }
            if let Ok(cookies) = window_for_task.cookies_for_url(google_url.clone()) {
                for c in cookies {
                    pairs.push((c.name().to_string(), c.value().to_string()));
                }
            }

            if let Some(session) = GoogleSession::from_cookie_pairs(pairs) {
                info!("Captured authenticated YouTube session cookies");
                let _ = window_for_task.close();
                finalize_sign_in(&app_handle, session).await;
                break;
            }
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
                updated_at: 0,
            }
        }
    };

    if let Err(err) = state.db.upsert_account(&account) {
        warn!(error = %err, "Failed saving account profile to SQLite");
    }

    let _ = app.emit(
        AUTH_EVENT_NAME,
        AuthState {
            is_authenticated: true,
            account: Some(account),
            has_keychain_session: true,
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
    };

    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!("Signed out: cleared OS Keychain session, SQLite user tables, and L1 memory cache");
    Ok(next_state)
}

#[allow(dead_code)]
fn _assert_store_send_sync(_: &Arc<dyn SessionStore>) {}
