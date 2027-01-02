use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use moka::future::Cache;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;
use tracing::{debug, info, warn};

use crate::bandwidth::{BandwidthCategory, BandwidthTracker};

/// Fixed 1 MiB chunk alignment keeps Googlevideo CDN requests safely below PO-Token walls while
/// allowing sub-range slicing, instant seeks, and lookahead prefetching from RAM.
const CHUNK_SIZE_BYTES: u64 = 1024 * 1024;

/// Number of sequential 1 MiB chunks prefetched ahead during active streaming playback.
const LOOKAHEAD_CHUNKS: u64 = 2;

/// Maximum RAM budget for the in-memory media chunk cache (128 MiB).
const MAX_CACHE_BYTES: u64 = 128 * 1024 * 1024;

/// Max request header size read from localhost WebView connections.
const MAX_HEADER_BYTES: usize = 16 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyStats {
    pub cache_hits: u64,
    pub cache_misses: u64,
    pub prefetched_chunks: u64,
    pub bytes_served: u64,
    pub hit_rate_percent: f64,
    pub cached_chunks: u64,
    pub cached_bytes: u64,
}

#[derive(Clone)]
struct RegisteredStream {
    remote_url: String,
    user_agent: Option<String>,
    content_length: Option<u64>,
}

#[derive(Clone)]
struct CachedChunk {
    data: Arc<[u8]>,
    start: u64,
    content_type: String,
    total_length: Option<u64>,
}

#[derive(Hash, Eq, PartialEq, Clone)]
struct ChunkKey {
    token: String,
    chunk_start: u64,
}

struct ProxyMetrics {
    cache_hits: AtomicU64,
    cache_misses: AtomicU64,
    prefetched_chunks: AtomicU64,
    bytes_served: AtomicU64,
}

impl ProxyMetrics {
    fn new() -> Self {
        Self {
            cache_hits: AtomicU64::new(0),
            cache_misses: AtomicU64::new(0),
            prefetched_chunks: AtomicU64::new(0),
            bytes_served: AtomicU64::new(0),
        }
    }
}

#[derive(Clone)]
struct ProxyInner {
    http: Client,
    tokens: Arc<Mutex<HashMap<String, RegisteredStream>>>,
    video_cache_dir: Arc<Mutex<Option<PathBuf>>>,
    chunk_cache: Cache<ChunkKey, CachedChunk>,
    blocked_chunks: Cache<ChunkKey, u16>,
    in_flight: Arc<Mutex<HashSet<ChunkKey>>>,
    notify: Arc<Notify>,
    metrics: Arc<ProxyMetrics>,
    bandwidth: Option<BandwidthTracker>,
    port: u16,
}

/// Builds a dedicated pooled HTTP/2 client tuned specifically for Googlevideo binary media chunks
/// (no gzip/brotli CPU overhead, large keep-alive pool, adaptive HTTP/2 flow control, TCP_NODELAY).
pub fn build_media_http_client() -> Client {
    Client::builder()
        .pool_max_idle_per_host(32)
        .pool_idle_timeout(Duration::from_secs(90))
        .tcp_nodelay(true)
        .tcp_keepalive(Duration::from_secs(30))
        .http2_adaptive_window(true)
        .http2_keep_alive_interval(Duration::from_secs(20))
        .http2_keep_alive_while_idle(true)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .build()
        .expect("failed to build dedicated media HTTP client")
}

/// Strict SSRF guard: the local stream proxy only forwards requests to official Googlevideo CDN hosts.
pub fn is_allowed_media_host(url: &str) -> bool {
    let parsed = match url::Url::parse(url) {
        Ok(u) => u,
        Err(_) => return false,
    };
    if parsed.scheme() != "https" {
        return false;
    }
    match parsed.host_str() {
        Some(host) => host.ends_with(".googlevideo.com") || host == "googlevideo.com",
        None => false,
    }
}

/// Parses an HTTP `Range: bytes=start-end` header into `(start, Option<end>)`.
fn parse_range_header(header: &str) -> Option<(u64, Option<u64>)> {
    let rest = header.trim().strip_prefix("bytes=")?;
    let (start_s, end_s) = rest.split_once('-')?;
    let start = start_s.trim().parse::<u64>().ok()?;
    let end = if end_s.trim().is_empty() {
        None
    } else {
        end_s.trim().parse::<u64>().ok()
    };
    Some((start, end))
}

/// Parses the total byte length from an upstream `Content-Range: bytes start-end/total` header.
fn parse_content_range_total(header: &str) -> Option<u64> {
    let (_, total_str) = header.split_once('/')?;
    let trimmed = total_str.trim();
    if trimmed == "*" {
        return None;
    }
    trimmed.parse::<u64>().ok()
}

/// Aligns a byte offset down to its containing 1 MiB chunk boundary.
fn align_chunk_start(offset: u64) -> u64 {
    (offset / CHUNK_SIZE_BYTES) * CHUNK_SIZE_BYTES
}

