use tauri::State;
use yt_core::cache::db::CURRENT_SCHEMA_VERSION;
use yt_core::{AppInfo, CacheStats, DbHealth};

use crate::AppState;

#[tauri::command]
pub fn get_app_info(state: State<'_, AppState>) -> AppInfo {
    let version = env!("CARGO_PKG_VERSION").to_string();
    let git_sha = env!("YT_GIT_SHA").to_string();
    let build_profile = env!("YT_BUILD_PROFILE").to_string();
    let display_version = if build_profile == "debug" {
        format!("v{version}-dev+{git_sha}")
    } else {
        format!("v{version}")
    };

    AppInfo {
        name: "yt-rust".to_string(),
        version,
        display_version,
        git_sha,
        build_profile,
        build_date: env!("YT_BUILD_DATE").to_string(),
        target: env!("YT_TARGET").to_string(),
        data_dir: state.data_dir.display().to_string(),
        log_dir: state.log_dir.display().to_string(),
        schema_version: CURRENT_SCHEMA_VERSION,
    }
}

#[tauri::command]
pub fn get_db_health(state: State<'_, AppState>) -> Result<DbHealth, String> {
    state.db.health().map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn get_cache_stats(state: State<'_, AppState>) -> Result<CacheStats, String> {
    Ok(state.cache.stats().await)
}

#[tauri::command]
pub fn get_changelog() -> String {
    include_str!("../../../CHANGELOG.md").to_string()
}
