use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};
use tracing::{info, warn};
use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::fmt::writer::MakeWriterExt;
use tracing_subscriber::EnvFilter;
use yt_core::player::proxy::{build_embed_html_for_origin, is_allowed_media_host, is_valid_video_id};
use yt_core::{
    export_subscriptions_csv, export_youtube_data, import_youtube_data_content,
    reset_local_account_data, AccessLockManager,
    Account, AppInfo, AuthClient, BandwidthCategory, BandwidthStats, BandwidthTracker, Database,
    FeedKind, GoogleSession, InnerTubeClient, MemoryCache, MultiAccountSessionStore,
    PlaybackStreamSet, PlayerResolver, SessionStore, SmartCacheConfig, SmartCacheManager,
    StreamProxy, ThumbnailCache, VideoSummary, WatchProgress, WatchtimeSyncClient,
};

#[derive(Clone)]
pub struct ServerState {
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthState {
    is_authenticated: bool,
    account: Option<Account>,
    accounts: Vec<Account>,
    has_keychain_session: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FeedResponse {
    videos: Vec<VideoSummary>,
    continuation: Option<String>,
    source: String,
    is_stale: bool,
    fetched_at: Option<i64>,
    latency_ms: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ResourceSnapshot {
    timestamp: String,
    app_version: String,
    rss_mb: f64,
    l1_feed_entries: u64,
    l1_player_entries: u64,
    l1_hits: u64,
    l1_misses: u64,
    l1_hit_rate_percent: f64,
    proxy_cached_chunks: u64,
    proxy_cached_mb: f64,
    proxy_hits: u64,
    proxy_misses: u64,
    proxy_hit_rate_percent: f64,
    proxy_prefetched_chunks: u64,
    proxy_bytes_served_mb: f64,
    estimated_saved_mb: f64,
    thumbnail_cache_files: u64,
    thumbnail_cache_mb: f64,
    sqlite_db_mb: f64,
    js_heap_mb: Option<f64>,
    log_file_path: String,
}

fn read_process_rss_mb() -> f64 {
    #[cfg(target_os = "linux")]
    if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
        for line in status.lines() {
            if let Some(rest) = line.strip_prefix("VmRSS:") {
                if let Some(kb_str) = rest.split_whitespace().next() {
                    if let Ok(kb) = kb_str.parse::<f64>() {
                        return (kb / 1024.0 * 10.0).round() / 10.0;
                    }
                }
            }
        }
    }
    let pid = std::process::id().to_string();
    if let Ok(out) = std::process::Command::new("ps")
        .args(["-o", "rss=", "-p", &pid])
        .output()
    {
        if out.status.success() {
            if let Ok(kb) = String::from_utf8_lossy(&out.stdout).trim().parse::<f64>() {
                return (kb / 1024.0 * 10.0).round() / 10.0;
            }
        }
    }
    0.0
}

fn build_auth_state(state: &ServerState, error: Option<String>) -> AuthState {
    let has_keychain_session = state
        .session_store
        .load()
        .map(|o| o.is_some())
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

fn api_err(code: StatusCode, msg: impl Into<String>) -> Response {
    (code, Json(serde_json::json!({ "error": msg.into() }))).into_response()
}

fn categorize_path(path: &str) -> BandwidthCategory {
    if path.starts_with("/api/") {
        BandwidthCategory::Api
    } else if path.starts_with("/stream/") {
        BandwidthCategory::Media
    } else if path.starts_with("/embed/") {
        BandwidthCategory::Embed
    } else {
        BandwidthCategory::Static
    }
}

async fn bandwidth_middleware(
    State(state): State<ServerState>,
    req: Request,
    next: Next,
) -> Response {
    let category = categorize_path(req.uri().path());
    let ingress_len = req
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);

    state.bandwidth.record_request();
    state.bandwidth.record_ingress(ingress_len);

    let resp = next.run(req).await;
    let egress_hint = resp
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);

    if egress_hint > 0 {
        state.bandwidth.record_egress(egress_hint, category);
    }
    resp
}

async fn append_resource_log(
    state: &ServerState,
    reason: &str,
    js_heap_mb: Option<f64>,
) -> ResourceSnapshot {
    let cache = state.cache.stats().await;
    let proxy = state.stream_proxy.stats();
    let thumbs = state.thumbnail_cache.stats();
    let db_bytes = state.db.health().map(|h| h.size_bytes).unwrap_or(0);
    let rss_mb = read_process_rss_mb();

    let saved_bytes = (cache.hits as f64) * 450_000.0 + (proxy.cache_hits as f64) * (1024.0 * 1024.0);
    let estimated_saved_mb = ((saved_bytes / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let proxy_cached_mb = ((proxy.cached_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let proxy_bytes_served_mb =
        ((proxy.bytes_served as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let thumb_mb = ((thumbs.total_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let db_mb = ((db_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let timestamp = chrono::Utc::now().to_rfc3339();
    let log_path = state.log_dir.join("resources.log");

    let snap = ResourceSnapshot {
        timestamp: timestamp.clone(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        rss_mb,
        l1_feed_entries: cache.feed_entries,
        l1_player_entries: cache.player_entries,
        l1_hits: cache.hits,
        l1_misses: cache.misses,
        l1_hit_rate_percent: (cache.hit_rate_percent * 10.0).round() / 10.0,
        proxy_cached_chunks: proxy.cached_chunks,
        proxy_cached_mb,
        proxy_hits: proxy.cache_hits,
        proxy_misses: proxy.cache_misses,
        proxy_hit_rate_percent: (proxy.hit_rate_percent * 10.0).round() / 10.0,
        proxy_prefetched_chunks: proxy.prefetched_chunks,
        proxy_bytes_served_mb,
        estimated_saved_mb,
        thumbnail_cache_files: thumbs.file_count,
        thumbnail_cache_mb: thumb_mb,
        sqlite_db_mb: db_mb,
        js_heap_mb: js_heap_mb.map(|h| (h * 10.0).round() / 10.0),
        log_file_path: log_path.display().to_string(),
    };

    if std::fs::create_dir_all(&state.log_dir).is_ok() {
        use std::io::Write;
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)
        {
            let heap_str = snap
                .js_heap_mb
                .map(|h| format!("{h:.1} MB"))
                .unwrap_or_else(|| "n/a".to_string());
            let _ = writeln!(
                file,
                "[{}] v{} ({}) | RSS: {:.1} MB | JS Heap: {} | L1 Cache: {:.1}% hit ({}h/{}m) | Proxy RAM: {:.2} MB | Disk Thumbs: {:.2} MB | SQLite WAL: {:.2} MB | Est. Network Saved: {:.2} MB",
                snap.timestamp,
                snap.app_version,
                reason,
                snap.rss_mb,
                heap_str,
                snap.l1_hit_rate_percent,
                snap.l1_hits,
                snap.l1_misses,
                snap.proxy_cached_mb,
                snap.thumbnail_cache_mb,
                snap.sqlite_db_mb,
                snap.estimated_saved_mb,
            );
        }
    }

    snap
}

fn open_rolling_log_appender(
    preferred_log_dir: PathBuf,
    data_dir: &std::path::Path,
) -> (PathBuf, Option<RollingFileAppender>) {
    let try_dir = |dir: &std::path::Path| -> std::io::Result<RollingFileAppender> {
        std::fs::create_dir_all(dir)?;
        RollingFileAppender::builder()
            .rotation(Rotation::DAILY)
            .filename_prefix("yt-rust-server.log")
            .build(dir)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))
    };

    match try_dir(&preferred_log_dir) {
        Ok(appender) => (preferred_log_dir, Some(appender)),
        Err(err) => {
            let fallback_dir = data_dir.join("logs");
            eprintln!(
                "warning: log dir {} is not writable ({err}); falling back to {}",
                preferred_log_dir.display(),
                fallback_dir.display()
            );
            match try_dir(&fallback_dir) {
                Ok(appender) => (fallback_dir, Some(appender)),
                Err(fallback_err) => {
                    eprintln!(
                        "warning: fallback log dir {} is not writable ({fallback_err}); logging to stdout only",
                        fallback_dir.display()
                    );
                    (fallback_dir, None)
                }
            }
        }
    }
}

fn init_logging(
    preferred_log_dir: PathBuf,
    data_dir: &std::path::Path,
) -> (PathBuf, Option<tracing_appender::non_blocking::WorkerGuard>) {
    let (resolved_dir, appender) = open_rolling_log_appender(preferred_log_dir, data_dir);
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("yt_server=info,yt_core=info,warn"));

    match appender {
        Some(file_appender) => {
            let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);
            let _ = tracing_subscriber::fmt()
                .with_env_filter(filter)
                .with_writer(std::io::stdout.and(non_blocking))
                .with_ansi(false)
                .try_init();
            (resolved_dir, Some(guard))
        }
        None => {
            let _ = tracing_subscriber::fmt()
                .with_env_filter(filter)
                .with_writer(std::io::stdout)
                .with_ansi(false)
                .try_init();
            (resolved_dir, None)
        }
    }
}

pub async fn run_standalone() {
    let host = std::env::var("YT_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let port: u16 = std::env::var("YT_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(3010);
    let data_dir = PathBuf::from(std::env::var("YT_DATA_DIR").unwrap_or_else(|_| "./data".to_string()));
    let log_dir = PathBuf::from(std::env::var("YT_LOG_DIR").unwrap_or_else(|_| "./logs".to_string()));
    let static_dir = PathBuf::from(std::env::var("YT_STATIC_DIR").unwrap_or_else(|_| "./dist".to_string()));

    let _ = std::fs::create_dir_all(&data_dir);
    let (log_dir, _log_guard) = init_logging(log_dir, &data_dir);

    let db = Database::open(data_dir.join("yt-rust.db")).expect("failed to open SQLite WAL db");
    let _ = db.increment_counter("stat:app_launches");
    let cache = MemoryCache::new();
    let thumbnail_cache = ThumbnailCache::new(data_dir.join("thumbnails"), 200 * 1024 * 1024);
    let bandwidth = BandwidthTracker::new();

    let auth_client = AuthClient::new();
    let shared_http = auth_client.inner_client().clone();
    let innertube = InnerTubeClient::from_client(shared_http.clone()).with_bandwidth(bandwidth.clone());
    let player_resolver = PlayerResolver::from_client(shared_http.clone());
    let watchtime_sync = WatchtimeSyncClient::from_client(shared_http.clone());
    let stream_proxy = StreamProxy::start_optimized_with_bandwidth(bandwidth.clone())
        .await
        .expect("failed to start internal stream proxy");

    let account_sessions = Arc::new(MultiAccountSessionStore::open(
        data_dir.join("sessions.json"),
        Some(data_dir.join("session.json")),
    ));
    let session_store: Arc<dyn SessionStore> = account_sessions.clone();
    let smart_cache = SmartCacheManager::new(
        db.clone(),
        player_resolver.clone(),
        data_dir.join("video_cache"),
    );
    let access_lock = AccessLockManager::new(db.clone());

    let prewarm = innertube.clone();
    tokio::spawn(async move {
        prewarm.prewarm().await;
    });

    let state = ServerState {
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
    };

    // Background Smart Cache scheduler (AI 9router auto-downloads).
    let sc_bg = state.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        let startup_cfg = sc_bg.smart_cache.load_config();
        if startup_cfg.enabled && startup_cfg.auto_download_on_launch {
            let sess = sc_bg.session_store.load().ok().flatten();
            if let Err(err) = sc_bg.smart_cache.run_smart_download(sess, None).await {
                warn!(error = %err, "Startup AI smart download failed");
            }
        }
        loop {
            tokio::time::sleep(Duration::from_secs(300)).await;
            let cfg = sc_bg.smart_cache.load_config();
            if !cfg.enabled || cfg.auto_interval_hours == 0 {
                continue;
            }
            let interval_secs = (cfg.auto_interval_hours as i64) * 3600;
            let last = sc_bg.smart_cache.last_run_at().unwrap_or(0);
            if chrono::Utc::now().timestamp() - last >= interval_secs {
                let sess = sc_bg.session_store.load().ok().flatten();
                if let Err(err) = sc_bg.smart_cache.run_smart_download(sess, None).await {
                    warn!(error = %err, "Scheduled AI smart download failed");
                }
            }
        }
    });

    // Background telemetry flush every 30s + log append every 5 min.
    let bg = state.clone();
    tokio::spawn(async move {
        let _ = append_resource_log(&bg, "startup", None).await;
        let _ = bg.bandwidth.append_log(&bg.db, &bg.log_dir, "startup");
        let mut tick = 0u64;
        loop {
            tokio::time::sleep(Duration::from_secs(30)).await;
            tick += 1;
            let _ = bg.bandwidth.flush_to_db(&bg.db);
            if tick % 10 == 0 {
                let _ = append_resource_log(&bg, "periodic", None).await;
                let _ = bg.bandwidth.append_log(&bg.db, &bg.log_dir, "periodic");
            }
        }
    });

    let app = build_router(state.clone(), Some(&static_dir));
    let log_dir_display = state.log_dir.display().to_string();

    let addr: SocketAddr = format!("{host}:{port}").parse().expect("invalid YT_HOST:YT_PORT");
    info!(%addr, static_dir = %static_dir.display(), "yt-rust headless server listening");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind server socket");
    println!(
        "yt-rust server listening on http://{addr} (static_dir={}, log_dir={})",
        static_dir.display(),
        log_dir_display
    );
    axum::serve(listener, app).await.expect("server exited unexpectedly");
}

pub async fn serve_api(state: ServerState, addr: SocketAddr) -> std::io::Result<()> {
    let app = build_router(state, None);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    info!(%addr, "yt-rust dev HTTP API listening");
    axum::serve(listener, app).await
}

pub fn build_router(state: ServerState, static_dir: Option<&std::path::Path>) -> Router {
    let api = Router::new()
        .route("/health", get(health_handler))
        .route("/app_info", get(app_info_handler))
        .route("/db_health", get(db_health_handler))
        .route("/cache_stats", get(cache_stats_handler))
        .route("/user_stats", get(user_stats_handler))
        .route("/thumbnail_cache_stats", get(thumb_stats_handler))
        .route("/bandwidth", get(bandwidth_handler))
        .route("/bandwidth/reset", post(bandwidth_reset_handler))
        .route("/resource_stats", post(resource_stats_handler))
        .route("/clear_cache", post(clear_cache_handler))
        .route("/record_video_open", post(record_video_open_handler))
        // Auth & Multi-Account
        .route("/auth", get(get_auth_handler))
        .route("/auth/local", post(create_local_account_handler))
        .route("/auth/import_cookies", post(import_cookies_handler))
        .route("/auth/switch", post(switch_account_handler))
        .route("/auth/remove", post(remove_account_handler))
        .route("/auth/refresh", post(refresh_account_handler))
        .route("/auth/sign_out", post(sign_out_handler))
        // Feeds & Channels
        .route("/feed/home", get(home_feed_handler))
        .route("/feed/home/more", post(home_more_handler))
        .route("/feed/subscriptions", get(subs_feed_handler))
        .route("/feed/subscriptions/more", post(subs_more_handler))
        .route("/guide", get(guide_handler))
        .route("/channel/{id}", get(channel_handler))
        .route("/channel/{id}/subscribe", post(channel_subscribe_handler))
        .route("/channel/{id}/ai_playlist", post(channel_ai_playlist_handler))
        .route(
            "/channel/{id}/ai_playlist/{playlist_id}",
            delete(channel_delete_ai_playlist_handler),
        )
        // History
        .route("/history", get(history_handler))
        .route("/history/progress", post(history_progress_handler))
        .route("/history/mark", post(history_mark_handler))
        .route("/history/progress/{id}", get(history_get_progress_handler))
        .route("/history/{id}", delete(history_remove_handler))
        // Discover / Library / Want to Watch / Muted Topics
        .route("/search", get(search_handler))
        .route("/search/suggestions", get(search_suggestions_handler))
        .route("/library/{id}", get(library_handler))
        .route("/rate", post(rate_handler))
        .route("/rate/{id}", get(get_rate_handler))
        .route("/comments/{id}", get(comments_handler))
        .route("/recommendations/{id}", get(recommendations_handler))
        .route("/want_to_watch", get(get_wtw_handler).post(set_wtw_handler))
        .route("/want_to_watch/ids", get(get_wtw_ids_handler))
        .route(
            "/muted_topics",
            get(list_muted_topics_handler)
                .post(add_muted_topic_handler)
                .delete(remove_muted_topic_handler),
        )
        // AI engine
        .route("/ai/check_batch", post(ai_check_batch_handler))
        .route("/ai/report", post(ai_report_handler))
        .route("/ai/flag_channel", post(ai_flag_channel_handler))
        .route("/ai/channels", get(ai_list_channels_handler))
        // Player & Preview
        .route("/player/{id}", get(player_handler))
        .route("/player/{id}/prefetch", post(prefetch_handler))
        .route("/preview/{id}", get(preview_handler))
        // Smart Video Cache (AI 9router)
        .route("/smart_cache/status", get(smart_cache_status_handler))
        .route("/smart_cache/config", post(smart_cache_config_handler))
        .route("/smart_cache/test_router", post(smart_cache_test_router_handler))
        .route("/smart_cache/run", post(smart_cache_run_handler))
        .route("/smart_cache/download", post(smart_cache_download_handler))
        .route("/smart_cache/clear", post(smart_cache_clear_handler))
        .route("/smart_cache/stream/{id}", get(smart_cache_stream_handler))
        .route("/smart_cache/{id}", delete(smart_cache_delete_handler))
        // Access Lock (PIN / Password)
        .route("/lock/status", get(lock_status_handler))
        .route("/lock/unlock", post(lock_unlock_handler))
        .route("/lock/lock", post(lock_logout_handler))
        .route("/lock/configure", post(lock_configure_handler))
        .route("/lock/disable", post(lock_disable_handler))
        // Import / Export YouTube Data
        .route("/data/export", post(data_export_handler))
        .route("/data/export_subscriptions_csv", get(data_export_csv_handler))
        .route("/data/import", post(data_import_handler))
        .route("/data/reset", post(data_reset_handler));

    let mut app = Router::new()
        .nest("/api", api)
        .route("/embed/{id}", get(embed_handler))
        .route("/stream/{token}", get(stream_passthrough_handler));

    if let Some(dir) = static_dir {
        app = app.merge(build_static_router(dir));
    }

    app.layer(middleware::from_fn_with_state(state.clone(), access_lock_middleware))
        .layer(middleware::from_fn_with_state(state.clone(), bandwidth_middleware))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

// =========================================================================
// System & Telemetry
// =========================================================================
async fn health_handler() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") }))
}

async fn app_info_handler(State(state): State<ServerState>) -> Json<AppInfo> {
    Json(AppInfo {
        name: "yt-rust-server".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        display_version: format!("v{}-server", env!("CARGO_PKG_VERSION")),
        git_sha: "docker".to_string(),
        build_profile: if cfg!(debug_assertions) { "debug" } else { "release" }.to_string(),
        build_date: chrono::Utc::now().format("%Y-%m-%d").to_string(),
        target: std::env::consts::ARCH.to_string(),
        data_dir: state.data_dir.display().to_string(),
        log_dir: state.log_dir.display().to_string(),
        schema_version: yt_core::cache::db::CURRENT_SCHEMA_VERSION,
    })
}

async fn db_health_handler(State(state): State<ServerState>) -> Response {
    match state.db.health() {
        Ok(h) => Json(h).into_response(),
        Err(e) => api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn cache_stats_handler(State(state): State<ServerState>) -> Json<yt_core::CacheStats> {
    Json(state.cache.stats().await)
}

async fn user_stats_handler(State(state): State<ServerState>) -> Response {
    match state.db.user_stats() {
        Ok(s) => Json(s).into_response(),
        Err(e) => api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn thumb_stats_handler(State(state): State<ServerState>) -> Json<yt_core::ThumbnailCacheStats> {
    Json(state.thumbnail_cache.stats())
}

async fn bandwidth_handler(State(state): State<ServerState>) -> Json<BandwidthStats> {
    Json(state.bandwidth.snapshot(&state.db, Some(&state.log_dir)))
}

async fn bandwidth_reset_handler(State(state): State<ServerState>) -> Response {
    match state.bandwidth.reset(&state.db) {
        Ok(()) => Json(state.bandwidth.snapshot(&state.db, Some(&state.log_dir))).into_response(),
        Err(e) => api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ResourceReq {
    reason: Option<String>,
    js_heap_mb: Option<f64>,
}

async fn resource_stats_handler(
    State(state): State<ServerState>,
    body: Option<Json<ResourceReq>>,
) -> Json<ResourceSnapshot> {
    let req = body.map(|b| b.0).unwrap_or_default();
    Json(append_resource_log(&state, req.reason.as_deref().unwrap_or("manual"), req.js_heap_mb).await)
}

async fn clear_cache_handler(State(state): State<ServerState>) -> Response {
    state.cache.clear();
    match state.db.clear_feed_cache() {
        Ok(()) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(e) => api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    }
}

async fn record_video_open_handler(State(state): State<ServerState>) -> Json<serde_json::Value> {
    let count = state.db.increment_counter("stat:videos_opened").unwrap_or(0);
    Json(serde_json::json!({ "count": count }))
}

// =========================================================================
// Auth & Multi-Account
// =========================================================================
async fn get_auth_handler(State(state): State<ServerState>) -> Json<AuthState> {
    Json(build_auth_state(&state, None))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportCookiesReq {
    cookie_header: String,
}

async fn import_cookies_handler(
    State(state): State<ServerState>,
    Json(req): Json<ImportCookiesReq>,
) -> Response {
    let pairs: Vec<(String, String)> = req
        .cookie_header
        .split(';')
        .filter_map(|p| p.split_once('='))
        .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
        .collect();

    let Some(session) = GoogleSession::from_cookie_pairs(pairs) else {
        return api_err(
            StatusCode::BAD_REQUEST,
            "Missing required YouTube cookies (SAPISID and SID/SSID/HSID/LOGIN_INFO).",
        );
    };

    let account = match state.auth_client.fetch_account_profile(&session).await {
        Ok(acc) => acc,
        Err(err) => {
            warn!(error = %err, "Failed fetching profile from imported cookies");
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
        return api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }
    let _ = state.db.upsert_account(&account);
    let _ = state.db.set_active_account_id(Some(&account.id));
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();

    Json(build_auth_state(&state, None)).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateLocalAccountReq {
    display_name: String,
    handle: Option<String>,
    avatar_url: Option<String>,
}

async fn create_local_account_handler(
    State(state): State<ServerState>,
    Json(req): Json<CreateLocalAccountReq>,
) -> Response {
    let trimmed = req.display_name.trim();
    if trimmed.is_empty() {
        return api_err(StatusCode::BAD_REQUEST, "Display name is required.");
    }
    if trimmed.chars().count() > 50 {
        return api_err(
            StatusCode::BAD_REQUEST,
            "Display name must be 50 characters or fewer.",
        );
    }

    let account = match state.db.create_local_account(
        trimmed,
        req.handle.as_deref(),
        req.avatar_url.as_deref(),
    ) {
        Ok(a) => a,
        Err(e) => return api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };
    let _ = state.account_sessions.set_active_id(Some(&account.id));
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();
    Json(build_auth_state(&state, None)).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccountIdReq {
    account_id: String,
}

async fn switch_account_handler(
    State(state): State<ServerState>,
    Json(req): Json<AccountIdReq>,
) -> Response {
    let account = state.db.get_account_by_id(&req.account_id).ok().flatten();
    if account.as_ref().map(|a| a.is_local).unwrap_or(false) {
        if let Err(e) = state.account_sessions.set_active_id(Some(&req.account_id)) {
            return api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }
    } else {
        match state.account_sessions.set_active(&req.account_id) {
            Ok(true) => {}
            Ok(false) => return api_err(StatusCode::NOT_FOUND, "Account session not found"),
            Err(e) => return api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        }
    }

    let _ = state.db.set_active_account_id(Some(&req.account_id));
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();
    Json(build_auth_state(&state, None)).into_response()
}

async fn remove_account_handler(
    State(state): State<ServerState>,
    Json(req): Json<AccountIdReq>,
) -> Response {
    let _ = state.account_sessions.remove_account(&req.account_id);
    let _ = state.db.delete_account(&req.account_id);
    let remaining = state.db.list_accounts().unwrap_or_default();
    let next_active = remaining.first().map(|a| a.id.clone());
    let _ = state.account_sessions.set_active_id(next_active.as_deref());
    let _ = state.db.set_active_account_id(next_active.as_deref());
    let _ = state.db.clear_active_feed_cache();
    state.cache.clear();
    Json(build_auth_state(&state, None)).into_response()
}

async fn refresh_account_handler(State(state): State<ServerState>) -> Response {
    if state.db.is_active_account_local() {
        return Json(build_auth_state(&state, None)).into_response();
    }
    let Ok(Some(session)) = state.session_store.load() else {
        return api_err(StatusCode::UNAUTHORIZED, "Not signed in");
    };
    match state.auth_client.fetch_account_profile(&session).await {
        Ok(account) => {
            let _ = state.account_sessions.save_for_account(&account.id, &session);
            let _ = state.db.upsert_account(&account);
            let _ = state.db.set_active_account_id(Some(&account.id));
            Json(build_auth_state(&state, None)).into_response()
        }
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn sign_out_handler(State(state): State<ServerState>) -> Json<AuthState> {
    let _ = state.account_sessions.clear_all();
    let _ = state.db.clear_user_data();
    state.cache.clear();
    Json(AuthState {
        is_authenticated: false,
        account: None,
        accounts: Vec::new(),
        has_keychain_session: false,
        error: None,
    })
}

// =========================================================================
// Feeds & Channels
// =========================================================================
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RefreshQuery {
    force_refresh: Option<bool>,
}

const HOME_STALE_AFTER_SECS: i64 = 120;

async fn home_feed_handler(
    State(state): State<ServerState>,
    Query(q): Query<RefreshQuery>,
) -> Response {
    let start = Instant::now();
    let force = q.force_refresh.unwrap_or(false);
    let session = state.session_store.load().ok().flatten();
    let is_local = state.db.is_active_account_local();
    if session.is_none() && !is_local {
        return Json(FeedResponse {
            videos: Vec::new(),
            continuation: None,
            source: "empty".to_string(),
            is_stale: false,
            fetched_at: None,
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
        .into_response();
    }

    if !force {
        if let Ok((videos, cont, fetched)) = state.db.load_feed_page(FeedKind::Home, "", 120) {
            if !videos.is_empty() {
                let fetched_ts = fetched.unwrap_or(0);
                let is_stale = (chrono::Utc::now().timestamp() - fetched_ts) > HOME_STALE_AFTER_SECS;
                if is_stale {
                    let bg_state = state.clone();
                    tokio::spawn(async move {
                        let bg_session = bg_state.session_store.load().ok().flatten();
                        let bg_res = if let Some(sess) = bg_session {
                            bg_state.innertube.fetch_home(Some(&sess), None).await
                        } else if bg_state.db.is_active_account_local() {
                            let active_id = bg_state.db.active_account_scope();
                            let subs = bg_state
                                .db
                                .load_local_subscriptions(&active_id)
                                .unwrap_or_default();
                            let signals = bg_state
                                .db
                                .build_local_feed_signals(&active_id)
                                .unwrap_or_default();
                            bg_state
                                .innertube
                                .fetch_local_home_feed_ranked(&subs, &signals, None)
                                .await
                        } else {
                            return;
                        };
                        if let Ok(mut page) = bg_res {
                            for v in &mut page.videos {
                                if let Ok(Some(wp)) = bg_state.db.get_watch_progress(&v.id) {
                                    v.percent_watched = wp.percent.max(v.percent_watched);
                                }
                            }
                            let _ = bg_state.db.save_feed_page(
                                FeedKind::Home,
                                "",
                                &page.videos,
                                page.continuation.as_deref(),
                                page.fetched_at,
                                false,
                            );
                        }
                    });
                }
                return Json(FeedResponse {
                    videos,
                    continuation: cont,
                    source: "sqlite".to_string(),
                    is_stale,
                    fetched_at: fetched,
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                })
                .into_response();
            }
        }
    }

    let result = if let Some(sess) = session {
        state.innertube.fetch_home(Some(&sess), None).await
    } else {
        let active_id = state.db.active_account_scope();
        let subs = state.db.load_local_subscriptions(&active_id).unwrap_or_default();
        let signals = state.db.build_local_feed_signals(&active_id).unwrap_or_default();
        state
            .innertube
            .fetch_local_home_feed_ranked(&subs, &signals, None)
            .await
    };

    match result {
        Ok(mut page) => {
            for v in &mut page.videos {
                if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
                    v.percent_watched = wp.percent.max(v.percent_watched);
                }
            }
            let _ = state.db.save_feed_page(
                FeedKind::Home,
                "",
                &page.videos,
                page.continuation.as_deref(),
                page.fetched_at,
                false,
            );
            Json(FeedResponse {
                videos: page.videos,
                continuation: page.continuation,
                source: "network".to_string(),
                is_stale: false,
                fetched_at: Some(page.fetched_at),
                latency_ms: start.elapsed().as_secs_f64() * 1000.0,
            })
            .into_response()
        }
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

#[derive(Deserialize)]
struct ContinuationReq {
    continuation: String,
}

async fn home_more_handler(
    State(state): State<ServerState>,
    Json(req): Json<ContinuationReq>,
) -> Response {
    let start = Instant::now();
    let session = state.session_store.load().ok().flatten();
    let result = if let Some(sess) = session {
        state
            .innertube
            .fetch_home(Some(&sess), Some(&req.continuation))
            .await
    } else if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let subs = state.db.load_local_subscriptions(&active_id).unwrap_or_default();
        let signals = state.db.build_local_feed_signals(&active_id).unwrap_or_default();
        state
            .innertube
            .fetch_local_home_feed_ranked(&subs, &signals, Some(&req.continuation))
            .await
    } else {
        return api_err(StatusCode::UNAUTHORIZED, "Not signed in");
    };

    match result {
        Ok(mut page) => {
            for v in &mut page.videos {
                if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
                    v.percent_watched = wp.percent.max(v.percent_watched);
                }
            }
            let _ = state.db.save_feed_page(
                FeedKind::Home,
                "",
                &page.videos,
                page.continuation.as_deref(),
                page.fetched_at,
                true,
            );
            Json(FeedResponse {
                videos: page.videos,
                continuation: page.continuation,
                source: "network".to_string(),
                is_stale: false,
                fetched_at: Some(page.fetched_at),
                latency_ms: start.elapsed().as_secs_f64() * 1000.0,
            })
            .into_response()
        }
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn subs_feed_handler(
    State(state): State<ServerState>,
    Query(q): Query<RefreshQuery>,
) -> Response {
    let start = Instant::now();
    let force = q.force_refresh.unwrap_or(false);
    let session = state.session_store.load().ok().flatten();
    let is_local = state.db.is_active_account_local();
    if session.is_none() && !is_local {
        return Json(FeedResponse {
            videos: Vec::new(),
            continuation: None,
            source: "empty".to_string(),
            is_stale: false,
            fetched_at: None,
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
        .into_response();
    }

    if !force {
        if let Ok((videos, cont, fetched)) =
            state.db.load_feed_page(FeedKind::Subscriptions, "", 120)
        {
            if !videos.is_empty() {
                return Json(FeedResponse {
                    videos,
                    continuation: cont,
                    source: "sqlite".to_string(),
                    is_stale: false,
                    fetched_at: fetched,
                    latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                })
                .into_response();
            }
        }
    }

    let result = if let Some(sess) = session {
        state.innertube.fetch_subscriptions(&sess, None).await
    } else {
        let active_id = state.db.active_account_scope();
        let subs = state.db.load_local_subscriptions(&active_id).unwrap_or_default();
        state.innertube.fetch_local_subscriptions_feed(&subs).await
    };

    match result {
        Ok(mut page) => {
            for v in &mut page.videos {
                if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
                    v.percent_watched = wp.percent.max(v.percent_watched);
                }
            }
            let _ = state.db.save_feed_page(
                FeedKind::Subscriptions,
                "",
                &page.videos,
                page.continuation.as_deref(),
                page.fetched_at,
                false,
            );
            Json(FeedResponse {
                videos: page.videos,
                continuation: page.continuation,
                source: "network".to_string(),
                is_stale: false,
                fetched_at: Some(page.fetched_at),
                latency_ms: start.elapsed().as_secs_f64() * 1000.0,
            })
            .into_response()
        }
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn subs_more_handler(
    State(state): State<ServerState>,
    Json(req): Json<ContinuationReq>,
) -> Response {
    let start = Instant::now();
    if state.db.is_active_account_local() {
        return Json(FeedResponse {
            videos: Vec::new(),
            continuation: None,
            source: "empty".to_string(),
            is_stale: false,
            fetched_at: None,
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
        .into_response();
    }
    let Ok(Some(session)) = state.session_store.load() else {
        return api_err(StatusCode::UNAUTHORIZED, "Not signed in");
    };
    match state
        .innertube
        .fetch_subscriptions(&session, Some(&req.continuation))
        .await
    {
        Ok(page) => {
            let _ = state.db.save_feed_page(
                FeedKind::Subscriptions,
                "",
                &page.videos,
                page.continuation.as_deref(),
                page.fetched_at,
                true,
            );
            Json(FeedResponse {
                videos: page.videos,
                continuation: page.continuation,
                source: "network".to_string(),
                is_stale: false,
                fetched_at: Some(page.fetched_at),
                latency_ms: start.elapsed().as_secs_f64() * 1000.0,
            })
            .into_response()
        }
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn guide_handler(
    State(state): State<ServerState>,
    Query(q): Query<RefreshQuery>,
) -> Response {
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let mut channels = state
            .db
            .load_local_subscriptions(&active_id)
            .unwrap_or_default();
        for ch in &mut channels {
            if yt_core::is_placeholder_channel_title(&ch.title, &ch.id) {
                if let Ok(page) = state
                    .innertube
                    .fetch_channel(None, &ch.id, "videos", None)
                    .await
                {
                    if !yt_core::is_placeholder_channel_title(&page.channel.title, &ch.id) {
                        ch.title = page.channel.title.clone();
                        ch.handle = page.channel.handle.clone().or(ch.handle.clone());
                        ch.avatar_url = page.channel.avatar_url.clone().or(ch.avatar_url.clone());
                        ch.banner_url = page.channel.banner_url.clone().or(ch.banner_url.clone());
                        ch.is_subscribed = true;
                        let _ = state.db.save_local_subscription(&active_id, ch);
                    }
                }
            }
        }
        return Json(channels).into_response();
    }
    let force = q.force_refresh.unwrap_or(false);
    if !force {
        if let Ok(cached) = state.db.load_subscribed_channels() {
            if !cached.is_empty() {
                return Json(cached).into_response();
            }
        }
    }
    let Ok(Some(session)) = state.session_store.load() else {
        return Json(Vec::<yt_core::Channel>::new()).into_response();
    };
    match state.innertube.fetch_guide_channels(&session).await {
        Ok(channels) => {
            let _ = state.db.save_subscribed_channels(&channels);
            Json(channels).into_response()
        }
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

#[derive(Deserialize, Default)]
struct ChannelQuery {
    tab: Option<String>,
    continuation: Option<String>,
}

async fn channel_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
    Query(q): Query<ChannelQuery>,
) -> Response {
    let session = state.session_store.load().ok().flatten();
    let tab = q.tab.as_deref().unwrap_or("videos");
    match state
        .innertube
        .fetch_channel(session.as_ref(), &id, tab, q.continuation.as_deref())
        .await
    {
        Ok(mut page) => {
            if yt_core::is_placeholder_channel_title(&page.channel.title, &id) {
                if let Ok(Some(cached)) = state.db.get_cached_channel(&id) {
                    if !yt_core::is_placeholder_channel_title(&cached.title, &id) {
                        page.channel.title = cached.title;
                    }
                    if page.channel.avatar_url.is_none() {
                        page.channel.avatar_url = cached.avatar_url;
                    }
                    if page.channel.handle.is_none() {
                        page.channel.handle = cached.handle;
                    }
                    if page.channel.banner_url.is_none() {
                        page.channel.banner_url = cached.banner_url;
                    }
                }
            }
            if state.db.is_active_account_local() {
                let active_id = state.db.active_account_scope();
                let is_sub = state.db.is_local_subscribed(&active_id, &id).unwrap_or(false);
                page.channel.is_subscribed = is_sub;
                if is_sub {
                    let _ = state.db.save_local_subscription(&active_id, &page.channel);
                }
            }
            let _ = state.db.save_subscribed_channels(&[page.channel.clone()]);
            for v in &mut page.videos {
                if let Ok(Some(wp)) = state.db.get_watch_progress(&v.id) {
                    v.percent_watched = wp.percent.max(v.percent_watched);
                }
            }
            let total = if tab == "playlists" {
                page.playlists.len()
            } else {
                page.videos.len()
            };
            let watched = page.videos.iter().filter(|v| v.percent_watched >= 85).count();
            let ai_playlists = state.db.list_ai_channel_playlists(&id).unwrap_or_default();
            Json(serde_json::json!({
                "channel": page.channel,
                "videos": page.videos,
                "playlists": page.playlists,
                "aiPlaylists": ai_playlists,
                "continuation": page.continuation,
                "tab": tab,
                "watchedCount": watched,
                "totalCount": total,
            }))
            .into_response()
        }
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct GenerateAiPlaylistReq {
    channel_title: Option<String>,
    prompt: Option<String>,
    language: Option<String>,
}

async fn channel_ai_playlist_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
    Json(req): Json<GenerateAiPlaylistReq>,
) -> Response {
    let session = state.session_store.load().ok().flatten();
    let mut candidates = state
        .db
        .list_channel_cached_videos(&id, 50)
        .unwrap_or_default();
    let mut title = req
        .channel_title
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Channel".to_string());

    if candidates.len() < 5 {
        if let Ok(vid_page) = state
            .innertube
            .fetch_channel(session.as_ref(), &id, "videos", None)
            .await
        {
            if title == "Channel" && !vid_page.channel.title.is_empty() {
                title = vid_page.channel.title;
            }
            let mut seen: std::collections::HashSet<String> =
                candidates.iter().map(|v| v.id.clone()).collect();
            for v in vid_page.videos {
                if !v.is_live && !v.is_short && seen.insert(v.id.clone()) {
                    let _ = state.db.upsert_video_metadata(&v);
                    candidates.push(v);
                }
            }
        }
    }

    match state
        .smart_cache
        .generate_ai_channel_playlist(
            &id,
            &title,
            &candidates,
            req.prompt.as_deref(),
            req.language.as_deref(),
        )
        .await
    {
        Ok(pl) => Json(pl).into_response(),
        Err(err) => api_err(StatusCode::BAD_GATEWAY, err.to_string()),
    }
}

async fn channel_delete_ai_playlist_handler(
    State(state): State<ServerState>,
    Path((channel_id, playlist_id)): Path<(String, String)>,
) -> Response {
    match state
        .db
        .delete_ai_channel_playlist(&channel_id, &playlist_id)
    {
        Ok(list) => Json(list).into_response(),
        Err(err) => api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

#[derive(Deserialize)]
struct SubscribeReq {
    subscribe: bool,
}

async fn channel_subscribe_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
    Json(req): Json<SubscribeReq>,
) -> Response {
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        if req.subscribe {
            let channel = match state.db.get_cached_channel(&id).ok().flatten() {
                Some(ch) => ch,
                None => state
                    .innertube
                    .fetch_channel(None, &id, "videos", None)
                    .await
                    .map(|p| p.channel)
                    .unwrap_or_else(|_| yt_core::Channel {
                        id: id.clone(),
                        title: id.clone(),
                        handle: None,
                        avatar_url: None,
                        banner_url: None,
                        subscriber_count_text: None,
                        is_subscribed: true,
                        has_new_content: false,
                        is_live: false,
                        updated_at: chrono::Utc::now().timestamp(),
                    }),
            };
            if let Err(e) = state.db.save_local_subscription(&active_id, &channel) {
                return api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
            }
        } else if let Err(e) = state.db.remove_local_subscription(&active_id, &id) {
            return api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }
        let _ = state.db.clear_feed_cache();
        state.cache.clear();
        return Json(req.subscribe).into_response();
    }

    let Ok(Some(session)) = state.session_store.load() else {
        return api_err(StatusCode::UNAUTHORIZED, "Not signed in");
    };
    match state
        .innertube
        .set_channel_subscription(&session, &id, req.subscribe)
        .await
    {
        Ok(()) => Json(req.subscribe).into_response(),
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

// =========================================================================
// History
// =========================================================================
async fn history_handler(State(state): State<ServerState>) -> Response {
    let local = state.db.list_recent_watch_history(120).unwrap_or_default();
    let mut groups = Vec::new();
    if let Ok(Some(session)) = state.session_store.load() {
        if let Ok(page) = state.innertube.fetch_history(&session, None).await {
            groups = page.groups;
        }
    }
    if groups.is_empty() {
        return Json(yt_core::group_local_watch_history(local)).into_response();
    }
    if !local.is_empty() {
        let mut seen = std::collections::HashSet::new();
        for g in &groups {
            for v in &g.videos {
                seen.insert(v.id.clone());
            }
        }
        let local_only: Vec<VideoSummary> = local.into_iter().filter(|v| !seen.contains(&v.id)).collect();
        if !local_only.is_empty() {
            groups.insert(
                0,
                yt_core::HistoryGroup {
                    label: "Watched in yt-rust".to_string(),
                    videos: local_only,
                },
            );
        }
    }
    Json(groups).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProgressReq {
    video_id: String,
    channel_id: Option<String>,
    title: Option<String>,
    channel_title: Option<String>,
    thumbnail_url: Option<String>,
    duration_text: Option<String>,
    watched_seconds: u64,
    duration_seconds: u64,
    watchtime_url: Option<String>,
    is_final: bool,
}

async fn history_progress_handler(
    State(state): State<ServerState>,
    Json(req): Json<ProgressReq>,
) -> Response {
    let now = chrono::Utc::now().timestamp();
    let percent = if req.duration_seconds > 0 {
        ((req.watched_seconds as f64 / req.duration_seconds as f64) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u8
    } else {
        0
    };
    let progress = WatchProgress {
        video_id: req.video_id.clone(),
        channel_id: req.channel_id.clone(),
        watched_seconds: req.watched_seconds,
        duration_seconds: req.duration_seconds,
        percent,
        is_watched: percent >= 85,
        last_watched_at: now,
        synced_to_google: false,
    };

    if let Some(title) = req.title.clone() {
        let _ = state.db.upsert_video_metadata(&VideoSummary {
            id: req.video_id.clone(),
            channel_id: req.channel_id.clone(),
            channel_title: req.channel_title,
            channel_avatar_url: None,
            title,
            thumbnail_url: req.thumbnail_url,
            duration_seconds: if req.duration_seconds > 0 {
                Some(req.duration_seconds)
            } else {
                None
            },
            duration_text: req.duration_text,
            view_count_text: None,
            published_text: None,
            is_live: false,
            is_short: false,
            percent_watched: percent,
            is_ai_generated: false,
            ai_score: 0,
            ai_reasons: None,
            user_ai_report: 0,
            updated_at: now,
        });
    }
    let _ = state.db.upsert_watch_progress(&progress);

    if let (Some(url), Ok(Some(session))) = (req.watchtime_url, state.session_store.load()) {
        let _ = state
            .watchtime_sync
            .send_watchtime(&session, &url, req.watched_seconds, req.duration_seconds, req.is_final)
            .await;
    }

    Json(progress).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MarkWatchedReq {
    video_id: String,
    channel_id: Option<String>,
    duration_seconds: u64,
    watched: bool,
}

async fn history_mark_handler(
    State(state): State<ServerState>,
    Json(req): Json<MarkWatchedReq>,
) -> Response {
    let progress = WatchProgress {
        video_id: req.video_id,
        channel_id: req.channel_id,
        watched_seconds: if req.watched { req.duration_seconds } else { 0 },
        duration_seconds: req.duration_seconds,
        percent: if req.watched { 100 } else { 0 },
        is_watched: req.watched,
        last_watched_at: chrono::Utc::now().timestamp(),
        synced_to_google: false,
    };
    let _ = state.db.upsert_watch_progress(&progress);
    Json(progress).into_response()
}

async fn history_get_progress_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
) -> Json<Option<WatchProgress>> {
    Json(state.db.get_watch_progress(&id).ok().flatten())
}

async fn history_remove_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
) -> Json<serde_json::Value> {
    let _ = state.db.remove_watch_progress(&id);
    Json(serde_json::json!({ "ok": true }))
}

// =========================================================================
// Search, Library, Comments, Recommendations, Want to Watch, Muted Topics
// =========================================================================
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchQuery {
    query: String,
    filter_params: Option<String>,
    continuation: Option<String>,
}

async fn search_handler(
    State(state): State<ServerState>,
    Query(q): Query<SearchQuery>,
) -> Response {
    let start = Instant::now();
    let session = state.session_store.load().ok().flatten();
    match state
        .innertube
        .search(
            session.as_ref(),
            &q.query,
            q.filter_params.as_deref(),
            q.continuation.as_deref(),
        )
        .await
    {
        Ok(page) => Json(FeedResponse {
            videos: page.videos,
            continuation: page.continuation,
            source: "network".to_string(),
            is_stale: false,
            fetched_at: Some(page.fetched_at),
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
        .into_response(),
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

#[derive(Deserialize)]
struct SuggestQuery {
    query: String,
}

async fn search_suggestions_handler(
    State(state): State<ServerState>,
    Query(q): Query<SuggestQuery>,
) -> Json<Vec<String>> {
    Json(state.innertube.search_suggestions(&q.query).await.unwrap_or_default())
}

async fn library_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
) -> Response {
    let start = Instant::now();
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        let videos = match id.as_str() {
            "LL" | "VLLL" => state.db.list_local_liked_videos(&active_id, 200).unwrap_or_default(),
            "WL" | "VLWL" => state.db.list_want_to_watch(200).unwrap_or_default(),
            _ => match state.innertube.fetch_playlist(None, &id).await {
                Ok(page) => {
                    return Json(FeedResponse {
                        videos: page.videos,
                        continuation: page.continuation,
                        source: "network".to_string(),
                        is_stale: false,
                        fetched_at: Some(page.fetched_at),
                        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
                    })
                    .into_response();
                }
                Err(e) => return api_err(StatusCode::BAD_GATEWAY, e.to_string()),
            },
        };
        return Json(FeedResponse {
            videos,
            continuation: None,
            source: "sqlite".to_string(),
            is_stale: false,
            fetched_at: Some(chrono::Utc::now().timestamp()),
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
        .into_response();
    }

    let Ok(Some(session)) = state.session_store.load() else {
        return api_err(StatusCode::UNAUTHORIZED, "Not signed in");
    };
    match state.innertube.fetch_playlist(Some(&session), &id).await {
        Ok(page) => Json(FeedResponse {
            videos: page.videos,
            continuation: page.continuation,
            source: "network".to_string(),
            is_stale: false,
            fetched_at: Some(page.fetched_at),
            latency_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
        .into_response(),
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RateReq {
    video_id: String,
    rating: String,
}

async fn rate_handler(State(state): State<ServerState>, Json(req): Json<RateReq>) -> Response {
    if state.db.is_active_account_local() {
        let active_id = state.db.active_account_scope();
        match state.db.set_local_rating(&active_id, &req.video_id, &req.rating) {
            Ok(()) => return Json(serde_json::json!({ "ok": true })).into_response(),
            Err(e) => return api_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        }
    }

    let Ok(Some(session)) = state.session_store.load() else {
        return api_err(StatusCode::UNAUTHORIZED, "Not signed in");
    };
    match state.innertube.rate_video(&session, &req.video_id, &req.rating).await {
        Ok(()) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

async fn get_rate_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
) -> Json<String> {
    let active_id = state.db.active_account_scope();
    Json(
        state
            .db
            .get_local_rating(&active_id, &id)
            .ok()
            .flatten()
            .unwrap_or_else(|| "INDIFFERENT".to_string()),
    )
}

async fn comments_handler(State(state): State<ServerState>, Path(id): Path<String>) -> Response {
    let session = state.session_store.load().ok().flatten();
    match state.innertube.fetch_comments(session.as_ref(), &id).await {
        Ok(list) => Json(list).into_response(),
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

#[derive(Deserialize, Default)]
struct RecommendationsQuery {
    continuation: Option<String>,
}

async fn recommendations_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
    Query(q): Query<RecommendationsQuery>,
) -> Json<FeedResponse> {
    let start = Instant::now();
    let session = state.session_store.load().ok().flatten();
    let page = state
        .innertube
        .fetch_recommendations(session.as_ref(), &id, q.continuation.as_deref())
        .await
        .unwrap_or_else(|_| yt_core::FeedPage {
            videos: Vec::new(),
            continuation: None,
            fetched_at: chrono::Utc::now().timestamp(),
        });
    let mut videos = page.videos;
    let ids: Vec<String> = videos.iter().map(|v| v.id.clone()).collect();
    if let Ok(ai_map) = state.db.get_cached_ai_statuses(&ids) {
        for v in &mut videos {
            if let Some(s) = ai_map.get(&v.id) {
                v.is_ai_generated = s.is_ai_generated;
                v.ai_score = s.ai_score;
                v.ai_reasons = s.ai_reasons.clone();
                v.user_ai_report = s.user_ai_report;
            }
            if let Ok(Some(p)) = state.db.get_watch_progress(&v.id) {
                v.percent_watched = v.percent_watched.max(p.percent);
            }
        }
    }
    Json(FeedResponse {
        videos,
        continuation: page.continuation,
        source: "network".to_string(),
        is_stale: false,
        fetched_at: Some(page.fetched_at),
        latency_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

async fn get_wtw_handler(State(state): State<ServerState>) -> Json<Vec<VideoSummary>> {
    Json(state.db.list_want_to_watch(200).unwrap_or_default())
}

async fn get_wtw_ids_handler(State(state): State<ServerState>) -> Json<Vec<String>> {
    Json(state.db.list_want_to_watch_ids().unwrap_or_default())
}

#[derive(Deserialize)]
struct SetWtwReq {
    video: VideoSummary,
    want: bool,
}

async fn set_wtw_handler(State(state): State<ServerState>, Json(req): Json<SetWtwReq>) -> Json<Vec<String>> {
    let _ = state.db.set_want_to_watch(&req.video, req.want);
    Json(state.db.list_want_to_watch_ids().unwrap_or_default())
}

async fn list_muted_topics_handler(State(state): State<ServerState>) -> Json<Vec<yt_core::MutedTopic>> {
    Json(state.db.list_muted_topics().unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddTopicReq {
    topic: String,
    source_video_id: Option<String>,
}

async fn add_muted_topic_handler(
    State(state): State<ServerState>,
    Json(req): Json<AddTopicReq>,
) -> Json<Vec<yt_core::MutedTopic>> {
    let _ = state.db.add_muted_topic(&req.topic, req.source_video_id.as_deref());
    Json(state.db.list_muted_topics().unwrap_or_default())
}

#[derive(Deserialize)]
struct TopicQuery {
    topic: String,
}

async fn remove_muted_topic_handler(
    State(state): State<ServerState>,
    Query(q): Query<TopicQuery>,
) -> Json<Vec<yt_core::MutedTopic>> {
    let _ = state.db.remove_muted_topic(&q.topic);
    Json(state.db.list_muted_topics().unwrap_or_default())
}

// =========================================================================
// AI Engine
// =========================================================================
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AiCheckInput {
    video_id: String,
    channel_id: Option<String>,
    title: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AiCheckResult {
    video_id: String,
    is_ai_generated: bool,
    ai_score: u8,
    ai_reasons: Option<String>,
    user_ai_report: i8,
}

async fn ai_check_batch_handler(
    State(state): State<ServerState>,
    Json(items): Json<Vec<AiCheckInput>>,
) -> Json<Vec<AiCheckResult>> {
    let ids: Vec<String> = items.iter().map(|i| i.video_id.clone()).collect();
    let cached = state.db.get_cached_ai_statuses(&ids).unwrap_or_default();
    let mut results = Vec::new();
    let mut to_fetch = Vec::new();

    for item in items {
        if let Some(s) = cached.get(&item.video_id) {
            results.push(AiCheckResult {
                video_id: item.video_id,
                is_ai_generated: s.is_ai_generated,
                ai_score: s.ai_score,
                ai_reasons: s.ai_reasons.clone(),
                user_ai_report: s.user_ai_report,
            });
        } else {
            to_fetch.push(item);
        }
    }

    to_fetch.truncate(16);
    if !to_fetch.is_empty() {
        let session = state.session_store.load().ok().flatten();
        let sem = Arc::new(Semaphore::new(6));
        let mut handles = Vec::new();
        for item in to_fetch {
            let client = state.innertube.clone();
            let db = state.db.clone();
            let sess = session.clone();
            let permit_sem = sem.clone();
            handles.push(tokio::spawn(async move {
                let Ok(_permit) = permit_sem.acquire_owned().await else {
                    return None;
                };
                let (ch_flagged, ch_confirmed) = item
                    .channel_id
                    .as_deref()
                    .and_then(|cid| db.channel_ai_reputation(cid).ok())
                    .unwrap_or((false, 0));
                if let Ok(eval) = client
                    .evaluate_video_ai(sess.as_ref(), &item.video_id, &item.title, ch_flagged, ch_confirmed, None)
                    .await
                {
                    let reasons = if eval.reasons.is_empty() {
                        None
                    } else {
                        Some(eval.reasons.join(" · "))
                    };
                    let _ = db.set_video_ai_eval(&item.video_id, eval.is_ai_generated, eval.score, reasons.as_deref(), 0);
                    return Some(AiCheckResult {
                        video_id: item.video_id,
                        is_ai_generated: eval.is_ai_generated,
                        ai_score: eval.score,
                        ai_reasons: reasons,
                        user_ai_report: 0,
                    });
                }
                None
            }));
        }
        for h in handles {
            if let Ok(Some(r)) = h.await {
                results.push(r);
            }
        }
    }

    Json(results)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReportAiReq {
    video_id: String,
    report: i8,
}

async fn ai_report_handler(
    State(state): State<ServerState>,
    Json(req): Json<ReportAiReq>,
) -> Json<AiCheckResult> {
    let clamped = req.report.clamp(-1, 1);
    let (is_ai, score, reasons) = match clamped {
        1 => (true, 100, Some("Reported as AI by you")),
        -1 => (false, 0, Some("Marked as Not AI by you")),
        _ => (false, 0, None),
    };
    let _ = state.db.set_video_ai_eval(&req.video_id, is_ai, score, reasons, clamped);
    Json(AiCheckResult {
        video_id: req.video_id,
        is_ai_generated: is_ai,
        ai_score: score,
        ai_reasons: reasons.map(String::from),
        user_ai_report: clamped,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FlagChannelReq {
    channel_id: String,
    title: String,
    flagged: bool,
}

async fn ai_flag_channel_handler(
    State(state): State<ServerState>,
    Json(req): Json<FlagChannelReq>,
) -> Json<Vec<yt_core::FlaggedAiChannel>> {
    let _ = state.db.flag_channel_ai(&req.channel_id, &req.title, req.flagged);
    Json(state.db.list_flagged_ai_channels().unwrap_or_default())
}

async fn ai_list_channels_handler(
    State(state): State<ServerState>,
) -> Json<Vec<yt_core::FlaggedAiChannel>> {
    Json(state.db.list_flagged_ai_channels().unwrap_or_default())
}

// =========================================================================
// Player, Preview, Embed & Stream Passthrough
// =========================================================================
async fn resolve_cached(state: &ServerState, video_id: &str) -> Result<PlaybackStreamSet, String> {
    let key = format!("v2:{video_id}");
    if let Some(raw) = state.cache.get_player_json(&key).await {
        if let Ok(parsed) = serde_json::from_str::<PlaybackStreamSet>(&raw) {
            return Ok(parsed);
        }
    }
    let session = state.session_store.load().ok().flatten();
    let resolved = state
        .player_resolver
        .resolve(session.as_ref(), video_id)
        .await
        .map_err(|e| e.to_string())?;
    if let Ok(json) = serde_json::to_string(&resolved) {
        state.cache.insert_player_json(key, json).await;
    }
    Ok(resolved)
}

async fn player_handler(State(state): State<ServerState>, Path(id): Path<String>) -> Response {
    match resolve_cached(&state, &id).await {
        Ok(set) => Json(set).into_response(),
        Err(e) => api_err(StatusCode::BAD_GATEWAY, e),
    }
}

async fn prefetch_handler(State(state): State<ServerState>, Path(id): Path<String>) -> Json<bool> {
    Json(resolve_cached(&state, &id).await.is_ok())
}

async fn preview_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
) -> Json<Option<String>> {
    let Ok(set) = resolve_cached(&state, &id).await else {
        return Json(None);
    };
    let pick = set
        .progressive_formats
        .iter()
        .filter(|f| f.mime_type.starts_with("video/mp4") && f.height.unwrap_or(0) <= 720)
        .min_by_key(|f| f.height.unwrap_or(9999))
        .or_else(|| set.video_formats.iter().find(|f| f.itag == 135))
        .or_else(|| set.video_formats.iter().find(|f| f.itag == 136))
        .or_else(|| {
            set.video_formats
                .iter()
                .filter(|f| f.mime_type.starts_with("video/mp4") && f.codec.starts_with("avc1") && f.height.unwrap_or(0) >= 480)
                .min_by_key(|f| f.height.unwrap_or(9999))
        });

    let Some(fmt) = pick else {
        return Json(None);
    };
    let _ = state.stream_proxy.register_stream(
        &id,
        fmt.itag,
        fmt.url.clone(),
        fmt.user_agent.clone(),
        fmt.content_length,
    );
    Json(Some(format!("/stream/{id}_{}", fmt.itag)))
}

#[derive(Deserialize, Default)]
struct EmbedQuery {
    start: Option<u64>,
    preview: Option<u8>,
}

async fn embed_handler(
    Path(id): Path<String>,
    Query(q): Query<EmbedQuery>,
    headers: HeaderMap,
) -> Response {
    if !is_valid_video_id(&id) {
        return (StatusCode::BAD_REQUEST, "Invalid video ID").into_response();
    }
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("localhost:3010");
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("http");
    let origin = format!("{proto}://{host}");
    let html = build_embed_html_for_origin(&id, q.start.unwrap_or(0), q.preview == Some(1), &origin);
    (
        [(header::REFERRER_POLICY, "strict-origin-when-cross-origin")],
        Html(html),
    )
        .into_response()
}

async fn stream_passthrough_handler(
    State(state): State<ServerState>,
    Path(token): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some((remote_url, user_agent, _)) = state.stream_proxy.lookup_stream(&token) else {
        return (StatusCode::NOT_FOUND, "Unknown stream").into_response();
    };
    if !is_allowed_media_host(&remote_url) {
        return (StatusCode::FORBIDDEN, "Forbidden").into_response();
    }

    let range = headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("bytes=0-1048575");

    let mut req = state
        .auth_client
        .inner_client()
        .get(&remote_url)
        .header("Range", range);
    if let Some(ua) = user_agent {
        req = req.header("User-Agent", ua);
    }

    let Ok(resp) = req.send().await else {
        return (StatusCode::BAD_GATEWAY, "Upstream error").into_response();
    };
    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .cloned();
    let content_range = resp
        .headers()
        .get(header::CONTENT_RANGE)
        .cloned();

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(_) => return (StatusCode::BAD_GATEWAY, "Stream read error").into_response(),
    };
    let len = bytes.len() as u64;
    state.bandwidth.record_upstream(len, 0);

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_LENGTH, len.to_string())
        .header(header::ACCEPT_RANGES, "bytes");
    if let Some(ct) = content_type {
        builder = builder.header(header::CONTENT_TYPE, ct);
    }
    if let Some(cr) = content_range {
        builder = builder.header(header::CONTENT_RANGE, cr);
    }
    builder.body(Body::from(bytes)).unwrap_or_else(|_| {
        (StatusCode::INTERNAL_SERVER_ERROR, "Response build error").into_response()
    })
}

// =========================================================================
// Access Lock (PIN / Password) Middleware & Endpoints
// =========================================================================
const LOCK_COOKIE_NAME: &str = "ytrust_lock";

fn extract_lock_cookie(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::COOKIE)?.to_str().ok()?;
    for part in raw.split(';') {
        if let Some((k, v)) = part.trim().split_once('=') {
            if k.trim() == LOCK_COOKIE_NAME && !v.trim().is_empty() {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

fn is_https_request(headers: &HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.eq_ignore_ascii_case("https"))
        .unwrap_or(false)
}

fn build_lock_cookie(token: &str, max_age_secs: i64, secure: bool) -> String {
    let secure_attr = if secure { "; Secure" } else { "" };
    format!(
        "{LOCK_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age_secs}{secure_attr}"
    )
}

async fn access_lock_middleware(
    State(state): State<ServerState>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path();
    let is_protected =
        path.starts_with("/api/") || path.starts_with("/stream/") || path.starts_with("/embed/");
    let is_exempt = matches!(path, "/api/health" | "/api/lock/status" | "/api/lock/unlock");

    if is_protected && !is_exempt && state.access_lock.is_enabled() {
        let token = extract_lock_cookie(req.headers());
        let valid = token
            .as_deref()
            .map(|t| state.access_lock.is_valid_web_token(t))
            .unwrap_or(false);
        if !valid {
            return (
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({ "error": "LOCKED", "locked": true })),
            )
                .into_response();
        }
    }

    next.run(req).await
}

async fn lock_status_handler(State(state): State<ServerState>, headers: HeaderMap) -> Response {
    let token = extract_lock_cookie(&headers);
    Json(state.access_lock.status_web(token.as_deref())).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UnlockReq {
    secret: String,
}

async fn lock_unlock_handler(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Json(req): Json<UnlockReq>,
) -> Response {
    match state.access_lock.verify_and_unlock_web(&req.secret) {
        Ok(token) => {
            let cookie = build_lock_cookie(&token, 7 * 24 * 60 * 60, is_https_request(&headers));
            let mut resp = Json(state.access_lock.status_web(Some(&token))).into_response();
            if let Ok(val) = header::HeaderValue::from_str(&cookie) {
                resp.headers_mut().insert(header::SET_COOKIE, val);
            }
            resp
        }
        Err(err) => api_err(StatusCode::UNAUTHORIZED, err.to_string()),
    }
}

async fn lock_logout_handler(State(state): State<ServerState>, headers: HeaderMap) -> Response {
    if let Some(tok) = extract_lock_cookie(&headers) {
        state.access_lock.revoke_web_token(&tok);
    }
    let cookie = build_lock_cookie("", 0, is_https_request(&headers));
    let mut resp = Json(state.access_lock.status_web(None)).into_response();
    if let Ok(val) = header::HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(header::SET_COOKIE, val);
    }
    resp
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConfigureLockReq {
    current_secret: Option<String>,
    new_secret: String,
    mode: String,
    auto_lock_minutes: Option<u32>,
}

async fn lock_configure_handler(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Json(req): Json<ConfigureLockReq>,
) -> Response {
    match state.access_lock.configure(
        req.current_secret.as_deref(),
        &req.new_secret,
        &req.mode,
        req.auto_lock_minutes.unwrap_or(0),
    ) {
        Ok(opt_token) => {
            let mut resp = Json(state.access_lock.status_web(opt_token.as_deref())).into_response();
            if let Some(token) = opt_token {
                let cookie = build_lock_cookie(&token, 7 * 24 * 60 * 60, is_https_request(&headers));
                if let Ok(val) = header::HeaderValue::from_str(&cookie) {
                    resp.headers_mut().insert(header::SET_COOKIE, val);
                }
            }
            resp
        }
        Err(err) => api_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct DisableLockReq {
    current_secret: Option<String>,
}

async fn lock_disable_handler(
    State(state): State<ServerState>,
    headers: HeaderMap,
    body: Option<Json<DisableLockReq>>,
) -> Response {
    let current = body.and_then(|b| b.0.current_secret);
    match state.access_lock.disable(current.as_deref()) {
        Ok(()) => {
            let cookie = build_lock_cookie("", 0, is_https_request(&headers));
            let mut resp = Json(state.access_lock.status_web(None)).into_response();
            if let Ok(val) = header::HeaderValue::from_str(&cookie) {
                resp.headers_mut().insert(header::SET_COOKIE, val);
            }
            resp
        }
        Err(err) => api_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

// =========================================================================
// Smart Video Cache (AI 9router) Endpoints
// =========================================================================
async fn smart_cache_status_handler(State(state): State<ServerState>) -> Response {
    Json(state.smart_cache.status()).into_response()
}

async fn smart_cache_config_handler(
    State(state): State<ServerState>,
    Json(cfg): Json<SmartCacheConfig>,
) -> Response {
    match state.smart_cache.save_config(cfg) {
        Ok(saved) => Json(saved).into_response(),
        Err(err) => api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn smart_cache_test_router_handler(
    State(state): State<ServerState>,
    body: Option<Json<SmartCacheConfig>>,
) -> Response {
    let cfg = body.map(|b| b.0);
    Json(state.smart_cache.test_9router_connection(cfg.as_ref()).await).into_response()
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RunSmartDownloadReq {
    language: Option<String>,
}

async fn smart_cache_run_handler(
    State(state): State<ServerState>,
    body: Option<Json<RunSmartDownloadReq>>,
) -> Response {
    let language = body.and_then(|b| b.0.language);
    let session = state.session_store.load().ok().flatten();
    match state
        .smart_cache
        .run_smart_download(session, language.as_deref())
        .await
    {
        Ok(res) => Json(res).into_response(),
        Err(err) => api_err(StatusCode::BAD_GATEWAY, err.to_string()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DownloadCacheReq {
    video: VideoSummary,
}

async fn smart_cache_download_handler(
    State(state): State<ServerState>,
    Json(req): Json<DownloadCacheReq>,
) -> Response {
    let session = state.session_store.load().ok().flatten();
    match state.smart_cache.queue_download(req.video, session, false, None) {
        Ok(entry) => Json(entry).into_response(),
        Err(err) => api_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn smart_cache_delete_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
) -> Response {
    match state.smart_cache.delete_cached_video(&id) {
        Ok(()) => Json(state.smart_cache.status()).into_response(),
        Err(err) => api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn smart_cache_clear_handler(State(state): State<ServerState>) -> Response {
    match state.smart_cache.clear_all() {
        Ok(()) => Json(state.smart_cache.status()).into_response(),
        Err(err) => api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn smart_cache_stream_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
    req: Request,
) -> Response {
    if !is_valid_video_id(&id) {
        return api_err(StatusCode::BAD_REQUEST, "Invalid video ID");
    }
    let Some(path) = state.smart_cache.cached_file_path(&id) else {
        return api_err(StatusCode::NOT_FOUND, "Video is not cached");
    };
    let _ = state.db.touch_cached_video(&id);
    match ServeFile::new(path).try_call(req).await {
        Ok(resp) => resp.into_response(),
        Err(_) => api_err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to serve cached video"),
    }
}

// =========================================================================
// Import / Export YouTube Data Endpoints
// =========================================================================
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ExportDataReq {
    preferences: Option<serde_json::Value>,
}

async fn data_export_handler(
    State(state): State<ServerState>,
    body: Option<Json<ExportDataReq>>,
) -> Response {
    let prefs = body.and_then(|b| b.0.preferences);
    match export_youtube_data(&state.db, prefs) {
        Ok(data) => Json(data).into_response(),
        Err(err) => api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn data_export_csv_handler(State(state): State<ServerState>) -> Response {
    match export_subscriptions_csv(&state.db) {
        Ok(csv) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=\"yt-rust-subscriptions.csv\"",
                ),
            ],
            csv,
        )
            .into_response(),
        Err(err) => api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportDataReq {
    content: String,
    mode: Option<String>,
}

async fn data_import_handler(
    State(state): State<ServerState>,
    Json(req): Json<ImportDataReq>,
) -> Response {
    match import_youtube_data_content(
        &state.db,
        &req.content,
        req.mode.as_deref().unwrap_or("merge"),
    ) {
        Ok(summary) => {
            state.cache.clear();
            let _ = state.db.clear_active_feed_cache();
            Json(summary).into_response()
        }
        Err(err) => api_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn data_reset_handler(State(state): State<ServerState>) -> Response {
    match reset_local_account_data(&state.db) {
        Ok(summary) => {
            state.cache.clear();
            Json(summary).into_response()
        }
        Err(err) => api_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn serve_static_asset_with_headers(
    path: PathBuf,
    content_type: &'static str,
    cache_control: &'static str,
) -> Response {
    match tokio::fs::read(&path).await {
        Ok(bytes) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, content_type),
                (header::CACHE_CONTROL, cache_control),
            ],
            bytes,
        )
            .into_response(),
        Err(_) => (StatusCode::NOT_FOUND, "Not Found").into_response(),
    }
}

fn build_static_router<S>(static_dir: &std::path::Path) -> Router<S>
where
    S: Clone + Send + Sync + 'static,
{
    let manifest_path = static_dir.join("manifest.webmanifest");
    let sw_path = static_dir.join("sw.js");
    let assets_dir = ServeDir::new(static_dir.join("assets"));
    let icons_dir = ServeDir::new(static_dir.join("icons"));
    let spa = ServeDir::new(static_dir).fallback(ServeFile::new(static_dir.join("index.html")));

    Router::new()
        .route(
            "/manifest.webmanifest",
            get(move || {
                let path = manifest_path.clone();
                async move {
                    serve_static_asset_with_headers(path, "application/manifest+json", "no-cache")
                        .await
                }
            }),
        )
        .route(
            "/sw.js",
            get(move || {
                let path = sw_path.clone();
                async move {
                    serve_static_asset_with_headers(
                        path,
                        "text/javascript; charset=utf-8",
                        "no-cache",
                    )
                    .await
                }
            }),
        )
        .nest_service("/assets", assets_dir)
        .nest_service("/icons", icons_dir)
        .fallback_service(spa)
}

#[cfg(test)]
mod tests {
    use super::{build_static_router, open_rolling_log_appender};
    use axum::Router;
    use std::path::PathBuf;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn raw_get(addr: std::net::SocketAddr, path: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
        let req = format!("GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
        stream.write_all(req.as_bytes()).await.unwrap();
        let mut resp = String::new();
        stream.read_to_string(&mut resp).await.unwrap();
        resp
    }

    #[test]
    fn falls_back_when_preferred_log_dir_is_unwritable() {
        let temp_data = std::env::temp_dir().join(format!("yt-rust-log-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp_data);
        std::fs::create_dir_all(&temp_data).unwrap();

        let (resolved, appender) =
            open_rolling_log_appender(PathBuf::from("/dev/null/impossible-dir"), &temp_data);
        assert_eq!(resolved, temp_data.join("logs"));
        assert!(appender.is_some());

        let _ = std::fs::remove_dir_all(&temp_data);
    }

    #[tokio::test]
    async fn pwa_static_assets_use_expected_headers_and_no_spa_fallback() {
        let temp_dist =
            std::env::temp_dir().join(format!("yt-rust-static-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp_dist);
        std::fs::create_dir_all(temp_dist.join("icons")).unwrap();
        std::fs::write(temp_dist.join("index.html"), "<html>spa</html>").unwrap();
        std::fs::write(temp_dist.join("manifest.webmanifest"), r#"{"name":"yt-rust"}"#).unwrap();
        std::fs::write(temp_dist.join("sw.js"), "self.addEventListener('fetch', () => {});").unwrap();

        let app: Router<()> = build_static_router(&temp_dist);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });

        let manifest = raw_get(addr, "/manifest.webmanifest").await;
        assert!(manifest.starts_with("HTTP/1.1 200 OK"), "{manifest}");
        assert!(manifest.to_lowercase().contains("content-type: application/manifest+json"), "{manifest}");
        assert!(manifest.to_lowercase().contains("cache-control: no-cache"), "{manifest}");

        let sw = raw_get(addr, "/sw.js").await;
        assert!(sw.starts_with("HTTP/1.1 200 OK"), "{sw}");
        assert!(sw.to_lowercase().contains("content-type: text/javascript; charset=utf-8"), "{sw}");
        assert!(sw.to_lowercase().contains("cache-control: no-cache"), "{sw}");

        let missing_icon = raw_get(addr, "/icons/missing.png").await;
        assert!(missing_icon.starts_with("HTTP/1.1 404 Not Found"), "{missing_icon}");
        assert!(!missing_icon.contains("<html>spa</html>"), "{missing_icon}");

        let spa_route = raw_get(addr, "/subscriptions").await;
        assert!(spa_route.starts_with("HTTP/1.1 200 OK"), "{spa_route}");
        assert!(spa_route.contains("<html>spa</html>"), "{spa_route}");

        server.abort();
        let _ = std::fs::remove_dir_all(&temp_dist);
    }
}