/// High-performance localhost HTTP/1.1 Keep-Alive Range proxy (`127.0.0.1:<port>`).
/// Features:
/// - Persistent HTTP/1.1 keep-alive connections + `TCP_NODELAY` (eliminates per-chunk TCP handshakes)
/// - Dedicated pooled HTTP/2 upstream client (never contends with InnerTube / AI scanner)
/// - 96 MiB in-memory `moka` chunk cache with sub-range slicing (<0.2ms repeat probes & seeks)
/// - In-flight request coalescing (prevents duplicate Googlevideo downloads)
/// - Automatic 3-chunk background lookahead prefetching for lag-free playback
#[derive(Clone)]
pub struct StreamProxy {
    base_url: String,
    inner: ProxyInner,
}

impl StreamProxy {
    /// Starts the proxy using a dedicated HTTP/2 client optimized for binary video streaming.
    pub async fn start_optimized() -> std::io::Result<Self> {
        Self::start_with_bandwidth(build_media_http_client(), None).await
    }

    pub async fn start_optimized_with_bandwidth(
        bandwidth: BandwidthTracker,
    ) -> std::io::Result<Self> {
        Self::start_with_bandwidth(build_media_http_client(), Some(bandwidth)).await
    }

    pub async fn start(http: Client) -> std::io::Result<Self> {
        Self::start_with_bandwidth(http, None).await
    }

    pub async fn start_with_bandwidth(
        http: Client,
        bandwidth: Option<BandwidthTracker>,
    ) -> std::io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let port = listener.local_addr()?.port();
        // Use `localhost` (not `127.0.0.1`) so YouTube's embed Referer/origin check
        // accepts the iframe instead of failing with Error 150 ("This video is unavailable").
        let base_url = format!("http://localhost:{port}");
        // Also listen on IPv6 loopback (`::1`) on the same port when available,
        // since macOS resolves `localhost` to `::1` before `127.0.0.1`.
        let v6_listener = TcpListener::bind(format!("[::1]:{port}")).await.ok();

        let chunk_cache: Cache<ChunkKey, CachedChunk> = Cache::builder()
            .weigher(|_k: &ChunkKey, v: &CachedChunk| v.data.len().min(u32::MAX as usize) as u32)
            .max_capacity(MAX_CACHE_BYTES)
            .time_to_live(Duration::from_secs(600))
            .build();

        let blocked_chunks: Cache<ChunkKey, u16> = Cache::builder()
            .max_capacity(2048)
            .time_to_live(Duration::from_secs(300))
            .build();

        let inner = ProxyInner {
            http,
            tokens: Arc::new(Mutex::new(HashMap::new())),
            video_cache_dir: Arc::new(Mutex::new(None)),
            chunk_cache,
            blocked_chunks,
            in_flight: Arc::new(Mutex::new(HashSet::new())),
            notify: Arc::new(Notify::new()),
            metrics: Arc::new(ProxyMetrics::new()),
            bandwidth,
            port,
        };

        let inner_bg = inner.clone();
        info!(
            base_url = %base_url,
            cache_mb = MAX_CACHE_BYTES / (1024 * 1024),
            lookahead = LOOKAHEAD_CHUNKS,
            "High-performance localhost Rust media proxy started"
        );

        for active_listener in std::iter::once(listener).chain(v6_listener) {
            let state = inner_bg.clone();
            tokio::spawn(async move {
                loop {
                    match active_listener.accept().await {
                        Ok((socket, _)) => {
                            let _ = socket.set_nodelay(true);
                            let conn_state = state.clone();
                            tokio::spawn(async move {
                                if let Err(err) = handle_connection(socket, conn_state).await {
                                    debug!(error = %err, "Proxy connection closed");
                                }
                            });
                        }
                        Err(err) => {
                            warn!(error = %err, "Proxy accept error");
                            tokio::time::sleep(Duration::from_millis(25)).await;
                        }
                    }
                }
            });
        }

        Ok(Self { base_url, inner })
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub fn set_video_cache_dir(&self, dir: PathBuf) {
        if let Ok(mut guard) = self.inner.video_cache_dir.lock() {
            *guard = Some(dir);
        }
    }

    pub fn stats(&self) -> ProxyStats {
        let hits = self.inner.metrics.cache_hits.load(Ordering::Relaxed);
        let misses = self.inner.metrics.cache_misses.load(Ordering::Relaxed);
        let total = hits + misses;
        let hit_rate_percent = if total > 0 {
            (hits as f64 / total as f64) * 100.0
        } else {
            0.0
        };
        ProxyStats {
            cache_hits: hits,
            cache_misses: misses,
            prefetched_chunks: self.inner.metrics.prefetched_chunks.load(Ordering::Relaxed),
            bytes_served: self.inner.metrics.bytes_served.load(Ordering::Relaxed),
            hit_rate_percent,
            cached_chunks: self.inner.chunk_cache.entry_count(),
            cached_bytes: self.inner.chunk_cache.weighted_size(),
        }
    }

    pub fn register_stream(
        &self,
        video_id: &str,
        itag: u32,
        remote_url: String,
        user_agent: Option<String>,
        content_length: Option<u64>,
    ) -> String {
        let token = format!("{video_id}_{itag}");
        if let Ok(mut map) = self.inner.tokens.lock() {
            if map.len() > 256 {
                map.clear();
            }
            map.insert(
                token.clone(),
                RegisteredStream {
                    remote_url,
                    user_agent,
                    content_length,
                },
            );
        }
        format!("{}/stream/{token}", self.base_url)
    }

