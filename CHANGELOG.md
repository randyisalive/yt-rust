# Changelog

All notable changes to `yt-rust` are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.1] - 2026-12-24 — Fix macOS Google Sign-In Cookie Capture

### Fixed
- Run auth WebView URL and cookie reads on the OS main thread (`app.run_on_main_thread`) for reliable `WKWebView` access on macOS.
- Use `win.cookies()` across `google.com` and `youtube.com` domains (in addition to `cookies_for_url`) to avoid leading-dot domain mismatches after Google login redirects to YouTube.
- Broadened `GoogleSession::from_cookie_pairs` to accept `SSID` / `HSID` / `APISID` alongside `SAPISID` / `__Secure-3PAPISID`.
- Emit `auth:state-changed` with any Keychain error (or reset on manual window close) so the onboarding button never gets stuck on "Waiting for Google Sign-In...".
- Added diagnostic logging for cookie names (never values) and sign-in lifecycle milestones in the rolling log file.

## [0.3.0] - 2026-12-24 — Rust InnerTube Data Engine & Blazing-Fast Caching

### Added
- `crates/yt-core/src/innertube/`:
  - `InnerTubeClient` sharing the pooled HTTP/2 `reqwest` (`rustls` + gzip + brotli) client with `prewarm()` (`generate_204`) on app startup and authenticated `/youtubei/v1/browse` requests.
  - Resilient InnerTube JSON parser (`parse_browse_feed`, `parse_video_renderer`) extracting videos from `richGridRenderer`, `videoRenderer`, `gridVideoRenderer`, `compactVideoRenderer`, watched-percent overlays (`thumbnailOverlayResumePlaybackRenderer`), live badges, and continuation tokens.
- SQLite SWR feed persistence (`save_feed_page`, `load_feed_page`) merging local `watch_progress` percentages directly on query and tracking continuation tokens + fetch timestamps.
- Tauri v2 feed commands (`get_home_feed`, `load_more_home_feed`) serving L1 `moka` -> L2 SQLite WAL -> Live InnerTube with background Tokio SWR refresh emitting `feed:home-updated`.
- React `HomeFeedView` and `VideoCard` grid with thumbnails, duration/LIVE badges, red watched-progress bars, cache-source/latency pill, skeletons, and load-more pagination.
- Added dedicated `Roadmap & Status` sidebar tab so telemetry and progress stay one click away.

## [0.2.0] - 2026-12-24 — 1-Click Google Onboarding

### Added
- `crates/yt-core/src/auth/`:
  - `GoogleSession` cookie parser and `SessionStore` trait backed by native OS Keychain (`keyring`: macOS Keychain, Windows Credential Manager, Linux Secret Service).
  - `SAPISIDHASH` request signer and authenticated HTTP/2 header builder (`reqwest` + `rustls`, gzip + brotli).
  - `AuthClient` calling `/youtubei/v1/account/account_menu` and `/youtubei/v1/browse` to fetch display name, channel handle, avatar, and YouTube Premium entitlement status.
- SQLite account persistence (`upsert_account`, `get_active_account`, `clear_user_data`) for instant relaunch and clean Sign Out.
- Tauri v2 auth commands (`get_auth_state`, `start_google_sign_in`, `refresh_account`, `sign_out`) opening an isolated `google-auth` WebView window that captures session cookies natively and never exposes raw tokens to React.
- Minimal 1-screen `OnboardingView` ("Continue with Google"), privacy notes, live version footer, and TopBar account pill with **Premium** badge and Sign Out action.

## [0.1.0] - 2026-12-24 — Foundation & Versioning Core

### Added
- Cargo workspace with pure Rust core crate (`crates/yt-core`) and Tauri v2 desktop shell (`src-tauri`).
- React 19 + TypeScript + Vite frontend with minimal dark desktop shell, collapsible sidebar, top bar, live version pill, and About modal.
- Compile-time build metadata injection via `src-tauri/build.rs` (SemVer, Git short SHA, build profile, build timestamp, target triple).
- Typed Tauri IPC commands: `get_app_info`, `get_cache_stats`, and `get_db_health`.
- Two-tier local cache in `crates/yt-core`:
  - L1 in-memory async cache (`moka`) for hot player URLs and feeds (no external daemon / Redis needed).
  - L2 persistent SQLite database (`rusqlite` bundled) configured in `WAL` mode with schema migrations (`meta`, `accounts`, `channels`, `videos`, `feed_items`, `watch_progress`).
- Structured logging via `tracing` + rolling daily log files in app data directory.
- Versioning tooling: `scripts/bump-version.sh` to synchronize `Cargo.toml`, `src-tauri/tauri.conf.json`, and `package.json`, with optional annotated Git tagging.
