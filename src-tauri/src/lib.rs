pub mod commands;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::Manager;
use tracing::{info, warn};
use tracing_appender::non_blocking::WorkerGuard;
use tracing_subscriber::EnvFilter;
use yt_core::{
    AuthClient, Database, InnerTubeClient, KeyringSessionStore, MemoryCache, SessionStore,
};

pub struct AppState {
    pub db: Database,
    pub cache: MemoryCache,
    pub auth_client: AuthClient,
    pub innertube: InnerTubeClient,
    pub session_store: Arc<dyn SessionStore>,
    pub data_dir: PathBuf,
    pub log_dir: PathBuf,
}

fn init_logging(log_dir: &PathBuf) -> Option<WorkerGuard> {
    if std::fs::create_dir_all(log_dir).is_err() {
        return None;
    }

    let file_appender = tracing_appender::rolling::daily(log_dir, "yt-rust.log");
    let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);

    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("yt_rust_lib=info,yt_core=info,warn"));

    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(non_blocking)
        .with_ansi(false)
        .try_init();

    Some(guard)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            let log_dir = data_dir.join("logs");

            let _log_guard = init_logging(&log_dir);
            if _log_guard.is_none() {
                warn!("File logging could not be initialized");
            }

            let db_path = data_dir.join("yt-rust.db");
            let db = Database::open(&db_path).expect("failed to initialize SQLite WAL database");
            let cache = MemoryCache::new();
            let auth_client = AuthClient::new();
            let innertube = InnerTubeClient::from_client(auth_client.inner_client().clone());
            let session_store: Arc<dyn SessionStore> = Arc::new(KeyringSessionStore::default());

            // Pre-warm DNS + TLS + HTTP/2 connection to YouTube before the WebView finishes mounting.
            let prewarm_client = innertube.clone();
            tauri::async_runtime::spawn(async move {
                prewarm_client.prewarm().await;
            });

            info!(
                version = env!("CARGO_PKG_VERSION"),
                git_sha = env!("YT_GIT_SHA"),
                data_dir = %data_dir.display(),
                "yt-rust backend initialized"
            );

            // Leak log guard for app lifetime so buffered logs flush cleanly until exit.
            if let Some(guard) = _log_guard {
                Box::leak(Box::new(guard));
            }

            app.manage(AppState {
                db,
                cache,
                auth_client,
                innertube,
                session_store,
                data_dir,
                log_dir,
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::get_app_info,
            commands::app::get_db_health,
            commands::app::get_cache_stats,
            commands::auth::get_auth_state,
            commands::auth::start_google_sign_in,
            commands::auth::refresh_account,
            commands::auth::sign_out,
            commands::feed::get_home_feed,
            commands::feed::load_more_home_feed,
        ])
        .run(tauri::generate_context!())
        .expect("error while running yt-rust");
}
