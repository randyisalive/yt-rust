use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewUrl,
    WebviewWindowBuilder,
};

pub const PIP_WINDOW_LABEL: &str = "pip";
pub const PIP_LOAD_EVENT: &str = "pip:load";
pub const PIP_CLOSED_EVENT: &str = "pip:closed";

const PIP_DEFAULT_WIDTH: f64 = 440.0;
const PIP_DEFAULT_HEIGHT: f64 = 248.0; // 16:9
const PIP_MIN_WIDTH: f64 = 280.0;
const PIP_MIN_HEIGHT: f64 = 158.0;
const PIP_MARGIN_RIGHT: f64 = 24.0;
const PIP_MARGIN_BOTTOM: f64 = 84.0; // Clears macOS Dock comfortably

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipPayload {
    pub video_id: String,
    pub title: String,
    pub author: String,
    pub start_seconds: f64,
    pub embed_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipClosedPayload {
    pub video_id: Option<String>,
    pub current_time: f64,
    pub expand_main: bool,
}

#[derive(Default)]
pub struct PipState {
    active: Mutex<Option<PipPayload>>,
    last_time: Mutex<f64>,
    closed_by_command: Mutex<bool>,
}

impl PipState {
    pub fn current(&self) -> Option<PipPayload> {
        self.active.lock().ok().and_then(|g| g.clone())
    }

    fn set_active(&self, payload: Option<PipPayload>) {
        if let Ok(mut g) = self.active.lock() {
            *g = payload;
        }
    }

    fn set_last_time(&self, sec: f64) {
        if sec.is_finite() && sec >= 0.0 {
            if let Ok(mut g) = self.last_time.lock() {
                *g = sec;
            }
        }
    }

    fn take_last_time(&self) -> f64 {
        self.last_time
            .lock()
            .map(|mut g| {
                let v = *g;
                *g = 0.0;
                v
            })
            .unwrap_or(0.0)
    }

    fn mark_command_close(&self, val: bool) {
        if let Ok(mut g) = self.closed_by_command.lock() {
            *g = val;
        }
    }

    fn take_command_close(&self) -> bool {
        self.closed_by_command
            .lock()
            .map(|mut g| {
                let v = *g;
                *g = false;
                v
            })
            .unwrap_or(false)
    }
}

fn validate_video_id(id: &str) -> Result<(), String> {
    if yt_core::player::proxy::is_valid_video_id(id) {
        Ok(())
    } else {
        Err("Invalid YouTube video ID".to_string())
    }
}

fn build_pip_embed_url(proxy_base: &str, video_id: &str, start_seconds: f64) -> String {
    let secs = if start_seconds.is_finite() && start_seconds > 5.0 {
        start_seconds.floor() as u64
    } else {
        0
    };
    if secs > 0 {
        format!("{proxy_base}/embed/{video_id}?start={secs}")
    } else {
        format!("{proxy_base}/embed/{video_id}")
    }
}

fn compute_bottom_right_position(app: &AppHandle) -> (f64, f64) {
    let monitor = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());

    if let Some(m) = monitor {
        let scale = m.scale_factor();
        let pos = m.position();
        let size = m.size();
        let origin_x = pos.x as f64 / scale;
        let origin_y = pos.y as f64 / scale;
        let width = size.width as f64 / scale;
        let height = size.height as f64 / scale;
        let x = (origin_x + width - PIP_DEFAULT_WIDTH - PIP_MARGIN_RIGHT).max(origin_x + 16.0);
        let y = (origin_y + height - PIP_DEFAULT_HEIGHT - PIP_MARGIN_BOTTOM).max(origin_y + 32.0);
        return (x, y);
    }

    (80.0, 80.0)
}

#[tauri::command]
pub fn get_pip_state(state: State<'_, PipState>) -> Option<PipPayload> {
    state.current()
}

#[tauri::command]
pub fn update_pip_time(state: State<'_, PipState>, current_time: f64) {
    state.set_last_time(current_time);
}

