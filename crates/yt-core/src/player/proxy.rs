use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use reqwest::Client;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tracing::{debug, info, warn};

/// Cap single upstream Googlevideo range fetches to 1 MiB to avoid HTTP 403 on full-file ranges.
const MAX_PROXY_CHUNK_BYTES: u64 = 1024 * 1024;

#[derive(Clone)]
struct RegisteredStream {
    remote_url: String,
    user_agent: Option<String>,
    content_length: Option<u64>,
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

/// Lightweight localhost HTTP Range proxy (`127.0.0.1:<port>`) backed by pooled HTTP/2 `reqwest`.
/// Automatically clamps oversized `Range: bytes=0-<EOF>` requests to 1 MiB chunks so Googlevideo
/// returns HTTP 206/200 cleanly instead of HTTP 403 Forbidden.
#[derive(Clone)]
pub struct StreamProxy {
    base_url: String,
    tokens: Arc<Mutex<HashMap<String, RegisteredStream>>>,
}

impl StreamProxy {
    pub async fn start(http: Client) -> std::io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let port = listener.local_addr()?.port();
        let base_url = format!("http://127.0.0.1:{port}");
        let tokens: Arc<Mutex<HashMap<String, RegisteredStream>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let tokens_bg = tokens.clone();

        info!(base_url = %base_url, "Localhost Rust media range proxy started");

        tokio::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((socket, _)) => {
                        let client = http.clone();
                        let map = tokens_bg.clone();
                        tokio::spawn(async move {
                            if let Err(err) = handle_connection(socket, client, map, port).await {
                                debug!(error = %err, "Proxy stream closed");
                            }
                        });
                    }
                    Err(err) => {
                        warn!(error = %err, "Proxy accept error");
                        tokio::time::sleep(Duration::from_millis(50)).await;
                    }
                }
            }
        });

        Ok(Self { base_url, tokens })
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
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
        if let Ok(mut map) = self.tokens.lock() {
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
}

