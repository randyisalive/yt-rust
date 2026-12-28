use std::collections::HashSet;
use std::time::Duration;

use chrono::Utc;
use reqwest::Client;
use serde_json::{json, Value};
use tracing::{debug, info, warn};

use crate::auth::session::GoogleSession;
use crate::auth::signer::{
    build_auth_headers, DEFAULT_USER_AGENT, YOUTUBE_ORIGIN, YOUTUBE_WEB_CLIENT_VERSION,
};
use crate::error::{CoreError, Result};
use crate::player::models::{
    CaptionTrack, PlaybackStreamSet, PlaybackTracking, StreamFormat, VideoDetails,
};

/// Enhanced bitrate YouTube Premium `itag` values (e.g. 1080p Premium VP9 / AVC / AV1).
const PREMIUM_ITAGS: &[u32] = &[616, 356, 721];

const ANDROID_VR_CLIENT_VERSION: &str = "1.60.19";
const ANDROID_VR_USER_AGENT: &str =
    "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";

const ANDROID_CLIENT_VERSION: &str = "20.10.38";
const ANDROID_USER_AGENT: &str =
    "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip";

const IOS_CLIENT_VERSION: &str = "20.10.4";
const IOS_USER_AGENT: &str =
    "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";

#[derive(Clone, Copy)]
enum PlayerClientProfile {
    AndroidVr,
    Ios,
    Android,
    Web,
}

impl PlayerClientProfile {
    fn name(&self) -> &'static str {
        match self {
            PlayerClientProfile::AndroidVr => "ANDROID_VR",
            PlayerClientProfile::Ios => "IOS",
            PlayerClientProfile::Android => "ANDROID",
            PlayerClientProfile::Web => "WEB",
        }
    }

    fn user_agent(&self) -> &'static str {
        match self {
            PlayerClientProfile::AndroidVr => ANDROID_VR_USER_AGENT,
            PlayerClientProfile::Ios => IOS_USER_AGENT,
            PlayerClientProfile::Android => ANDROID_USER_AGENT,
            PlayerClientProfile::Web => DEFAULT_USER_AGENT,
        }
    }

    fn client_context(&self) -> Value {
        match self {
            PlayerClientProfile::AndroidVr => json!({
                "clientName": "ANDROID_VR",
                "clientVersion": ANDROID_VR_CLIENT_VERSION,
                "deviceMake": "Oculus",
                "deviceModel": "Quest 3",
                "androidSdkVersion": 32,
                "osName": "Android",
                "osVersion": "12L",
                "hl": "en",
                "gl": "US"
            }),
            PlayerClientProfile::Android => json!({
                "clientName": "ANDROID",
                "clientVersion": ANDROID_CLIENT_VERSION,
                "androidSdkVersion": 34,
                "osName": "Android",
                "osVersion": "14",
                "hl": "en",
                "gl": "US"
            }),
            PlayerClientProfile::Ios => json!({
                "clientName": "IOS",
                "clientVersion": IOS_CLIENT_VERSION,
                "deviceMake": "Apple",
                "deviceModel": "iPhone16,2",
                "osName": "iPhone",
                "osVersion": "18.3.0.22D63",
                "hl": "en",
                "gl": "US"
            }),
            PlayerClientProfile::Web => json!({
                "clientName": "WEB",
                "clientVersion": YOUTUBE_WEB_CLIENT_VERSION,
                "hl": "en",
                "gl": "US"
            }),
        }
    }
}