#[tauri::command]
pub fn open_native_pip(
    app: AppHandle,
    pip_state: State<'_, PipState>,
    app_state: State<'_, crate::AppState>,
    video_id: String,
    title: String,
    author: String,
    start_seconds: f64,
) -> Result<PipPayload, String> {
    validate_video_id(&video_id)?;

    let safe_start = if start_seconds.is_finite() && start_seconds >= 0.0 {
        start_seconds
    } else {
        0.0
    };
    let embed_url = build_pip_embed_url(app_state.stream_proxy.base_url(), &video_id, safe_start);

    let payload = PipPayload {
        video_id,
        title: if title.trim().is_empty() {
            "Picture-in-Picture".to_string()
        } else {
            title
        },
        author,
        start_seconds: safe_start,
        embed_url,
    };

    pip_state.set_active(Some(payload.clone()));
    pip_state.set_last_time(safe_start);
    pip_state.mark_command_close(false);

    if let Some(existing) = app.get_webview_window(PIP_WINDOW_LABEL) {
        let _ = existing.set_title(&payload.title);
        let _ = existing.set_always_on_top(true);
        let _ = existing.set_visible_on_all_workspaces(true);
        let _ = existing.show();
        let _ = existing.emit(PIP_LOAD_EVENT, payload.clone());
        return Ok(payload);
    }

    let (x, y) = compute_bottom_right_position(&app);
    let url = WebviewUrl::App("index.html?pip=1".into());

    let mut builder = WebviewWindowBuilder::new(&app, PIP_WINDOW_LABEL, url)
        .title(&payload.title)
        .inner_size(PIP_DEFAULT_WIDTH, PIP_DEFAULT_HEIGHT)
        .min_inner_size(PIP_MIN_WIDTH, PIP_MIN_HEIGHT)
        .position(x, y)
        .decorations(false)
        .resizable(true)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .shadow(true)
        .focused(false);

    #[cfg(target_os = "macos")]
    {
        builder = builder.transparent(true);
    }

    let win = builder
        .build()
        .map_err(|e| format!("Failed to open Picture-in-Picture window: {e}"))?;

    // Explicitly reinforce logical size/position and workspace pinning after creation.
    let _ = win.set_size(LogicalSize::new(PIP_DEFAULT_WIDTH, PIP_DEFAULT_HEIGHT));
    let _ = win.set_position(LogicalPosition::new(x, y));
    let _ = win.set_always_on_top(true);
    let _ = win.set_visible_on_all_workspaces(true);

    Ok(payload)
}

#[tauri::command]
pub fn close_native_pip(
    app: AppHandle,
    pip_state: State<'_, PipState>,
    expand_main: bool,
    current_time: Option<f64>,
) -> Result<(), String> {
    let video_id = pip_state.current().map(|p| p.video_id);
    let time = current_time
        .filter(|t| t.is_finite() && *t >= 0.0)
        .unwrap_or_else(|| pip_state.take_last_time());

    pip_state.set_active(None);
    pip_state.mark_command_close(true);

    if let Some(win) = app.get_webview_window(PIP_WINDOW_LABEL) {
        let _ = win.close();
    }

    if expand_main {
        crate::macos_native::show_main_window(&app);
    }

    let _ = app.emit_to(
        "main",
        PIP_CLOSED_EVENT,
        PipClosedPayload {
            video_id,
            current_time: time,
            expand_main,
        },
    );

    Ok(())
}

/// Called from `on_window_event` when the `pip` window is destroyed externally (e.g. OS close / Cmd+Q).
pub fn handle_pip_window_destroyed(app: &AppHandle) {
    let state = app.state::<PipState>();
    if state.take_command_close() {
        return;
    }
    let video_id = state.current().map(|p| p.video_id);
    let time = state.take_last_time();
    state.set_active(None);

    let _ = app.emit_to(
        "main",
        PIP_CLOSED_EVENT,
        PipClosedPayload {
            video_id,
            current_time: time,
            expand_main: false,
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_pip_embed_url_with_optional_start() {
        assert_eq!(
            build_pip_embed_url("http://localhost:12345", "dQw4w9WgXcQ", 0.0),
            "http://localhost:12345/embed/dQw4w9WgXcQ"
        );
        assert_eq!(
            build_pip_embed_url("http://localhost:12345", "dQw4w9WgXcQ", 4.2),
            "http://localhost:12345/embed/dQw4w9WgXcQ"
        );
        assert_eq!(
            build_pip_embed_url("http://localhost:12345", "dQw4w9WgXcQ", 125.9),
            "http://localhost:12345/embed/dQw4w9WgXcQ?start=125"
        );
    }
}