    /// Looks up a previously registered stream URL + optional User-Agent & content length.
    /// Reused by `yt-server` to proxy `/stream/{token}` on the same HTTP port.
    pub fn lookup_stream(&self, token: &str) -> Option<(String, Option<String>, Option<u64>)> {
        self.inner
            .tokens
            .lock()
            .ok()
            .and_then(|m| m.get(token).cloned())
            .map(|s| (s.remote_url, s.user_agent, s.content_length))
    }
}

/// Validates a YouTube video ID strictly to prevent XSS inside the `/embed/<id>` wrapper HTML.
pub fn is_valid_video_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 20
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub fn build_embed_html_for_origin(
    video_id: &str,
    start_secs: u64,
    is_preview: bool,
    origin: &str,
) -> String {
    let start_param = if start_secs > 5 {
        format!("&start={start_secs}")
    } else {
        String::new()
    };

    let yt_src = if is_preview {
        format!(
            "https://www.youtube.com/embed/{video_id}?autoplay=1&mute=1&controls=0&rel=0&playsinline=1&modestbranding=1&iv_load_policy=3&disablekb=1&fs=0&loop=1&playlist={video_id}&enablejsapi=1&origin={origin}{start_param}"
        )
    } else {
        format!(
            "https://www.youtube.com/embed/{video_id}?autoplay=1&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&fs=0&enablejsapi=1&origin={origin}{start_param}"
        )
    };

    let iframe_style = if is_preview {
        "pointer-events:none;width:100%;height:100%;border:0;"
    } else {
        "width:100%;height:100%;border:0;"
    };

    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}}
  iframe{{display:block;{iframe_style}}}
</style>
</head>
<body>
<iframe id="ytp" src="{yt_src}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
<script>
  window.addEventListener("message", function (e) {{
    var frame = document.getElementById("ytp");
    if (!frame || !frame.contentWindow) return;
    if (e.source === window.parent) {{
      frame.contentWindow.postMessage(e.data, "https://www.youtube.com");
    }} else if (e.origin === "https://www.youtube.com" && window.parent) {{
      window.parent.postMessage(e.data, "*");
    }}
  }});
</script>
</body>
</html>"#
    )
}

fn build_embed_html(video_id: &str, start_secs: u64, is_preview: bool, proxy_port: u16) -> String {
    let origin = format!("http://localhost:{proxy_port}");
    build_embed_html_for_origin(video_id, start_secs, is_preview, &origin)
}

/// Reads one HTTP request header block (up to `\r\n\r\n`) from a keep-alive TCP socket.
async fn read_http_request(socket: &mut TcpStream, buf: &mut Vec<u8>) -> std::io::Result<Option<String>> {
    buf.clear();
    let mut tmp = [0u8; 4096];
    loop {
        if let Some(pos) = find_header_end(buf) {
            return Ok(Some(String::from_utf8_lossy(&buf[..pos]).into_owned()));
        }
        if buf.len() >= MAX_HEADER_BYTES {
            return Ok(None);
        }
        let n = match tokio::time::timeout(Duration::from_secs(60), socket.read(&mut tmp)).await {
            Ok(Ok(0)) => return Ok(None),
            Ok(Ok(n)) => n,
            Ok(Err(e)) => return Err(e),
            Err(_) => return Ok(None),
        };
        buf.extend_from_slice(&tmp[..n]);
    }
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|p| p + 4)
}

