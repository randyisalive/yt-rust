use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tracing::{debug, info};
use url::Url;
use yt_core::auth::YOUTUBE_ORIGIN;
use yt_core::{
    run_google_import, Account, GoogleImportOptions, GoogleImportProgress, GoogleImportStatus,
    GoogleSession,
};

use crate::AppState;

const IMPORT_AUTH_WINDOW_LABEL: &str = "google-import-auth";
const GOOGLE_LOGIN_URL: &str =
    "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&continue=https%3A%2F%2Fwww.youtube.com%2F";
const AUTH_EVENT_NAME: &str = "auth:state-changed";
const IMPORT_PROGRESS_EVENT: &str = "import:progress";

static IMPORT_FLOW_RUNNING: AtomicBool = AtomicBool::new(false);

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
    let account = state.db.get_active_account().ok().flatten();
    let accounts = state.db.list_accounts().unwrap_or_default();

    AuthState {
        is_authenticated: account.is_some(),
        account,
        accounts,
        has_keychain_session: false,
        error,
    }
}

#[tauri::command]
pub fn get_auth_state(state: State<'_, AppState>) -> Result<AuthState, String> {
    Ok(build_auth_state(&state, None))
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
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();

    let next_state = build_auth_state(&state, None);
    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!(account_id = %account.id, name = %account.display_name, "Created Local Account");
    Ok(next_state)
}

#[tauri::command]
pub async fn update_local_account(
    app: AppHandle,
    state: State<'_, AppState>,
    display_name: String,
    handle: Option<String>,
    avatar_url: Option<String>,
) -> Result<AuthState, String> {
    let active_id = state.db.active_account_scope();
    if active_id.is_empty() {
        return Err("No active local account.".to_string());
    }
    state
        .db
        .update_local_account_profile(&active_id, &display_name, handle.as_deref(), avatar_url.as_deref())
        .map_err(|e| e.to_string())?;

    let next_state = build_auth_state(&state, None);
    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    Ok(next_state)
}

#[tauri::command]
pub async fn switch_account(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AuthState, String> {
    let exists = state
        .db
        .get_account_by_id(&account_id)
        .map_err(|e| e.to_string())?
        .is_some();
    if !exists {
        return Err(format!("Local account '{account_id}' not found."));
    }

    state
        .db
        .set_active_account_id(Some(&account_id))
        .map_err(|e| e.to_string())?;
    state.cache.clear();

    let next_state = build_auth_state(&state, None);
    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!(account_id = %account_id, "Switched active local account");
    Ok(next_state)
}

#[tauri::command]
pub async fn remove_account(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AuthState, String> {
    state
        .db
        .delete_account(&account_id)
        .map_err(|e| e.to_string())?;
    let remaining = state.db.list_accounts().unwrap_or_default();
    let next_active = remaining.first().map(|a| a.id.clone());
    let _ = state.db.set_active_account_id(next_active.as_deref());
    state.cache.clear();

    let next_state = build_auth_state(&state, None);
    let _ = app.emit(AUTH_EVENT_NAME, next_state.clone());
    info!(removed = %account_id, next_active = ?next_active, "Removed local account");
    Ok(next_state)
}

#[tauri::command]
pub async fn sign_out(app: AppHandle, state: State<'_, AppState>) -> Result<AuthState, String> {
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
    info!("Cleared all local accounts");
    Ok(next_state)
}

// ---- Ephemeral One-Time Google Data Import (zero persistent cookies) ----

struct WebViewSnapshot {
    host: Option<String>,
    cookies: Vec<(String, String)>,
}

async fn read_import_auth_snapshot(app: &AppHandle) -> Option<WebViewSnapshot> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let app_clone = app.clone();

    let scheduled = app.run_on_main_thread(move || {
        let Some(win) = app_clone.get_webview_window(IMPORT_AUTH_WINDOW_LABEL) else {
            let _ = tx.send(None);
            return;
        };

        let host = win.url().ok().and_then(|u| u.host_str().map(|s| s.to_string()));
        let mut cookies_map = std::collections::BTreeMap::<String, String>::new();

        if let Ok(all) = win.cookies() {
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

        for raw_url in [
            "https://accounts.google.com",
            "https://youtube.com",
            "https://m.youtube.com",
            YOUTUBE_ORIGIN,
        ] {
            if let Ok(parsed) = Url::parse(raw_url) {
                if let Ok(list) = win.cookies_for_url(parsed) {
                    for c in list {
                        cookies_map.insert(c.name().to_string(), c.value().to_string());
                    }
                }
            }
        }

        let _ = tx.send(Some(WebViewSnapshot {
            host,
            cookies: cookies_map.into_iter().collect(),
        }));
    });

    if scheduled.is_err() {
        return None;
    }

    rx.await.ok().flatten()
}

#[tauri::command]
pub async fn start_google_import_auth(
    app: AppHandle,
    state: State<'_, AppState>,
    options: Option<GoogleImportOptions>,
) -> Result<(), String> {
    let account_id = state.db.active_account_scope();
    if account_id.is_empty() {
        return Err("Create a local account first before importing from Google.".to_string());
    }

    let Some(cancel) = state.google_import.try_start() else {
        return Err("A Google import is already running.".to_string());
    };

    if let Some(existing) = app.get_webview_window(IMPORT_AUTH_WINDOW_LABEL) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let login_url = Url::parse(GOOGLE_LOGIN_URL).map_err(|e| e.to_string())?;
    let auth_window = WebviewWindowBuilder::new(
        &app,
        IMPORT_AUTH_WINDOW_LABEL,
        WebviewUrl::External(login_url.clone()),
    )
    .title("One-Time Google Data Import — yt-rust")
    .inner_size(520.0, 680.0)
    .min_inner_size(420.0, 560.0)
    .center()
    .resizable(true)
    .build()
    .map_err(|e| {
        state.google_import.update(GoogleImportProgress {
            stage: "error".to_string(),
            message: format!("Failed to open Google import window: {e}"),
            running: false,
            error: Some(e.to_string()),
            ..Default::default()
        });
        format!("Failed to open Google import window: {e}")
    })?;

    // Start from a completely clean browsing slate.
    let _ = auth_window.clear_all_browsing_data();
    let _ = auth_window.navigate(login_url);

    if IMPORT_FLOW_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(());
    }

    let opts = options.unwrap_or_default();
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        info!("Started ephemeral Google import auth polling loop");
        let mut captured: Option<GoogleSession> = None;

        loop {
            if cancel.load(Ordering::SeqCst) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(650)).await;

            if app_handle.get_webview_window(IMPORT_AUTH_WINDOW_LABEL).is_none() {
                info!("Google import auth window closed before completion");
                break;
            }

            let Some(snapshot) = read_import_auth_snapshot(&app_handle).await else {
                break;
            };

            let on_youtube = snapshot
                .host
                .as_deref()
                .map(|h| h == "www.youtube.com" || h == "m.youtube.com" || h == "youtube.com")
                .unwrap_or(false);

            if !on_youtube {
                debug!(host = ?snapshot.host, "Import auth window not on YouTube yet");
                continue;
            }

            if let Some(session) = GoogleSession::from_cookie_pairs(snapshot.cookies) {
                info!(cookie_count = session.cookies.len(), "Captured ephemeral Google import cookies in memory");
                // Immediately clear all WebView cookies/storage and close the window.
                if let Some(win) = app_handle.get_webview_window(IMPORT_AUTH_WINDOW_LABEL) {
                    let _ = win.clear_all_browsing_data();
                    let _ = win.close();
                }
                captured = Some(session);
                break;
            }
        }

        if let Some(session) = captured {
            let st = app_handle.state::<AppState>();
            let emitter = app_handle.clone();
            let _summary = run_google_import(
                session,
                opts,
                account_id,
                st.db.clone(),
                st.cache.clone(),
                st.thumbnail_cache.clone(),
                st.auth_client.clone(),
                st.innertube.clone(),
                st.google_import.clone(),
                cancel,
                move |p| {
                    let _ = emitter.emit(IMPORT_PROGRESS_EVENT, p);
                },
            )
            .await;
            let _ = app_handle.emit(AUTH_EVENT_NAME, build_auth_state(&st, None));
        } else {
            let st = app_handle.state::<AppState>();
            let p = GoogleImportProgress {
                stage: "cancelled".to_string(),
                message: "Google import cancelled (no cookies stored).".to_string(),
                percent: 0,
                running: false,
                ..Default::default()
            };
            st.google_import.update(p.clone());
            let _ = app_handle.emit(IMPORT_PROGRESS_EVENT, p);
            if let Some(win) = app_handle.get_webview_window(IMPORT_AUTH_WINDOW_LABEL) {
                let _ = win.clear_all_browsing_data();
                let _ = win.close();
            }
        }

        IMPORT_FLOW_RUNNING.store(false, Ordering::SeqCst);
    });

    Ok(())
}

