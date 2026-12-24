use std::time::Duration;

use chrono::Utc;
use reqwest::Client;
use serde_json::{json, Value};
use tracing::info;

use crate::auth::session::GoogleSession;
use crate::auth::signer::{build_auth_headers, YOUTUBE_ORIGIN, YOUTUBE_WEB_CLIENT_VERSION};
use crate::error::{CoreError, Result};
use crate::player::models::{
    CaptionTrack, PlaybackStreamSet, PlaybackTracking, StreamFormat, VideoDetails,
};

/// Enhanced bitrate YouTube Premium `itag` values (e.g. 1080p Premium VP9 / AVC / AV1).
const PREMIUM_ITAGS: &[u32] = &[616, 356, 721];

/// Authenticated `/youtubei/v1/player` resolver unlocking YouTube Premium bitrates & ad-free streams.
#[derive(Clone)]
pub struct PlayerResolver {
    http: Client,
}

impl Default for PlayerResolver {
    fn default() -> Self {
        Self::new()
    }
}

impl PlayerResolver {
    pub fn new() -> Self {
        let http = Client::builder()
            .pool_max_idle_per_host(8)
            .tcp_keepalive(Duration::from_secs(45))
            .timeout(Duration::from_secs(15))
            .gzip(true)
            .brotli(true)
            .build()
            .expect("failed to build PlayerResolver client");
        Self { http }
    }

    pub fn from_client(http: Client) -> Self {
        Self { http }
    }

    pub async fn resolve(
        &self,
        session: Option<&GoogleSession>,
        video_id: &str,
    ) -> Result<PlaybackStreamSet> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/player?prettyPrint=false");
        let body = json!({
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true,
            "context": {
                "client": {
                    "clientName": "WEB",
                    "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            }
        });

        let mut req = self.http.post(&url).json(&body);
        if let Some(sess) = session {
            req = req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
        }

        let response = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Player request failed: {e}")))?;

        if !response.status().is_success() {
            return Err(CoreError::Internal(format!(
                "YouTube player returned HTTP {}",
                response.status()
            )));
        }

        let payload: Value = response
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid player JSON: {e}")))?;

        let stream_set = parse_player_response(&payload, video_id)?;
        info!(
            video_id = %video_id,
            progressive = stream_set.progressive_formats.len(),
            adaptive_video = stream_set.video_formats.len(),
            adaptive_audio = stream_set.audio_formats.len(),
            premium = stream_set.has_premium_quality,
            "Resolved player streams"
        );
        Ok(stream_set)
    }
}

/// Parses InnerTube `/youtubei/v1/player` JSON into structured formats, captions, details, and tracking URLs.
pub fn parse_player_response(payload: &Value, fallback_video_id: &str) -> Result<PlaybackStreamSet> {
    let playability = payload
        .pointer("/playabilityStatus/status")
        .and_then(|v| v.as_str())
        .unwrap_or("OK");

    if playability != "OK" && playability != "LIVE_STREAM_OFFLINE" {
        let reason = payload
            .pointer("/playabilityStatus/reason")
            .and_then(|v| v.as_str())
            .unwrap_or("Video unavailable");
        return Err(CoreError::Internal(format!("Unplayable ({playability}): {reason}")));
    }

    let vd = payload.get("videoDetails").unwrap_or(&Value::Null);
    let details = VideoDetails {
        video_id: vd
            .get("videoId")
            .and_then(|v| v.as_str())
            .unwrap_or(fallback_video_id)
            .to_string(),
        title: vd
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled Video")
            .to_string(),
        author: vd
            .get("author")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown Channel")
            .to_string(),
        channel_id: vd.get("channelId").and_then(|v| v.as_str()).map(|s| s.to_string()),
        length_seconds: vd
            .get("lengthSeconds")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .or_else(|| vd.get("lengthSeconds").and_then(|v| v.as_u64()))
            .unwrap_or(0),
        view_count_text: vd
            .get("viewCount")
            .and_then(|v| v.as_str())
            .map(|s| format!("{s} views")),
        description: vd
            .get("shortDescription")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        thumbnail_url: vd
            .pointer("/thumbnail/thumbnails")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.last())
            .and_then(|t| t.get("url"))
            .and_then(|u| u.as_str())
            .map(|s| s.to_string()),
        is_live: vd.get("isLive").and_then(|v| v.as_bool()).unwrap_or(false),
    };

    let mut progressive_formats = Vec::new();
    let mut video_formats = Vec::new();
    let mut audio_formats = Vec::new();
    let mut has_premium_quality = false;

    if let Some(arr) = payload
        .pointer("/streamingData/formats")
        .and_then(|v| v.as_array())
    {
        for f in arr {
            if let Some(fmt) = parse_format(f, true) {
                progressive_formats.push(fmt);
            }
        }
    }

    if let Some(arr) = payload
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array())
    {
        for f in arr {
            if let Some(fmt) = parse_format(f, false) {
                if fmt.is_premium_bitrate {
                    has_premium_quality = true;
                }
                if fmt.is_audio_only {
                    audio_formats.push(fmt);
                } else {
                    video_formats.push(fmt);
                }
            }
        }
    }

    progressive_formats.sort_by(|a, b| b.height.unwrap_or(0).cmp(&a.height.unwrap_or(0)).then(b.bitrate.cmp(&a.bitrate)));
    video_formats.sort_by(|a, b| {
        b.height
            .unwrap_or(0)
            .cmp(&a.height.unwrap_or(0))
            .then(b.is_premium_bitrate.cmp(&a.is_premium_bitrate))
            .then(b.bitrate.cmp(&a.bitrate))
    });
    audio_formats.sort_by_key(|a| std::cmp::Reverse(a.bitrate));

    let captions = parse_captions(payload);
    let tracking = PlaybackTracking {
        playback_url: payload
            .pointer("/playbackTracking/videostatsPlaybackUrl/baseUrl")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        watchtime_url: payload
            .pointer("/playbackTracking/videostatsWatchtimeUrl/baseUrl")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
    };

    let hls_manifest_url = payload
        .pointer("/streamingData/hlsManifestUrl")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Ok(PlaybackStreamSet {
        details,
        progressive_formats,
        video_formats,
        audio_formats,
        captions,
        tracking,
        has_premium_quality,
        hls_manifest_url,
        fetched_at: Utc::now().timestamp(),
    })
}