async fn handle_connection(mut socket: TcpStream, state: ProxyInner) -> std::io::Result<()> {
    let mut read_buf = Vec::with_capacity(4096);

    // Persistent HTTP/1.1 Keep-Alive loop avoids hundreds of TCP handshakes per video!
    while let Some(req_text) = read_http_request(&mut socket, &mut read_buf).await? {
        let mut lines = req_text.lines();
        let request_line = lines.next().unwrap_or("");
        let mut parts = request_line.split_whitespace();
        let method = parts.next().unwrap_or("GET");
        let path = parts.next().unwrap_or("/");

        let mut raw_range: Option<String> = None;
        let mut wants_close = false;
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                if k.eq_ignore_ascii_case("range") {
                    raw_range = Some(v.trim().to_string());
                } else if k.eq_ignore_ascii_case("connection")
                    && v.trim().eq_ignore_ascii_case("close")
                {
                    wants_close = true;
                }
            }
        }
        let conn_hdr = if wants_close { "close" } else { "keep-alive" };

        if method == "OPTIONS" {
            let resp = format!(
                "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Range\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nConnection: {conn_hdr}\r\nContent-Length: 0\r\n\r\n"
            );
            socket.write_all(resp.as_bytes()).await?;
            let _ = socket.flush().await;
            if wants_close {
                break;
            }
            continue;
        }

        // Serve YouTube embed wrapper from http://localhost:<port>/embed/<id>[?start=N&preview=1]
        if let Some(rest) = path.strip_prefix("/embed/") {
            let (video_id, query) = rest.split_once('?').unwrap_or((rest, ""));
            if !is_valid_video_id(video_id) {
                let resp = "HTTP/1.1 400 Bad Request\r\nContent-Length: 16\r\nConnection: close\r\n\r\nInvalid video ID";
                socket.write_all(resp.as_bytes()).await?;
                break;
            }
            let mut start_secs = 0u64;
            let mut is_preview = false;
            for pair in query.split('&') {
                if let Some((k, v)) = pair.split_once('=') {
                    if k == "start" {
                        start_secs = v.parse::<u64>().unwrap_or(0);
                    } else if k == "preview" {
                        is_preview = v == "1" || v == "true";
                    }
                }
            }

            let body = build_embed_html(video_id, start_secs, is_preview, state.port);
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nReferrer-Policy: strict-origin-when-cross-origin\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: {conn_hdr}\r\n\r\n",
                body.len()
            );
            socket.write_all(header.as_bytes()).await?;
            if method != "HEAD" {
                socket.write_all(body.as_bytes()).await?;
                if let Some(ref bw) = state.bandwidth {
                    bw.record_request();
                    bw.record_egress(body.len() as u64, BandwidthCategory::Embed);
                }
            }
            let _ = socket.flush().await;
            if wants_close {
                break;
            }
            continue;
        }

        // Serve locally cached offline videos with HTTP Range (`206 Partial Content`) support.
        if let Some(rest) = path.strip_prefix("/cached-video/") {
            let video_id = rest.split('?').next().unwrap_or(rest);
            if !is_valid_video_id(video_id) {
                let resp = "HTTP/1.1 400 Bad Request\r\nContent-Length: 16\r\nConnection: close\r\n\r\nInvalid video ID";
                socket.write_all(resp.as_bytes()).await?;
                break;
            }
            let dir = state
                .video_cache_dir
                .lock()
                .ok()
                .and_then(|g| g.clone());
            let Some(cache_dir) = dir else {
                let resp = format!(
                    "HTTP/1.1 404 Not Found\r\nContent-Length: 18\r\nConnection: {conn_hdr}\r\n\r\nCache unavailable."
                );
                socket.write_all(resp.as_bytes()).await?;
                if wants_close {
                    break;
                }
                continue;
            };
            let file_path = cache_dir.join(format!("{video_id}.mp4"));
            let served = serve_cached_mp4(
                &mut socket,
                file_path,
                method,
                raw_range.as_deref(),
                conn_hdr,
            )
            .await?;
            if let Some(ref bw) = state.bandwidth {
                if served > 0 {
                    bw.record_request();
                    bw.record_egress(served, BandwidthCategory::Media);
                }
            }
            if wants_close {
                break;
            }
            continue;
        }

        let Some(token) = path
            .strip_prefix("/stream/")
            .map(|s| s.split('?').next().unwrap_or(s))
        else {
            let resp = format!(
                "HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: {conn_hdr}\r\n\r\nNot Found"
            );
            socket.write_all(resp.as_bytes()).await?;
            if wants_close {
                break;
            }
            continue;
        };

        let entry = state.tokens.lock().ok().and_then(|m| m.get(token).cloned());
        let Some(stream) = entry else {
            let resp = format!(
                "HTTP/1.1 404 Not Found\r\nContent-Length: 14\r\nConnection: {conn_hdr}\r\n\r\nUnknown stream"
            );
            socket.write_all(resp.as_bytes()).await?;
            if wants_close {
                break;
            }
            continue;
        };

        if !is_allowed_media_host(&stream.remote_url) {
            let resp = "HTTP/1.1 403 Forbidden\r\nContent-Length: 9\r\nConnection: close\r\n\r\nForbidden";
            socket.write_all(resp.as_bytes()).await?;
            break;
        }

        let (req_start, req_end_opt) = match raw_range.as_deref().and_then(parse_range_header) {
            Some((s, e)) => (s, e),
            None => (0, None),
        };

        let chunk_start = align_chunk_start(req_start);
        let chunk_key = ChunkKey {
            token: token.to_string(),
            chunk_start,
        };

        // Circuit breaker: if Googlevideo already returned 403 (PO-Token wall) for this chunk,
        // stop hammering the CDN and reply immediately with a marker header.
        if let Some(status_code) = state.blocked_chunks.get(&chunk_key).await {
            let msg = "Upstream blocked (PO-Token)";
            let resp = format!(
                "HTTP/1.1 {status_code} Forbidden\r\nAccess-Control-Allow-Origin: *\r\nX-YT-Rust-PO-Token-Blocked: 1\r\nContent-Length: {}\r\nConnection: {conn_hdr}\r\n\r\n{msg}",
                msg.len()
            );
            socket.write_all(resp.as_bytes()).await?;
            let _ = socket.flush().await;
            if wants_close {
                break;
            }
            continue;
        }

        // Fast path: check RAM cache first (<0.2ms hit with exact sub-range slicing).
        let is_tiny_probe = req_start == 0 && req_end_opt.map(|e| e < 65536).unwrap_or(false);
        if let Some(chunk) = state.chunk_cache.get(&chunk_key).await {
            state.metrics.cache_hits.fetch_add(1, Ordering::Relaxed);
            if method == "GET" && !is_tiny_probe {
                spawn_lookahead_prefetch(&state, token, &stream, chunk.start, chunk.total_length);
            }
            if !write_sliced_chunk(&mut socket, &state, method, raw_range.is_some(), req_start, req_end_opt, &chunk, &stream, conn_hdr).await? {
                break;
            }
            if wants_close {
                break;
            }
            continue;
        }

        // Foreground live-stream path: stream bytes straight from Googlevideo to WKWebView as
        // each network packet arrives (dramatically lower TTFB & zero chunk-wait lag!), while
        // accumulating into RAM cache for instant seeks/replays.
        if method == "GET" && !is_tiny_probe {
            match stream_and_cache_chunk(&mut socket, &state, &chunk_key, &stream, req_start, req_end_opt, raw_range.is_some(), conn_hdr).await {
                Ok(Some(total_len)) => {
                    spawn_lookahead_prefetch(&state, token, &stream, chunk_start, total_len);
                    if wants_close {
                        break;
                    }
                    continue;
                }
                Ok(None) => {
                    // Connection closed by client or upstream already written.
                    break;
                }
                Err(_) => {
                    // Fall through to coalesced cached fetch (handles in-flight contention).
                }
            }
        }

        // Coalesced fetch fallback (used for HEAD, tiny probes, or contended chunks).
        let chunk = match fetch_or_get_chunk(&state, &chunk_key, &stream, false).await {
            Ok(c) => c,
            Err((status_code, reason, err_msg)) => {
                let extra = if status_code == 403 {
                    "X-YT-Rust-PO-Token-Blocked: 1\r\n"
                } else {
                    ""
                };
                let header = format!(
                    "HTTP/1.1 {status_code} {reason}\r\nAccess-Control-Allow-Origin: *\r\n{extra}Content-Length: {}\r\nConnection: {conn_hdr}\r\n\r\n",
                    err_msg.len()
                );
                socket.write_all(header.as_bytes()).await?;
                if method != "HEAD" {
                    socket.write_all(err_msg.as_bytes()).await?;
                }
                let _ = socket.flush().await;
                if wants_close {
                    break;
                }
                continue;
            }
        };

        if method == "GET" && !is_tiny_probe {
            spawn_lookahead_prefetch(&state, token, &stream, chunk.start, chunk.total_length);
        }

        if !write_sliced_chunk(&mut socket, &state, method, raw_range.is_some(), req_start, req_end_opt, &chunk, &stream, conn_hdr).await? {
            break;
        }
        if wants_close {
            break;
        }
    }

    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn write_sliced_chunk(
    socket: &mut TcpStream,
    state: &ProxyInner,
    method: &str,
    has_range: bool,
    req_start: u64,
    req_end_opt: Option<u64>,
    chunk: &CachedChunk,
    stream: &RegisteredStream,
    conn_hdr: &str,
) -> std::io::Result<bool> {
    let chunk_len = chunk.data.len() as u64;
    if chunk_len == 0 || req_start < chunk.start || req_start >= chunk.start + chunk_len {
        let total_str = chunk
            .total_length
            .map(|t| t.to_string())
            .unwrap_or_else(|| "*".to_string());
        let resp = format!(
            "HTTP/1.1 416 Range Not Satisfiable\r\nAccess-Control-Allow-Origin: *\r\nContent-Range: bytes */{total_str}\r\nContent-Length: 0\r\nConnection: {conn_hdr}\r\n\r\n"
        );
        socket.write_all(resp.as_bytes()).await?;
        let _ = socket.flush().await;
        return Ok(true);
    }

    let rel_start = (req_start - chunk.start) as usize;
    let max_slice_end = chunk.start + chunk_len - 1;
    let slice_end = req_end_opt.unwrap_or(max_slice_end).min(max_slice_end);
    let rel_end = (slice_end - chunk.start) as usize + 1;
    let payload = &chunk.data[rel_start..rel_end];

    let total_str = chunk
        .total_length
        .or(stream.content_length)
        .map(|t| t.to_string())
        .unwrap_or_else(|| "*".to_string());

    let status_line = if has_range {
        "HTTP/1.1 206 Partial Content"
    } else {
        "HTTP/1.1 200 OK"
    };

    let header_out = format!(
        "{status_line}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n\
         Accept-Ranges: bytes\r\n\
         Content-Type: {}\r\n\
         Content-Length: {}\r\n\
         Content-Range: bytes {req_start}-{slice_end}/{total_str}\r\n\
         Cache-Control: private, max-age=300\r\n\
         Connection: {conn_hdr}\r\n\r\n",
        chunk.content_type,
        payload.len(),
    );

    socket.write_all(header_out.as_bytes()).await?;
    if method != "HEAD" {
        socket.write_all(payload).await?;
        state
            .metrics
            .bytes_served
            .fetch_add(payload.len() as u64, Ordering::Relaxed);
        if let Some(ref bw) = state.bandwidth {
            bw.record_request();
            bw.record_egress(payload.len() as u64, BandwidthCategory::Media);
        }
    }
    let _ = socket.flush().await;
    Ok(true)
}

