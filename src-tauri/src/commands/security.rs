use tauri::State;
use yt_core::AccessLockStatus;

use crate::AppState;

#[tauri::command]
pub fn get_access_lock_status(state: State<'_, AppState>) -> AccessLockStatus {
    state.access_lock.status_desktop()
}

#[tauri::command]
pub fn unlock_access_lock(
    state: State<'_, AppState>,
    secret: String,
) -> Result<AccessLockStatus, String> {
    state
        .access_lock
        .verify_and_unlock_desktop(&secret)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn lock_access_now(state: State<'_, AppState>) -> AccessLockStatus {
    state.access_lock.lock_desktop()
}

#[tauri::command]
pub fn configure_access_lock(
    state: State<'_, AppState>,
    current_secret: Option<String>,
    new_secret: String,
    mode: String,
    auto_lock_minutes: Option<u32>,
) -> Result<AccessLockStatus, String> {
    state
        .access_lock
        .configure(
            current_secret.as_deref(),
            &new_secret,
            &mode,
            auto_lock_minutes.unwrap_or(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(state.access_lock.status_desktop())
}

#[tauri::command]
pub fn disable_access_lock(
    state: State<'_, AppState>,
    current_secret: Option<String>,
) -> Result<AccessLockStatus, String> {
    state
        .access_lock
        .disable(current_secret.as_deref())
        .map_err(|e| e.to_string())?;
    Ok(state.access_lock.status_desktop())
}