#[tauri::command]
pub async fn start_google_import_with_cookies(
    app: AppHandle,
    state: State<'_, AppState>,
    cookie_header: String,
    options: Option<GoogleImportOptions>,
) -> Result<(), String> {
    let account_id = state.db.active_account_scope();
    if account_id.is_empty() {
        return Err("Create a local account first before importing from Google.".to_string());
    }

    let pairs: Vec<(String, String)> = cookie_header
        .split(';')
        .filter_map(|part| part.split_once('='))
        .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
        .collect();

    let session = GoogleSession::from_cookie_pairs(pairs).ok_or_else(|| {
        "Cookie string is missing required YouTube auth cookies (SAPISID and SID/SSID/HSID/LOGIN_INFO)."
            .to_string()
    })?;

    let Some(cancel) = state.google_import.try_start() else {
        return Err("A Google import is already running.".to_string());
    };

    let db = state.db.clone();
    let cache = state.cache.clone();
    let thumb = state.thumbnail_cache.clone();
    let auth_client = state.auth_client.clone();
    let innertube = state.innertube.clone();
    let manager = state.google_import.clone();
    let opts = options.unwrap_or_default();
    let app_handle = app.clone();

    tauri::async_runtime::spawn(async move {
        let emitter = app_handle.clone();
        let _summary = run_google_import(
            session,
            opts,
            account_id,
            db,
            cache,
            thumb,
            auth_client,
            innertube,
            manager,
            cancel,
            move |p| {
                let _ = emitter.emit(IMPORT_PROGRESS_EVENT, p);
            },
        )
        .await;
        let st = app_handle.state::<AppState>();
        let _ = app_handle.emit(AUTH_EVENT_NAME, build_auth_state(&st, None));
    });

    Ok(())
}

#[tauri::command]
pub fn get_google_import_status(state: State<'_, AppState>) -> GoogleImportStatus {
    state.google_import.status(&state.db)
}

#[tauri::command]
pub fn cancel_google_import(state: State<'_, AppState>) -> bool {
    state.google_import.cancel()
}