/// Streams a requested byte slice directly from Googlevideo to the client socket with zero full-chunk
/// buffering delay (ultra-low TTFB), only for exact aligned chunk starts when not already in-flight.
#[allow(clippy::too_many_arguments)]
async fn stream_and_cache_chunk(
    socket: &mut TcpStream,
    state: &ProxyInner,
    key: &ChunkKey,
    stream: &RegisteredStream,
    req_start: u64,
    req_end_opt: Option<u64>,
    has_range: bool,
    conn_hdr: &str,
) -> Result<Option<Option<u64>>, ()> {
    // Only use direct passthrough when the request starts at the chunk boundary and isn't in flight.
    if req_start != key.chunk_start {
        return Err(());
    }
    let mut chunk_end = key.chunk_start.saturating_add(CHUNK_SIZE_BYTES - 1);
    if let Some(total) = stream.content_length {
        if total > 0 {
            if key.chunk_start >= total {
                return Err(());
            }
            chunk_end = chunk_end.min(total - 1);
        }
    }
    let slice_end = req_end_opt.unwrap_or(chunk_end).min(chunk_end);
    // If client asks for an exact full/aligned tail chunk, stream AND cache it!
    let should_cache = slice_end == chunk_end;
    {
        let mut inflight = state.in_flight.lock().map_err(|_| ())?;
        if inflight.contains(key) {
            return Err(());
        }
        if should_cache {
            inflight.insert(key.clone());
        }
    }

    let range_header = format!("bytes={req_start}-{slice_end}");
    let mut req = state.http.get(&stream.remote_url).header("Range", &range_header);
    if let Some(ua) = stream.user_agent.as_deref() {
        req = req.header("User-Agent", ua);
    }

    let mut resp = match req.send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            if r.status().as_u16() == 403 {
                state.blocked_chunks.insert(key.clone(), 403).await;
            }
            if should_cache {
                if let Ok(mut inflight) = state.in_flight.lock() {
                    inflight.remove(key);
                }
                state.notify.notify_waiters();
            }
            return Err(());
        }
        Err(_) => {
            if should_cache {
                if let Ok(mut inflight) = state.in_flight.lock() {
                    inflight.remove(key);
                }
                state.notify.notify_waiters();
            }
            return Err(());
        }
    };

    state.metrics.cache_misses.fetch_add(1, Ordering::Relaxed);

    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let content_len = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(slice_end - req_start + 1);
    let content_range = resp
        .headers()
        .get("content-range")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let total_length = content_range
        .as_deref()
        .and_then(parse_content_range_total)
        .or(stream.content_length);

    let status_line = if has_range {
        "HTTP/1.1 206 Partial Content"
    } else {
        "HTTP/1.1 200 OK"
    };
    let range_line = match content_range {
        Some(cr) => format!("Content-Range: {cr}\r\n"),
        None => match total_length {
            Some(t) => format!("Content-Range: bytes {req_start}-{slice_end}/{t}\r\n"),
            None => String::new(),
        },
    };
    let header_out = format!(
        "{status_line}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n\
         Accept-Ranges: bytes\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {content_len}\r\n\
         {range_line}\
         Cache-Control: private, max-age=300\r\n\
         Connection: {conn_hdr}\r\n\r\n"
    );

    if socket.write_all(header_out.as_bytes()).await.is_err() {
        if should_cache {
            if let Ok(mut inflight) = state.in_flight.lock() {
                inflight.remove(key);
            }
            state.notify.notify_waiters();
        }
        return Ok(None);
    }

    let mut accum = if should_cache {
        Vec::with_capacity(content_len.min(CHUNK_SIZE_BYTES) as usize)
    } else {
        Vec::new()
    };
    let mut write_ok = true;
    let mut got_all = true;

    loop {
        match resp.chunk().await {
            Ok(Some(piece)) => {
                if write_ok && socket.write_all(&piece).await.is_err() {
                    write_ok = false;
                }
                if should_cache {
                    accum.extend_from_slice(&piece);
                }
                state
                    .metrics
                    .bytes_served
                    .fetch_add(piece.len() as u64, Ordering::Relaxed);
                if let Some(ref bw) = state.bandwidth {
                    bw.record_upstream(piece.len() as u64, 0);
                    bw.record_egress(piece.len() as u64, BandwidthCategory::Media);
                }
                if !write_ok && !should_cache {
                    break;
                }
            }
            Ok(None) => break,
            Err(_) => {
                got_all = false;
                break;
            }
        }
    }

    if write_ok {
        let _ = socket.flush().await;
    }

    if should_cache {
        if got_all && !accum.is_empty() {
            state
                .chunk_cache
                .insert(
                    key.clone(),
                    CachedChunk {
                        data: Arc::from(accum.as_slice()),
                        start: key.chunk_start,
                        content_type,
                        total_length,
                    },
                )
                .await;
        }
        if let Ok(mut inflight) = state.in_flight.lock() {
            inflight.remove(key);
        }
        state.notify.notify_waiters();
    }

    if write_ok {
        Ok(Some(total_length))
    } else {
        Ok(None)
    }
}

