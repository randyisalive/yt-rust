use std::sync::Mutex;

use tauri::{AppHandle, Emitter, State};

pub const MEDIA_CONTROL_EVENT: &str = "media:control";

#[cfg(target_os = "macos")]
pub struct MediaState {
    controls: Mutex<Option<souvlaki::MediaControls>>,
}

#[cfg(not(target_os = "macos"))]
pub struct MediaState {
    _unused: Mutex<()>,
}

impl Default for MediaState {
    fn default() -> Self {
        #[cfg(target_os = "macos")]
        {
            Self {
                controls: Mutex::new(None),
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            Self {
                _unused: Mutex::new(()),
            }
        }
    }
}

#[cfg(target_os = "macos")]
pub fn init_media_controls(app: &AppHandle, state: &MediaState) {
    use souvlaki::{MediaControlEvent, MediaControls, PlatformConfig, SeekDirection};

    let config = PlatformConfig {
        dbus_name: "yt_rust",
        display_name: "yt-rust",
        hwnd: None,
    };

    let mut controls = match MediaControls::new(config) {
        Ok(c) => c,
        Err(err) => {
            tracing::warn!(error = ?err, "Failed to initialize macOS Now Playing controls");
            return;
        }
    };

    let app_handle = app.clone();
    if let Err(err) = controls.attach(move |event: MediaControlEvent| {
        let action = match event {
            MediaControlEvent::Play => "play",
            MediaControlEvent::Pause => "pause",
            MediaControlEvent::Toggle => "toggle",
            MediaControlEvent::SeekBy(SeekDirection::Backward, _) => "seek_back",
            MediaControlEvent::SeekBy(SeekDirection::Forward, _) => "seek_forward",
            _ => return,
        };
        let _ = app_handle.emit(MEDIA_CONTROL_EVENT, action);
    }) {
        tracing::warn!(error = ?err, "Failed to attach macOS media key listener");
        return;
    }

    if let Ok(mut guard) = state.controls.lock() {
        *guard = Some(controls);
    }
    tracing::info!("macOS Now Playing & hardware media key controls initialized");
}

#[cfg(not(target_os = "macos"))]
pub fn init_media_controls(_app: &AppHandle, _state: &MediaState) {}

#[tauri::command]
pub fn update_now_playing(
    state: State<'_, MediaState>,
    title: String,
    author: String,
    thumbnail_url: Option<String>,
    is_playing: bool,
    duration_seconds: Option<u64>,
) {
    #[cfg(target_os = "macos")]
    {
        use souvlaki::{MediaMetadata, MediaPlayback};
        use std::time::Duration;

        if let Ok(mut guard) = state.controls.lock() {
            if let Some(controls) = guard.as_mut() {
                let _ = controls.set_metadata(MediaMetadata {
                    title: Some(&title),
                    artist: Some(&author),
                    album: Some("YouTube"),
                    cover_url: thumbnail_url.as_deref(),
                    duration: duration_seconds.filter(|&d| d > 0).map(Duration::from_secs),
                });
                let playback = if is_playing {
                    MediaPlayback::Playing { progress: None }
                } else {
                    MediaPlayback::Paused { progress: None }
                };
                let _ = controls.set_playback(playback);
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (state, title, author, thumbnail_url, is_playing, duration_seconds);
    }
}

#[tauri::command]
pub fn clear_now_playing(state: State<'_, MediaState>) {
    #[cfg(target_os = "macos")]
    {
        use souvlaki::MediaPlayback;
        if let Ok(mut guard) = state.controls.lock() {
            if let Some(controls) = guard.as_mut() {
                let _ = controls.set_playback(MediaPlayback::Stopped);
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = state;
    }
}