fn parse_format(f: &Value, is_progressive: bool) -> Option<StreamFormat> {
    let url = f.get("url").and_then(|v| v.as_str())?;
    let itag = f.get("itag").and_then(|v| v.as_u64())? as u32;
    let mime_type = f.get("mimeType").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let is_audio_only = mime_type.starts_with("audio/");
    let is_video_only = !is_progressive && !is_audio_only;

    let raw_label = f.get("qualityLabel").and_then(|v| v.as_str()).map(|s| s.to_string());
    let is_premium_bitrate = PREMIUM_ITAGS.contains(&itag)
        || raw_label
            .as_deref()
            .map(|l| l.to_ascii_lowercase().contains("premium"))
            .unwrap_or(false);

    let quality_label = if is_premium_bitrate {
        Some(
            raw_label
                .filter(|l| l.to_ascii_lowercase().contains("premium"))
                .unwrap_or_else(|| "1080p Premium".to_string()),
        )
    } else {
        raw_label
    };

    let codec = mime_type
        .split("codecs=\"")
        .nth(1)
        .and_then(|s| s.split('"').next())
        .unwrap_or("unknown")
        .to_string();

    Some(StreamFormat {
        itag,
        url: url.to_string(),
        mime_type,
        quality_label,
        width: f.get("width").and_then(|v| v.as_u64()).map(|n| n as u32),
        height: f.get("height").and_then(|v| v.as_u64()).map(|n| n as u32),
        fps: f.get("fps").and_then(|v| v.as_u64()).map(|n| n as u32),
        bitrate: f.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0),
        content_length: f
            .get("contentLength")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok()),
        is_audio_only,
        is_video_only,
        is_progressive,
        is_premium_bitrate,
        codec,
    })
}

fn parse_captions(payload: &Value) -> Vec<CaptionTrack> {
    let mut out = Vec::new();
    let Some(arr) = payload
        .pointer("/captions/playerCaptionsTracklistRenderer/captionTracks")
        .and_then(|v| v.as_array())
    else {
        return out;
    };

    for track in arr {
        let Some(base_url) = track.get("baseUrl").and_then(|v| v.as_str()) else {
            continue;
        };
        let language_code = track
            .get("languageCode")
            .and_then(|v| v.as_str())
            .unwrap_or("en")
            .to_string();
        let name = track
            .pointer("/name/simpleText")
            .and_then(|v| v.as_str())
            .or_else(|| {
                track
                    .pointer("/name/runs/0/text")
                    .and_then(|v| v.as_str())
            })
            .unwrap_or(&language_code)
            .to_string();
        let is_auto_generated = track.get("kind").and_then(|v| v.as_str()) == Some("asr");

        out.push(CaptionTrack {
            language_code,
            name,
            base_url: base_url.to_string(),
            is_auto_generated,
        });
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_premium_and_progressive_formats() {
        let sample = json!({
            "playabilityStatus": { "status": "OK" },
            "videoDetails": {
                "videoId": "vidPremium1",
                "title": "4K Rust Demo",
                "author": "Ferris",
                "channelId": "UCferris",
                "lengthSeconds": "612",
                "viewCount": "12345",
                "shortDescription": "Demo video"
            },
            "streamingData": {
                "formats": [
                    {
                        "itag": 22,
                        "url": "https://rr1---sn-test.googlevideo.com/videoplayback?itag=22",
                        "mimeType": "video/mp4; codecs=\"avc1.64001F, mp4a.40.2\"",
                        "qualityLabel": "720p",
                        "width": 1280,
                        "height": 720,
                        "bitrate": 1200000
                    }
                ],
                "adaptiveFormats": [
                    {
                        "itag": 616,
                        "url": "https://rr1---sn-test.googlevideo.com/videoplayback?itag=616",
                        "mimeType": "video/webm; codecs=\"vp09.00.40.08\"",
                        "qualityLabel": "1080p",
                        "width": 1920,
                        "height": 1080,
                        "bitrate": 4500000
                    },
                    {
                        "itag": 251,
                        "url": "https://rr1---sn-test.googlevideo.com/videoplayback?itag=251",
                        "mimeType": "audio/webm; codecs=\"opus\"",
                        "bitrate": 160000
                    }
                ]
            },
            "playbackTracking": {
                "videostatsPlaybackUrl": { "baseUrl": "https://s.youtube.com/api/stats/playback" },
                "videostatsWatchtimeUrl": { "baseUrl": "https://s.youtube.com/api/stats/watchtime" }
            }
        });

        let parsed = parse_player_response(&sample, "vidPremium1").expect("parse");
        assert!(parsed.has_premium_quality);
        assert_eq!(parsed.progressive_formats.len(), 1);
        assert_eq!(parsed.video_formats[0].quality_label.as_deref(), Some("1080p Premium"));
        assert_eq!(parsed.audio_formats[0].itag, 251);
        assert!(parsed.tracking.watchtime_url.is_some());
    }
}