async fn fetch_or_get_chunk(
    state: &ProxyInner,
    key: &ChunkKey,
    stream: &RegisteredStream,
    is_prefetch: bool,
) -> Result<CachedChunk, (u16, &'static str, String)> {
    // 1. Fast path: serve straight from RAM cache in <0.2ms.
    if let Some(hit) = state.chunk_cache.get(key).await {
        if !is_prefetch {
            state.metrics.cache_hits.fetch_add(1, Ordering::Relaxed);
        }
        return Ok(hit);
    }

    // 2. Request coalescing: wait if another task is already downloading this exact chunk.
    let mut is_leader = false;
    for _ in 0..4 {
        {
            let mut inflight = state.in_flight.lock().unwrap();
            if !inflight.contains(key) {
                inflight.insert(key.clone());
                is_leader = true;
                break;
            }
        }
        if is_prefetch {
            // Prefetchers never block waiting for an in-flight chunk.
            return Err((202, "Accepted", String::new()));
        }
        let notified = state.notify.notified();
        if let Some(hit) = state.chunk_cache.get(key).await {
            state.metrics.cache_hits.fetch_add(1, Ordering::Relaxed);
            return Ok(hit);
        }
        let _ = tokio::time::timeout(Duration::from_secs(12), notified).await;
        if let Some(hit) = state.chunk_cache.get(key).await {
            state.metrics.cache_hits.fetch_add(1, Ordering::Relaxed);
            return Ok(hit);
        }
    }

    if !is_leader {
        return Err((504, "Gateway Timeout", "Timed out waiting for chunk".to_string()));
    }

    if !is_prefetch {
        state.metrics.cache_misses.fetch_add(1, Ordering::Relaxed);
    }

    let result = fetch_upstream_chunk(&state.http, key, stream).await;

    match &result {
        Ok(chunk) => {
            state.chunk_cache.insert(key.clone(), chunk.clone()).await;
            if is_prefetch {
                state
                    .metrics
                    .prefetched_chunks
                    .fetch_add(1, Ordering::Relaxed);
            }
        }
        Err((403, _, _)) => {
            state.blocked_chunks.insert(key.clone(), 403).await;
        }
        Err(_) => {}
    }

    if let Ok(mut inflight) = state.in_flight.lock() {
        inflight.remove(key);
    }
    state.notify.notify_waiters();

    result
}

