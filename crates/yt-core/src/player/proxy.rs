use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use reqwest::Client;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tracing::{debug, info, warn};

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

/// Lightweight localhost HTTP Range proxy (`127.0.0.1:<port>`) backed by pooled HTTP/2 `reqwest`.
/// Eliminates CORS issues and maps short opaque tokens -> signed Googlevideo URLs.
#[derive(Clone)]
pub struct StreamProxy {
    base_url: String,
    tokens: Arc<Mutex<HashMap<String, String>>>,
}

impl StreamProxy {
    /// Starts the proxy on an ephemeral localhost port (`127.0.0.1:0`).
    pub async fn start(http: Client) -> std::io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let port = listener.local_addr()?.port();
        let base_url = format!("http://127.0.0.1:{port}");
        let tokens: Arc<Mutex<HashMap<String, String>>> = Arc::new(Mutex::new(HashMap::new()));
        let tokens_bg = tokens.clone();

        info!(base_url = %base_url, "Localhost Rust media range proxy started");

        tokio::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((socket, _)) => {
                        let client = http.clone();
                        let map = tokens_bg.clone();
                        tokio::spawn(async move {
                            if let Err(err) = handle_connection(socket, client, map).await {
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

    /// Registers a Googlevideo URL and returns a local `http://127.0.0.1:<port>/stream/<token>` URL.
    pub fn register_stream(&self, video_id: &str, itag: u32, remote_url: String) -> String {
        let token = format!("{video_id}_{itag}");
        if let Ok(mut map) = self.tokens.lock() {
            if map.len() > 256 {
                map.clear();
            }
            map.insert(token.clone(), remote_url);
        }
        format!("{}/stream/{token}", self.base_url)
    }
}

async fn handle_connection(
    mut socket: TcpStream,
    http: Client,
    tokens: Arc<Mutex<HashMap<String, String>>>,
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
        return Ok(());
    }

    let Some(token) = path.strip_prefix("/stream/").map(|s| s.split('?').next().unwrap_or(s)) else {
        let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found";
        socket.write_all(resp.as_bytes()).await?;
        return Ok(());
    };

    let target_url = tokens.lock().ok().and_then(|m| m.get(token).cloned());
    let Some(remote_url) = target_url else {
        let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 14\r\nConnection: close\r\n\r\nUnknown stream";
        socket.write_all(resp.as_bytes()).await?;
        return Ok(());
    };

    if !is_allowed_media_host(&remote_url) {
        let resp = "HTTP/1.1 403 Forbidden\r\nContent-Length: 9\r\nConnection: close\r\n\r\nForbidden";
        socket.write_all(resp.as_bytes()).await?;
        return Ok(());
    }

    let mut range_header: Option<String> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
                break;
            }
        }
    }

    let mut upstream_req = http.get(&remote_url);
    if let Some(range) = range_header {
        upstream_req = upstream_req.header("Range", range);
    }

    let mut upstream = match upstream_req.send().await {
        Ok(r) => r,
        Err(err) => {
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
    let status_line = format!(
        "HTTP/1.1 {} {}\r\n",
        status.as_u16(),
        status.canonical_reason().unwrap_or("OK")
    );
    let mut header_out = status_line;
    header_out.push_str("Access-Control-Allow-Origin: *\r\n");
    header_out.push_str("Accept-Ranges: bytes\r\n");

    for name in ["content-type", "content-length", "content-range"] {
        if let Some(val) = upstream.headers().get(name).and_then(|v| v.to_str().ok()) {
            header_out.push_str(&format!("{name}: {val}\r\n"));
        }
    }
    header_out.push_str("Connection: close\r\n\r\n");
    socket.write_all(header_out.as_bytes()).await?;

    if method == "HEAD" {
        return Ok(());
    }

    while let Ok(Some(chunk)) = upstream.chunk().await {
        if socket.write_all(&chunk).await.is_err() {
            break;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_googlevideo_host_allowlist() {
        assert!(is_allowed_media_host("https://rr2---sn-4g5ednsl.googlevideo.com/videoplayback?x=1"));
        assert!(!is_allowed_media_host("http://rr2.googlevideo.com/videoplayback"));
        assert!(!is_allowed_media_host("https://127.0.0.1:8080/secret"));
        assert!(!is_allowed_media_host("https://evil.example.com/googlevideo.com"));
    }
}