/// Validates a YouTube video ID strictly to prevent XSS inside the `/embed/<id>` wrapper HTML.
pub fn is_valid_video_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 20
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn build_embed_html(video_id: &str, start_secs: u64, proxy_port: u16) -> String {
    let origin = format!("http://127.0.0.1:{proxy_port}");
    let start_param = if start_secs > 5 {
        format!("&start={start_secs}")
    } else {
        String::new()
    };
    let yt_src = format!(
        "https://www.youtube.com/embed/{video_id}?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1&origin={origin}{start_param}"
    );
    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body,iframe{{margin:0;padding:0;width:100%;height:100%;background:#000;border:0;overflow:hidden;}}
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

async fn handle_connection(
    mut socket: TcpStream,
    http: Client,
    tokens: Arc<Mutex<HashMap<String, RegisteredStream>>>,
    proxy_port: u16,
) -> std::io::Result<()> {
    let mut buf = vec![0u8; 8192];
    let n = socket.read(&mut buf).await?;
    if n == 0 {
        return Ok(());
    }

    let req_text = String::from_utf8_lossy(&buf[..n]);
    let mut lines = req_text.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let path = parts.next().unwrap_or("/");

    if method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Range\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nConnection: close\r\n\r\n";
        socket.write_all(resp.as_bytes()).await?;
        let _ = socket.flush().await;
        return Ok(());
    }

    // Serve YouTube embed wrapper from http://127.0.0.1:<port>/embed/<id> so WebKit sends a valid
    // HTTP Referer header instead of stripping `tauri://localhost`, eliminating YouTube Error 153!
    if let Some(rest) = path.strip_prefix("/embed/") {
        let (video_id, query) = rest.split_once('?').unwrap_or((rest, ""));
        if !is_valid_video_id(video_id) {
            let resp = "HTTP/1.1 400 Bad Request\r\nContent-Length: 16\r\nConnection: close\r\n\r\nInvalid video ID";
            socket.write_all(resp.as_bytes()).await?;
            return Ok(());
        }
        let start_secs = query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .find(|(k, _)| *k == "start")
            .and_then(|(_, v)| v.parse::<u64>().ok())
            .unwrap_or(0);

        let body = build_embed_html(video_id, start_secs, proxy_port);
        let header = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nReferrer-Policy: strict-origin-when-cross-origin\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
            body.len()
        );
        socket.write_all(header.as_bytes()).await?;
        if method != "HEAD" {
            socket.write_all(body.as_bytes()).await?;
        }
        let _ = socket.flush().await;
        return Ok(());
    }

    let Some(token) = path
        .strip_prefix("/stream/")
        .map(|s| s.split('?').next().unwrap_or(s))
    else {
        let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found";
        socket.write_all(resp.as_bytes()).await?;
        return Ok(());
    };

    let entry = tokens.lock().ok().and_then(|m| m.get(token).cloned());
    let Some(stream) = entry else {
        let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 14\r\nConnection: close\r\n\r\nUnknown stream";
        socket.write_all(resp.as_bytes()).await?;
        return Ok(());
    };

    if !is_allowed_media_host(&stream.remote_url) {
        let resp = "HTTP/1.1 403 Forbidden\r\nContent-Length: 9\r\nConnection: close\r\n\r\nForbidden";
        socket.write_all(resp.as_bytes()).await?;
        return Ok(());
    }

    let mut raw_range: Option<String> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("range") {
                raw_range = Some(v.trim().to_string());
                break;
            }
        }
    }

    // Clamp oversized ranges (e.g. WKWebView's bytes=0-<EOF>) to 1 MiB chunks.
    let (clamped_start, clamped_end) = match raw_range.as_deref().and_then(parse_range_header) {
        Some((start, Some(end))) => {
            let max_end = start.saturating_add(MAX_PROXY_CHUNK_BYTES - 1);
            (start, Some(end.min(max_end)))
        }
        Some((start, None)) => (start, Some(start.saturating_add(MAX_PROXY_CHUNK_BYTES - 1))),
        None => (0, Some(MAX_PROXY_CHUNK_BYTES - 1)),
    };

    let mut final_end = clamped_end.unwrap_or(clamped_start + MAX_PROXY_CHUNK_BYTES - 1);
    if let Some(total) = stream.content_length {
        if total > 0 {
            final_end = final_end.min(total - 1);
        }
    }
    let clamped_range = format!("bytes={clamped_start}-{final_end}");

    let mut upstream_req = http
        .get(&stream.remote_url)
        .header("Range", &clamped_range);
    if let Some(ua) = stream.user_agent.as_deref() {
        upstream_req = upstream_req.header("User-Agent", ua);
    }

    let mut upstream = match upstream_req.send().await {
        Ok(r) => r,
        Err(err) => {
            warn!(token = %token, error = %err, "Proxy upstream request failed");
            let body = format!("Upstream error: {err}");
            let header = format!(
                "HTTP/1.1 502 Bad Gateway\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            socket.write_all(header.as_bytes()).await?;
            socket.write_all(body.as_bytes()).await?;
            return Ok(());
        }
    };

    let status = upstream.status();
    if !status.is_success() {
        warn!(token = %token, status = %status, range = %clamped_range, "Googlevideo returned non-2xx status");
    }

    let mut header_out = format!(
        "HTTP/1.1 {} {}\r\n",
        status.as_u16(),
        status.canonical_reason().unwrap_or("OK")
    );
    header_out.push_str("Access-Control-Allow-Origin: *\r\n");
    header_out.push_str("Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n");
    header_out.push_str("Accept-Ranges: bytes\r\n");

    for (lower, canonical) in [
        ("content-type", "Content-Type"),
        ("content-length", "Content-Length"),
        ("content-range", "Content-Range"),
    ] {
        if let Some(val) = upstream.headers().get(lower).and_then(|v| v.to_str().ok()) {
            header_out.push_str(&format!("{canonical}: {val}\r\n"));
        }
    }
    header_out.push_str("Connection: close\r\n\r\n");
    socket.write_all(header_out.as_bytes()).await?;
    let _ = socket.flush().await;

    if method == "HEAD" {
        return Ok(());
    }

    while let Ok(Some(chunk)) = upstream.chunk().await {
        if socket.write_all(&chunk).await.is_err() {
            break;
        }
    }
    let _ = socket.flush().await;

    Ok(())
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
    fn parses_range_headers() {
        assert_eq!(parse_range_header("bytes=0-1344927709"), Some((0, Some(1344927709))));
        assert_eq!(parse_range_header("bytes=1024-"), Some((1024, None)));
        assert_eq!(parse_range_header("items=0-5"), None);
    }

    #[test]
    fn validates_video_ids_for_embed_wrapper() {
        assert!(is_valid_video_id("dQw4w9WgXcQ"));
        assert!(is_valid_video_id("DP8_I-5DsDc"));
        assert!(!is_valid_video_id(""));
        assert!(!is_valid_video_id("abc\" onload=alert(1)"));
        assert!(!is_valid_video_id("../secret"));
    }
}