/// Multi-client `/youtubei/v1/player` resolver.
/// Uses `ANDROID_VR` -> `IOS` -> `ANDROID` -> authenticated `WEB` fallback so direct `HTTP 206`
/// playable URLs and HLS manifests work reliably without `signatureCipher` / SABR / PO-Token blocks.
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
        let profiles = [
            PlayerClientProfile::AndroidVr,
            PlayerClientProfile::Ios,
            PlayerClientProfile::Android,
            PlayerClientProfile::Web,
        ];

        let mut last_err: Option<CoreError> = None;

        for profile in profiles {
            match self.resolve_with_profile(profile, session, video_id).await {
                Ok(set) => {
                    let has_playable = !set.video_formats.is_empty()
                        || !set.progressive_formats.is_empty()
                        || set.hls_manifest_url.is_some();
                    if has_playable {
                        info!(
                            video_id = %video_id,
                            client = profile.name(),
                            progressive = set.progressive_formats.len(),
                            adaptive_video = set.video_formats.len(),
                            adaptive_audio = set.audio_formats.len(),
                            hls = set.hls_manifest_url.is_some(),
                            premium = set.has_premium_quality,
                            "Resolved playable streams"
                        );
                        return Ok(set);
                    }
                    debug!(
                        video_id = %video_id,
                        client = profile.name(),
                        "Player profile returned zero direct stream URLs; trying fallback"
                    );
                }
                Err(err) => {
                    warn!(
                        video_id = %video_id,
                        client = profile.name(),
                        error = %err,
                        "Player profile failed; trying fallback"
                    );
                    last_err = Some(err);
                }
            }
        }

        Err(last_err.unwrap_or_else(|| {
            CoreError::Internal("No playable stream URLs returned by YouTube".to_string())
        }))
    }

    /// Resolves playable stream sets across every supported InnerTube client profile
    /// (`ANDROID_VR`, `IOS`, `ANDROID`, `WEB`) so downloaders can fail over when one
    /// client's URLs return HTTP 403 due to PO-Token / GVS attestation.
    pub async fn resolve_all(
        &self,
        session: Option<&GoogleSession>,
        video_id: &str,
    ) -> Vec<(&'static str, PlaybackStreamSet)> {
        let profiles = [
            PlayerClientProfile::AndroidVr,
            PlayerClientProfile::Ios,
            PlayerClientProfile::Android,
            PlayerClientProfile::Web,
        ];
        let mut results = Vec::new();
        for profile in profiles {
            if let Ok(set) = self.resolve_with_profile(profile, session, video_id).await {
                if !set.video_formats.is_empty()
                    || !set.progressive_formats.is_empty()
                    || set.hls_manifest_url.is_some()
                {
                    info!(
                        video_id = %video_id,
                        client = profile.name(),
                        progressive = set.progressive_formats.len(),
                        adaptive_video = set.video_formats.len(),
                        adaptive_audio = set.audio_formats.len(),
                        hls = set.hls_manifest_url.is_some(),
                        "Resolved candidate profile for download"
                    );
                    results.push((profile.name(), set));
                }
            }
        }
        results
    }

    async fn resolve_with_profile(
        &self,
        profile: PlayerClientProfile,
        session: Option<&GoogleSession>,
        video_id: &str,
    ) -> Result<PlaybackStreamSet> {
        let url = format!("{YOUTUBE_ORIGIN}/youtubei/v1/player?prettyPrint=false");
        let body = json!({
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true,
            "context": {
                "client": profile.client_context()
            }
        });

        let mut req = self
            .http
            .post(&url)
            .header("Content-Type", "application/json")
            .header("User-Agent", profile.user_agent())
            .json(&body);

        // Attach Google cookies only on WEB profile (mobile client endpoints reject WEB cookies).
        if matches!(profile, PlayerClientProfile::Web) {
            if let Some(sess) = session {
                req = req.headers(build_auth_headers(sess, YOUTUBE_ORIGIN));
            }
        }

        let response = req
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("Player request failed: {e}")))?;

        if !response.status().is_success() {
            return Err(CoreError::Internal(format!(
                "YouTube player ({}) returned HTTP {}",
                profile.name(),
                response.status()
            )));
        }

        let payload: Value = response
            .json()
            .await
            .map_err(|e| CoreError::Internal(format!("Invalid player JSON: {e}")))?;

        parse_player_response_with_ua(&payload, video_id, Some(profile.user_agent()))
    }
}

/// Parses InnerTube `/youtubei/v1/player` JSON into structured formats, captions, details, and tracking URLs.
pub fn parse_player_response(payload: &Value, fallback_video_id: &str) -> Result<PlaybackStreamSet> {
    parse_player_response_with_ua(payload, fallback_video_id, None)
}