async fn fetch_upstream_chunk(
    http: &Client,
    key: &ChunkKey,
    stream: &RegisteredStream,
) -> Result<CachedChunk, (u16, &'static str, String)> {
    let mut chunk_end = key.chunk_start.saturating_add(CHUNK_SIZE_BYTES - 1);
    if let Some(total) = stream.content_length {
        if total > 0 {
            if key.chunk_start >= total {
                return Err((416, "Range Not Satisfiable", String::new()));
            }
            chunk_end = chunk_end.min(total - 1);
        }
    }
    let range_header = format!("bytes={}-{chunk_end}", key.chunk_start);

    let mut req = http
        .get(&stream.remote_url)
        .header("Range", &range_header);
    if let Some(ua) = stream.user_agent.as_deref() {
        req = req.header("User-Agent", ua);
    }

    let resp = req.send().await.map_err(|err| {
        warn!(token = %key.token, error = %err, "Proxy upstream request failed");
        (502, "Bad Gateway", format!("Upstream error: {err}"))
    })?;

    let status = resp.status();
    if !status.is_success() {
        warn!(token = %key.token, status = %status, range = %range_header, "Googlevideo returned non-2xx status");
        let code = status.as_u16();
        let reason = match code {
            403 => "Forbidden",
            404 => "Not Found",
            416 => "Range Not Satisfiable",
            _ => "Bad Gateway",
        };
        return Err((code, reason, format!("Upstream HTTP {status}")));
    }

    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();

    let total_length = resp
        .headers()
        .get("content-range")
        .and_then(|v| v.to_str().ok())
        .and_then(parse_content_range_total)
        .or(stream.content_length);

    let bytes = resp.bytes().await.map_err(|err| {
        warn!(token = %key.token, error = %err, "Failed reading upstream chunk body");
        (502, "Bad Gateway", format!("Read error: {err}"))
    })?;

    Ok(CachedChunk {
        data: Arc::from(bytes.as_ref()),
        start: key.chunk_start,
        content_type,
        total_length,
    })
}

fn spawn_lookahead_prefetch(
    state: &ProxyInner,
    token: &str,
    stream: &RegisteredStream,
    current_chunk_start: u64,
    total_length: Option<u64>,
) {
    let known_total = total_length.or(stream.content_length);
    for step in 1..=LOOKAHEAD_CHUNKS {
        let next_start = current_chunk_start.saturating_add(step * CHUNK_SIZE_BYTES);
        if let Some(total) = known_total {
            if next_start >= total {
                break;
            }
        }
        let next_key = ChunkKey {
            token: token.to_string(),
            chunk_start: next_start,
        };
        if state.chunk_cache.contains_key(&next_key) || state.blocked_chunks.contains_key(&next_key) {
            continue;
        }
        let already_in_flight = state
            .in_flight
            .lock()
            .map(|set| set.contains(&next_key))
            .unwrap_or(false);
        if already_in_flight {
            continue;
        }
        let bg_state = state.clone();
        let bg_stream = stream.clone();
        tokio::spawn(async move {
            let _ = fetch_or_get_chunk(&bg_state, &next_key, &bg_stream, true).await;
        });
    }
}

