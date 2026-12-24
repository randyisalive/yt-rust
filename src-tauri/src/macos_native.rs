use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager};
use url::Url;

pub const MENU_EVENT_NAME: &str = "menu:action";
pub const OPEN_VIDEO_EVENT: &str = "app:open-video";
pub const TRAY_ID: &str = "yt-rust-tray";
pub const TRAY_NOW_PLAYING_ID: &str = "tray_now_playing";

/// Extracts a YouTube video ID from a `ytrust://watch?v=<id>` or `ytrust://video/<id>` deep link.
pub fn parse_ytrust_video_id(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url).ok()?;
    if parsed.scheme() != "ytrust" {
        return None;
    }

    if parsed.host_str() == Some("watch") {
        for (k, v) in parsed.query_pairs() {
            if k == "v" && !v.is_empty() {
                return Some(v.to_string());
            }
        }
    }

    if parsed.host_str() == Some("video") {
        let id = parsed.path().trim_matches('/');
        if !id.is_empty() {
            return Some(id.to_string());
        }
    }

    None
}

/// Applies native macOS sidebar vibrancy (`NSVisualEffectView`) to the main window.
#[cfg(target_os = "macos")]
pub fn apply_window_vibrancy(app: &App) {
    use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};

    if let Some(window) = app.get_webview_window("main") {
        if let Err(err) = apply_vibrancy(
            &window,
            NSVisualEffectMaterial::Sidebar,
            Some(NSVisualEffectState::Active),
            None,
        ) {
            tracing::warn!(error = %err, "Failed to apply macOS vibrancy");
        }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn apply_window_vibrancy(_app: &App) {}

/// Builds the standard native AppKit Menu Bar with Edit (Copy/Paste/Undo), View, Playback, Go, and Window menus.
pub fn setup_app_menu(app: &App) -> tauri::Result<()> {
    let about = MenuItemBuilder::with_id("open_about", "About yt-rust").build(app)?;
    let updates = MenuItemBuilder::with_id("check_updates", "Check for Updates…").build(app)?;

    let app_submenu = SubmenuBuilder::new(app, "yt-rust")
        .item(&about)
        .item(&updates)
        .separator()
        .item(&PredefinedMenuItem::services(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, None)?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, None)?)
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;

    let view_submenu = SubmenuBuilder::new(app, "View")
        .item(
            &MenuItemBuilder::with_id("toggle_sidebar", "Toggle Sidebar")
                .accelerator("CmdOrCtrl+S")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("toggle_mini", "Toggle Mini-Player")
                .accelerator("CmdOrCtrl+Shift+M")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("toggle_pip", "Picture-in-Picture")
                .accelerator("CmdOrCtrl+Shift+P")
                .build(app)?,
        )
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .build()?;

    let playback_submenu = SubmenuBuilder::new(app, "Playback")
        .item(&MenuItemBuilder::with_id("playback_toggle", "Play / Pause").build(app)?)
        .item(&MenuItemBuilder::with_id("playback_seek_back", "Seek Back 10s").build(app)?)
        .item(&MenuItemBuilder::with_id("playback_seek_forward", "Seek Forward 10s").build(app)?)
        .item(&MenuItemBuilder::with_id("playback_mute", "Mute / Unmute").build(app)?)
        .build()?;

    let go_submenu = SubmenuBuilder::new(app, "Go")
        .item(
            &MenuItemBuilder::with_id("go_home", "Home")
                .accelerator("CmdOrCtrl+1")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("go_subscriptions", "Subscriptions")
                .accelerator("CmdOrCtrl+2")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("go_history", "History")
                .accelerator("CmdOrCtrl+3")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("go_library", "Library")
                .accelerator("CmdOrCtrl+4")
                .build(app)?,
        )
        .separator()
        .item(&MenuItemBuilder::with_id("go_changelog", "Changelog").build(app)?)
        .item(&MenuItemBuilder::with_id("go_code_stats", "Code Stats").build(app)?)
        .item(&MenuItemBuilder::with_id("go_user_stats", "User Stats").build(app)?)
        .item(&MenuItemBuilder::with_id("go_settings", "Settings…").accelerator("CmdOrCtrl+,").build(app)?)
        .item(&MenuItemBuilder::with_id("go_system", "Roadmap & Status").build(app)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id("open_palette", "Command Palette…")
                .accelerator("CmdOrCtrl+K")
                .build(app)?,
        )
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, "Window")
        .item(&PredefinedMenuItem::minimize(app, None)?)
        .item(&PredefinedMenuItem::maximize(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, None)?)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[
            &app_submenu,
            &edit_submenu,
            &view_submenu,
            &playback_submenu,
            &go_submenu,
            &window_submenu,
        ])
        .build()?;

    app.set_menu(menu)?;

    app.on_menu_event(|app_handle, event| {
        let id = event.id().as_ref();
        match id {
            "tray_show" => show_main_window(app_handle),
            "tray_quit" => app_handle.exit(0),
            "tray_play_pause" => {
                let _ = app_handle.emit(MENU_EVENT_NAME, "playback_toggle");
            }
            _ => {
                let _ = app_handle.emit(MENU_EVENT_NAME, id);
            }
        }
    });

    Ok(())
}

/// Sets up the optional macOS Status Bar (Tray) icon with quick Now Playing controls.
pub fn setup_tray(app: &App) -> tauri::Result<()> {
    let now_playing = MenuItemBuilder::with_id(TRAY_NOW_PLAYING_ID, "Nothing playing")
        .enabled(false)
        .build(app)?;
    let play_pause = MenuItemBuilder::with_id("tray_play_pause", "Play / Pause").build(app)?;
    let show = MenuItemBuilder::with_id("tray_show", "Show yt-rust").build(app)?;
    let quit = MenuItemBuilder::with_id("tray_quit", "Quit yt-rust").build(app)?;

    let tray_menu = SubmenuBuilder::new(app, "yt-rust")
        .item(&now_playing)
        .separator()
        .item(&play_pause)
        .item(&show)
        .separator()
        .item(&quit)
        .build()?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&tray_menu)
        .tooltip("yt-rust")
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _tray = builder.build(app)?;
    Ok(())
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub fn handle_deep_link_urls(app: &AppHandle, urls: &[Url]) {
    for url in urls {
        if let Some(video_id) = parse_ytrust_video_id(url.as_str()) {
            show_main_window(app);
            let _ = app.emit(OPEN_VIDEO_EVENT, video_id);
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ytrust_deep_links() {
        assert_eq!(
            parse_ytrust_video_id("ytrust://watch?v=dQw4w9WgXcQ"),
            Some("dQw4w9WgXcQ".to_string())
        );
        assert_eq!(
            parse_ytrust_video_id("ytrust://video/abc123XYZ00"),
            Some("abc123XYZ00".to_string())
        );
        assert_eq!(parse_ytrust_video_id("https://youtube.com/watch?v=123"), None);
    }
}