pub fn parse_player_response_with_ua(
    payload: &Value,
    fallback_video_id: &str,
    user_agent: Option<&str>,
) -> Result<PlaybackStreamSet> {
    let playability = payload
        .pointer("/playabilityStatus/status")
        .and_then(|v| v.as_str())
        .unwrap_or("OK");

    if playability != "OK" && playability != "LIVE_STREAM_OFFLINE" {
        let reason = payload
            .pointer("/playabilityStatus/reason")
            .and_then(|v| v.as_str())
            .unwrap_or("Video unavailable");
        return Err(CoreError::Internal(format!(
            "Unplayable ({playability}): {reason}"
        )));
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
        channel_id: vd
            .get("channelId")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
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
    let mut seen_video_itags = HashSet::new();
    let mut seen_audio_itags = HashSet::new();
    let mut has_premium_quality = false;

    if let Some(arr) = payload
        .pointer("/streamingData/formats")
        .and_then(|v| v.as_array())
    {
        for f in arr {
            if let Some(fmt) = parse_format(f, true, user_agent) {
                progressive_formats.push(fmt);
            }
        }
    }

    if let Some(arr) = payload
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array())
    {
        for f in arr {
            if let Some(fmt) = parse_format(f, false, user_agent) {
                if fmt.is_premium_bitrate {
                    has_premium_quality = true;
                }
                if fmt.is_audio_only {
                    // Prefer first (default/original language) track per itag.
                    if seen_audio_itags.insert(fmt.itag) {
                        audio_formats.push(fmt);
                    }
                } else if seen_video_itags.insert(fmt.itag) {
                    video_formats.push(fmt);
                }
            }
        }
    }

    progressive_formats.sort_by(|a, b| {
        b.height
            .unwrap_or(0)
            .cmp(&a.height.unwrap_or(0))
            .then(b.bitrate.cmp(&a.bitrate))
    });
    video_formats.sort_by(|a, b| {
        // Prefer highest resolution, then H.264/MP4 compatibility for native WKWebView decoding.
        let a_avc = a.mime_type.starts_with("video/mp4") && a.codec.starts_with("avc1");
        let b_avc = b.mime_type.starts_with("video/mp4") && b.codec.starts_with("avc1");
        b.height
            .unwrap_or(0)
            .cmp(&a.height.unwrap_or(0))
            .then(b.is_premium_bitrate.cmp(&a.is_premium_bitrate))
            .then(b_avc.cmp(&a_avc))
            .then(b.bitrate.cmp(&a.bitrate))
    });
    audio_formats.sort_by(|a, b| {
        // Prefer audio/mp4 (AAC itag 140) for universal WKWebView / Safari playback.
        let a_mp4 = a.mime_type.starts_with("audio/mp4");
        let b_mp4 = b.mime_type.starts_with("audio/mp4");
        b_mp4.cmp(&a_mp4).then(b.bitrate.cmp(&a.bitrate))
    });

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

fn parse_format(f: &Value, is_progressive: bool, user_agent: Option<&str>) -> Option<StreamFormat> {
    let url = f.get("url").and_then(|v| v.as_str())?;
    let itag = f.get("itag").and_then(|v| v.as_u64())? as u32;
    let mime_type = f
        .get("mimeType")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let is_audio_only = mime_type.starts_with("audio/");
    let is_video_only = !is_progressive && !is_audio_only;

    let raw_label = f
        .get("qualityLabel")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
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
        user_agent: user_agent.map(|s| s.to_string()),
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
                    },
                    {
                        "itag": 140,
                        "url": "https://rr1---sn-test.googlevideo.com/videoplayback?itag=140",
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "bitrate": 130000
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
        assert_eq!(
            parsed.video_formats[0].quality_label.as_deref(),
            Some("1080p Premium")
        );
        // AAC audio/mp4 (itag 140) is prioritized first for universal WKWebView compatibility.
        assert_eq!(parsed.audio_formats[0].itag, 140);
        assert!(parsed.tracking.watchtime_url.is_some());
    }
}
