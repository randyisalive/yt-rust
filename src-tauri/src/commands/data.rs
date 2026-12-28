use serde_json::Value;
use tauri::State;
use yt_core::{
    export_subscriptions_csv as core_export_subs_csv, export_youtube_data as core_export_data,
    import_youtube_data_content, reset_local_account_data as core_reset_local_account_data,
    DataImportSummary, DataResetSummary, YoutubeDataExport,
};

use crate::AppState;

#[tauri::command]
pub fn export_youtube_data(
    state: State<'_, AppState>,
    preferences: Option<Value>,
) -> Result<YoutubeDataExport, String> {
    core_export_data(&state.db, preferences).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_subscriptions_csv(state: State<'_, AppState>) -> Result<String, String> {
    core_export_subs_csv(&state.db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_youtube_data(
    state: State<'_, AppState>,
    content: String,
    mode: Option<String>,
) -> Result<DataImportSummary, String> {
    let summary =
        import_youtube_data_content(&state.db, &content, mode.as_deref().unwrap_or("merge"))
            .map_err(|e| e.to_string())?;
    state.cache.clear();
    let _ = state.db.clear_active_feed_cache();
    Ok(summary)
}

#[tauri::command]
pub fn reset_local_account_data(state: State<'_, AppState>) -> Result<DataResetSummary, String> {
    let summary = core_reset_local_account_data(&state.db).map_err(|e| e.to_string())?;
    state.cache.clear();
    Ok(summary)
}