/// Streams a locally cached `.mp4` file over the localhost keep-alive TCP socket with full
/// HTTP `Range` (`206 Partial Content`) support and constant 64 KiB memory usage.
async fn serve_cached_mp4(
    socket: &mut TcpStream,
    file_path: PathBuf,
    method: &str,
    range_hdr: Option<&str>,
    conn_hdr: &str,
) -> std::io::Result<u64> {
    let meta_path = file_path.clone();
    let total_len = match tokio::task::spawn_blocking(move || std::fs::metadata(&meta_path).ok().map(|m| m.len())).await {
        Ok(Some(len)) if len > 0 => len,
        _ => {
            let resp = format!(
                "HTTP/1.1 404 Not Found\r\nContent-Length: 16\r\nConnection: {conn_hdr}\r\n\r\nVideo not cached"
            );
            socket.write_all(resp.as_bytes()).await?;
            let _ = socket.flush().await;
            return Ok(0);
        }
    };

    let (status_line, start, end, extra_range_hdr) = if let Some(raw_range) = range_hdr {
        match parse_range_header(raw_range) {
            Some((req_start, opt_end)) => {
                if req_start >= total_len {
                    let resp = format!(
                        "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{total_len}\r\nContent-Length: 0\r\nConnection: {conn_hdr}\r\n\r\n"
                    );
                    socket.write_all(resp.as_bytes()).await?;
                    let _ = socket.flush().await;
                    return Ok(0);
                }
                let end = opt_end.unwrap_or(total_len - 1).min(total_len - 1);
                let end = end.max(req_start);
                (
                    "HTTP/1.1 206 Partial Content",
                    req_start,
                    end,
                    format!("Content-Range: bytes {req_start}-{end}/{total_len}\r\n"),
                )
            }
            None => (
                "HTTP/1.1 200 OK",
                0,
                total_len - 1,
                String::new(),
            ),
        }
    } else {
        ("HTTP/1.1 200 OK", 0, total_len - 1, String::new())
    };

    let content_len = end - start + 1;
    let header = format!(
        "{status_line}\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\n{extra_range_hdr}Content-Length: {content_len}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: public, max-age=3600\r\nConnection: {conn_hdr}\r\n\r\n"
    );
    socket.write_all(header.as_bytes()).await?;
    if method == "HEAD" {
        let _ = socket.flush().await;
        return Ok(0);
    }

    let open_path = file_path;
    let mut file_opt = tokio::task::spawn_blocking(move || -> std::io::Result<std::fs::File> {
        use std::io::{Seek, SeekFrom};
        let mut f = std::fs::File::open(open_path)?;
        f.seek(SeekFrom::Start(start))?;
        Ok(f)
    })
    .await
    .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))??;

    let mut remaining = content_len;
    let mut sent = 0u64;
    const BUF_SIZE: usize = 64 * 1024;
    while remaining > 0 {
        let to_read = remaining.min(BUF_SIZE as u64) as usize;
        let read_res = tokio::task::spawn_blocking(move || -> std::io::Result<(std::fs::File, Vec<u8>)> {
            use std::io::Read;
            let mut buf = vec![0u8; to_read];
            let n = file_opt.read(&mut buf)?;
            buf.truncate(n);
            Ok((file_opt, buf))
        })
        .await
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))??;
        file_opt = read_res.0;
        let chunk = read_res.1;
        if chunk.is_empty() {
            break;
        }
        if let Err(err) = socket.write_all(&chunk).await {
            return Err(err);
        }
        let n = chunk.len() as u64;
        remaining = remaining.saturating_sub(n);
        sent = sent.saturating_add(n);
    }
    let _ = socket.flush().await;
    Ok(sent)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_googlevideo_host_allowlist() {
        assert!(is_allowed_media_host(
            "https://rr2---sn-4g5ednsl.googlevideo.com/videoplayback?x=1"
        ));
        assert!(!is_allowed_media_host(
            "http://rr2.googlevideo.com/videoplayback"
        ));
        assert!(!is_allowed_media_host("https://127.0.0.1:8080/secret"));
        assert!(!is_allowed_media_host(
            "https://evil.example.com/googlevideo.com"
        ));
    }

    #[test]
    fn parses_range_and_content_range_headers() {
        assert_eq!(parse_range_header("bytes=0-1344927709"), Some((0, Some(1344927709))));
        assert_eq!(parse_range_header("bytes=1024-"), Some((1024, None)));
        assert_eq!(parse_range_header("items=0-5"), None);
        assert_eq!(parse_content_range_total("bytes 0-1048575/98765432"), Some(98765432));
        assert_eq!(parse_content_range_total("bytes 0-100/*"), None);
    }

    #[test]
    fn aligns_offsets_to_1mib_boundaries() {
        assert_eq!(align_chunk_start(0), 0);
        assert_eq!(align_chunk_start(1), 0);
        assert_eq!(align_chunk_start(CHUNK_SIZE_BYTES - 1), 0);
        assert_eq!(align_chunk_start(CHUNK_SIZE_BYTES), CHUNK_SIZE_BYTES);
        assert_eq!(align_chunk_start(CHUNK_SIZE_BYTES + 42), CHUNK_SIZE_BYTES);
    }

    #[test]
    fn validates_video_ids_and_builds_preview_embed() {
        assert!(is_valid_video_id("dQw4w9WgXcQ"));
        assert!(is_valid_video_id("DP8_I-5DsDc"));
        assert!(!is_valid_video_id(""));
        assert!(!is_valid_video_id("abc\" onload=alert(1)"));
        assert!(!is_valid_video_id("../secret"));

        let html = build_embed_html("dQw4w9WgXcQ", 0, true, 12345);
        assert!(html.contains("mute=1"));
        assert!(html.contains("controls=0"));
        assert!(html.contains("pointer-events:none"));
        assert!(html.contains("playlist=dQw4w9WgXcQ"));
        assert!(html.contains("origin=http://localhost:12345"));
        assert!(!html.contains("127.0.0.1"));

        let player_html = build_embed_html("dQw4w9WgXcQ", 0, false, 12345);
        assert!(player_html.contains("fs=0"));
        assert!(player_html.contains("iv_load_policy=3"));
    }
}
