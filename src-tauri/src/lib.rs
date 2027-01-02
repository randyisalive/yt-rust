pub mod commands;
pub mod macos_native;

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{Manager, WindowEvent};
use tracing::{info, warn};
use tracing_appender::non_blocking::WorkerGuard;
use tracing_subscriber::EnvFilter;
use yt_core::{
    AccessLockManager, AuthClient, BandwidthTracker, Database, InnerTubeClient, MemoryCache,
    MultiAccountSessionStore, PlayerResolver, SessionStore, SmartCacheManager, StreamProxy,
    ThumbnailCache, WatchtimeSyncClient,
};

pub struct AppState {
    pub db: Database,
    pub cache: MemoryCache,
    pub thumbnail_cache: ThumbnailCache,
    pub auth_client: AuthClient,
    pub innertube: InnerTubeClient,
    pub player_resolver: PlayerResolver,
    pub watchtime_sync: WatchtimeSyncClient,
    pub stream_proxy: StreamProxy,
    pub smart_cache: SmartCacheManager,
    pub access_lock: AccessLockManager,
    pub bandwidth: BandwidthTracker,
    pub account_sessions: Arc<MultiAccountSessionStore>,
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

/// Resolves `<repo-root>/logs` when the source checkout exists and is writable,
/// falling back to the OS app data directory on standalone installs elsewhere.
fn resolve_log_dir(data_dir: &std::path::Path) -> PathBuf {
    if let Some(root) = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent() {
        if root.is_dir() {
            let candidate = root.join("logs");
            if std::fs::create_dir_all(&candidate).is_ok() {
                return candidate;
            }
        }
    }
    data_dir.join("logs")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            let log_dir = resolve_log_dir(&data_dir);
            let thumb_dir = data_dir.join("thumbnails");

            let _log_guard = init_logging(&log_dir);
            if _log_guard.is_none() {
                warn!("File logging could not be initialized");
            }

            let db_path = data_dir.join("yt-rust.db");
            let db = Database::open(&db_path).expect("failed to initialize SQLite WAL database");
            let _ = db.increment_counter("stat:app_launches");
            let cache = MemoryCache::new();
            let thumbnail_cache = ThumbnailCache::new(&thumb_dir, 200 * 1024 * 1024);

            let bandwidth = BandwidthTracker::new();
            let auth_client = AuthClient::new();
            let shared_http = auth_client.inner_client().clone();
            let innertube =
                InnerTubeClient::from_client(shared_http.clone()).with_bandwidth(bandwidth.clone());
            let player_resolver = PlayerResolver::from_client(shared_http.clone());
            let watchtime_sync = WatchtimeSyncClient::from_client(shared_http.clone());
            let stream_proxy = tauri::async_runtime::block_on(
                StreamProxy::start_optimized_with_bandwidth(bandwidth.clone()),
            )
            .expect("failed to start localhost stream proxy");
            let vault_path = data_dir.join("sessions.json");
            let legacy_path = data_dir.join("session.json");
            let account_sessions = Arc::new(MultiAccountSessionStore::open(
                vault_path,
                Some(legacy_path),
            ));
            let session_store: Arc<dyn SessionStore> = account_sessions.clone();

            // Pre-warm DNS + TLS + HTTP/2 connection to YouTube before the WebView finishes mounting.
            let prewarm_client = innertube.clone();
            tauri::async_runtime::spawn(async move {
                prewarm_client.prewarm().await;
            });

            info!(
                version = env!("CARGO_PKG_VERSION"),
                git_sha = env!("YT_GIT_SHA"),
                proxy = %stream_proxy.base_url(),
                data_dir = %data_dir.display(),
                "yt-rust backend initialized"
            );

            if let Some(guard) = _log_guard {
                Box::leak(Box::new(guard));
            }

            let video_cache_dir = data_dir.join("video_cache");
            stream_proxy.set_video_cache_dir(video_cache_dir.clone());
            let smart_cache = SmartCacheManager::new(
                db.clone(),
                player_resolver.clone(),
                video_cache_dir,
            );
            let access_lock = AccessLockManager::new(db.clone());

            #[cfg(debug_assertions)]
            {
                let dev_port: u16 = std::env::var("YT_DEV_API_PORT")
                    .ok()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(3010);
                let dev_addr: std::net::SocketAddr = ([127, 0, 0, 1], dev_port).into();
                let dev_api_state = yt_server::ServerState {
                    db: db.clone(),
                    cache: cache.clone(),
                    thumbnail_cache: thumbnail_cache.clone(),
                    auth_client: auth_client.clone(),
                    innertube: innertube.clone(),
                    player_resolver: player_resolver.clone(),
                    watchtime_sync: watchtime_sync.clone(),
                    stream_proxy: stream_proxy.clone(),
                    smart_cache: smart_cache.clone(),
                    access_lock: access_lock.clone(),
                    bandwidth: bandwidth.clone(),
                    account_sessions: account_sessions.clone(),
                    session_store: session_store.clone(),
                    data_dir: data_dir.clone(),
                    log_dir: log_dir.clone(),
                };
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = yt_server::serve_api(dev_api_state, dev_addr).await {
                        warn!(
                            %dev_addr,
                            error = %err,
                            "Dev HTTP API could not bind (another yt-server may already be running)"
                        );
                    }
                });
            }

            app.manage(AppState {
                db,
                cache,
                thumbnail_cache,
                auth_client,
                innertube,
                player_resolver,
                watchtime_sync,
                stream_proxy,
                smart_cache,
                access_lock,
                bandwidth,
                account_sessions,
                session_store,
                data_dir,
                log_dir,
            });

            // Background Smart Cache scheduler (AI 9router auto-downloads).
            let sc_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(20)).await;
                {
                    let st = sc_handle.state::<AppState>();
                    let cfg = st.smart_cache.load_config();
                    if cfg.enabled && cfg.auto_download_on_launch {
                        let sess = st.session_store.load().ok().flatten();
                        if let Err(err) = st.smart_cache.run_smart_download(sess, None).await {
                            warn!(error = %err, "Startup AI smart download failed");
                        }
                    }
                }
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(300)).await;
                    let st = sc_handle.state::<AppState>();
                    let cfg = st.smart_cache.load_config();
                    if !cfg.enabled || cfg.auto_interval_hours == 0 {
                        continue;
                    }
                    let interval_secs = (cfg.auto_interval_hours as i64) * 3600;
                    let last = st.smart_cache.last_run_at().unwrap_or(0);
                    if chrono::Utc::now().timestamp() - last >= interval_secs {
                        let sess = st.session_store.load().ok().flatten();
                        if let Err(err) = st.smart_cache.run_smart_download(sess, None).await {
                            warn!(error = %err, "Scheduled AI smart download failed");
                        }
                    }
                }
            });

            let media_state = commands::media::MediaState::default();
            commands::media::init_media_controls(app.handle(), &media_state);
            app.manage(media_state);
            app.manage(commands::pip::PipState::default());

            // Write baseline + periodic low-overhead resource & bandwidth logs (`resources.log`, `bandwidth.log`).
            let log_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                {
                    let state = log_handle.state::<AppState>();
                    let _ = commands::system::build_and_append_resource_log(&state, "startup", None).await;
                    let _ = state.bandwidth.append_log(&state.db, &state.log_dir, "startup");
                }
                let mut tick = 0u64;
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(30)).await;
                    tick += 1;
                    let st = log_handle.state::<AppState>();
                    let _ = st.bandwidth.flush_to_db(&st.db);
                    if tick % 10 == 0 {
                        let _ = commands::system::build_and_append_resource_log(&st, "periodic", None).await;
                        let _ = st.bandwidth.append_log(&st.db, &st.log_dir, "periodic");
                    }
                }
            });

            // Native macOS window vibrancy, AppKit menu bar & status bar tray.
            macos_native::apply_window_vibrancy(app);
            if let Err(err) = macos_native::setup_app_menu(app) {
                warn!(error = %err, "Failed to setup native menu bar");
            }
            if let Err(err) = macos_native::setup_tray(app) {
                warn!(error = %err, "Failed to setup status bar tray icon");
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == commands::pip::PIP_WINDOW_LABEL {
                if matches!(event, WindowEvent::Destroyed) {
                    commands::pip::handle_pip_window_destroyed(window.app_handle());
                }
                return;
            }
            // Standard macOS behavior: Cmd+W hides the main window to the Dock while keeping playback alive.
            #[cfg(target_os = "macos")]
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            commands::app::get_app_info,
            commands::app::get_db_health,
            commands::app::get_cache_stats,
            commands::app::get_changelog,
            commands::app::get_code_stats,
            commands::auth::get_auth_state,
            commands::auth::start_google_sign_in,
            commands::auth::add_google_account,
            commands::auth::create_local_account,
            commands::auth::switch_account,
            commands::auth::remove_account,
            commands::auth::import_cookie_session,
            commands::auth::refresh_account,
            commands::auth::sign_out,
            commands::feed::get_home_feed,
            commands::feed::load_more_home_feed,
            commands::player::resolve_video_player,
            commands::player::prefetch_video,
            commands::player::get_proxy_base_url,
            commands::player::get_proxy_stats,
            commands::player::get_preview_stream_url,
            commands::subscriptions::get_subscriptions_feed,
            commands::subscriptions::load_more_subscriptions_feed,
            commands::subscriptions::get_guide_channels,
            commands::subscriptions::get_channel_page,
            commands::subscriptions::generate_ai_channel_playlist,
            commands::subscriptions::delete_ai_channel_playlist,
            commands::subscriptions::set_channel_subscription,
            commands::history::get_watch_history,
            commands::history::report_watch_progress,
            commands::history::mark_video_watched,
            commands::history::remove_history_item,
            commands::history::get_video_progress,
            commands::discover::search_youtube,
            commands::discover::get_search_suggestions,
            commands::discover::get_library_playlist,
            commands::discover::rate_video,
            commands::discover::get_video_rating,
            commands::discover::get_video_comments,
            commands::discover::set_want_to_watch,
            commands::discover::get_want_to_watch,
            commands::discover::get_want_to_watch_ids,
            commands::discover::get_video_recommendations,
            commands::discover::add_muted_topic,
            commands::discover::remove_muted_topic,
            commands::discover::list_muted_topics,
            commands::media::update_now_playing,
            commands::media::clear_now_playing,
            commands::pip::get_pip_state,
            commands::pip::update_pip_time,
            commands::pip::open_native_pip,
            commands::pip::close_native_pip,
            commands::system::get_thumbnail_cache_stats,
            commands::system::get_user_stats,
            commands::system::record_video_open,
            commands::system::clear_app_cache,
            commands::system::log_resource_stats,
            commands::system::get_bandwidth_stats,
            commands::system::reset_bandwidth_stats,
            commands::system::check_videos_ai_batch,
            commands::system::report_video_ai,
            commands::system::flag_channel_ai,
            commands::system::list_flagged_ai_channels,
            commands::smart_cache::get_smart_cache_status,
            commands::smart_cache::save_smart_cache_config,
            commands::smart_cache::test_9router_connection,
            commands::smart_cache::run_smart_download,
            commands::smart_cache::cache_video_now,
            commands::smart_cache::delete_cached_video,
            commands::smart_cache::clear_smart_video_cache,
            commands::smart_cache::get_cached_video_url,
            commands::security::get_access_lock_status,
            commands::security::unlock_access_lock,
            commands::security::lock_access_now,
            commands::security::configure_access_lock,
            commands::security::disable_access_lock,
            commands::data::export_youtube_data,
            commands::data::export_subscriptions_csv,
            commands::data::import_youtube_data,
            commands::data::reset_local_account_data,
        ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building yt-rust");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        match event {
            tauri::RunEvent::Reopen { .. } => {
                macos_native::show_main_window(app_handle);
            }
            tauri::RunEvent::Opened { urls } => {
                macos_native::handle_deep_link_urls(app_handle, &urls);
            }
            _ => {}
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}
