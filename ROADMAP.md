# `yt-rust` Roadmap

A blazingly fast desktop YouTube client built with **Rust** (core engine, networking, media proxy, local cache, secure auth) and **React + TypeScript** (thin, 120fps UI), powered by **Tauri v2**.

---

## Core Product Goals

1. **Rust-First Speed**: Rust handles 100% of networking, InnerTube parsing, stream extraction, DASH/range proxying, watch-time heartbeats, and SQLite caching. React + TypeScript is strictly a reactive view layer.
2. **1-Click Google Onboarding**: Zero API keys, zero Google Cloud Console setup. Launch the app -> click **Continue with Google** -> land straight on your personalized account feed.
3. **Complete Google Account Parity**:
   - **Subscriptions**: Real-time chronological subscription feed, subscribed channel list, unread upload indicators, and subscribe/unsubscribe actions.
   - **YouTube Premium**: Automatic Premium entitlement detection, ad-free playback, `1080p Premium` enhanced bitrate, 4K/AV1/VP9 + Opus audio streams, and Picture-in-Picture / background playback.
   - **Watch History & Channel Watched State**: Full Google account watch history (`FEhistory`), red resume-progress bars on every video across channels, per-channel **Watched / Unwatched / In-Progress** filters, and two-way playback progress sync back to your Google account.
4. **Strict Versioning & Progress Tracking**: Every milestone maps to a Semantic Version (`SemVer`) tag so both development progress and the running app build are always traceable.

---

## Version & Progress Tracker

Update the status column (`[ ]` Planned, `[~]` In Progress, `[x]` Done) as versions ship.

| Version | Milestone | Core Focus | Status | Target Tag |
| :--- | :--- | :--- | :---: | :--- |
| **v0.1.0** | Foundation & Versioning | Tauri v2 + Rust workspace + React TS + in-app version badge | `[x]` | `v0.1.0` |
| **v0.2.0** | 1-Click Google Onboarding | Simple Google Sign-In, OS Keychain storage, Premium detection | `[x]` | `v0.2.0` |
| **v0.3.0** | Rust InnerTube & Cache | HTTP/2 InnerTube client + SQLite Stale-While-Revalidate cache | `[x]` | `v0.3.0` |
| **v0.4.0** | Fast Player & Premium | Local Rust stream proxy, MSE player, `1080p Premium` & 4K streams | `[ ]` | `v0.4.0` |
| **v0.5.0** | Subscriptions & Channels | Account subscriptions feed, sidebar channels, channel tabs | `[ ]` | `v0.5.0` |
| **v0.6.0** | Watch History & Channel Progress | Account history, per-channel watched filters, two-way watch sync | `[ ]` | `v0.6.0` |
| **v0.7.0** | Search, Playlists & Queue | Instant search, Watch Later / Liked playlists, `Cmd+K` palette | `[ ]` | `v0.7.0` |
| **v0.8.0** | Extreme Speed Optimization | Hover stream prefetch, virtualized grids, strict memory/latency budgets | `[ ]` | `v0.8.0` |
| **v0.9.0** | Updater & Resilience | In-app version updater, changelog viewer, InnerTube client resilience | `[ ]` | `v0.9.0` |
| **v1.0.0** | Stable Production Release | Cross-platform signed builds, CI/CD release automation | `[ ]` | `v1.0.0` |

---

## System Architecture

```mermaid
flowchart LR
    subgraph UI["Frontend (React 19 + TypeScript + Vite)"]
        Onboard["1-Click Onboarding"]
        Feeds["Virtualized Feeds & Channels"]
        Player["Lightweight HTML5 / MSE Player"]
        VerBadge["Version & Build HUD"]
    end

    subgraph Rust["Rust Core (Tauri v2 + Tokio)"]
        IPC["Typed Tauri IPC Commands"]
        Auth["Google Session & Keychain Manager"]
        Engine["InnerTube HTTP/2 Client (reqwest + rustls)"]
        Sync["Watchtime & History Sync Worker"]
        Proxy["Localhost Range / DASH Stream Proxy"]
        Cache[("L1 moka + L2 SQLite WAL")]
    end

    UI <-->|"Sub-ms IPC"| IPC
    Player <-->|"127.0.0.1 Stream"| Proxy
    IPC --> Auth
    IPC --> Engine
    IPC --> Cache
    IPC --> Sync
    Auth <-->|"OS Native Keyring"| Keychain[("macOS / Win / Linux Keychain")]
    Engine <-->|"Authenticated InnerTube"| YT["Google / YouTube Endpoints"]
    Proxy <-->|"Pooled HTTP/2 Chunks"| CDN["Googlevideo Media CDN"]
    Sync -->|"Playback & Watchtime Stats"| YT
```

### Why Authenticated InnerTube (Instead of Public Data API v3)?
- **Zero User Friction**: Public YouTube Data API v3 requires GCP projects, OAuth client secrets, and strict daily quotas, and **does not** expose Watch History or video streams.
- **Full Account Features**: Authenticated first-party InnerTube requests from Rust (using session credentials captured from a clean Google sign-in window and stored in the OS Keychain) natively unlock **Subscriptions**, **YouTube Premium bitrates**, **Account Watch History**, **thumbnail watched percentages**, and **playback heartbeat syncing**.

---

## Versioning & Progress Workflow

To ensure progress and app versions are always visible in code, Git, and the running UI:

1. **Semantic Versioning (`MAJOR.MINOR.PATCH`)**:
   - `0.MINOR.0`: Roadmap milestone completion (e.g., `v0.4.0` = Playback + Premium).
   - `0.MINOR.PATCH`: Bug fixes, InnerTube parser adjustments, and performance tweaks within a milestone.
   - Pre-release dev builds automatically append `-dev+<git-short-sha>` (e.g., `v0.2.0-dev+a1b2c3d`).
2. **Single Source of Truth**:
   - Version numbers stay synchronized across `Cargo.toml`, `src-tauri/tauri.conf.json`, and `package.json` via a single bump script (`scripts/bump-version.sh` or `cargo-release`).
3. **Compile-Time Build Metadata (`build.rs`)**:
   - Rust's `build.rs` embeds `CARGO_PKG_VERSION`, short Git commit hash, build profile (`debug`/`release`), and build date into the binary.
   - Exposed via Tauri command `get_app_info()` and rendered in:
     - Bottom-left sidebar version pill (e.g., `v0.6.0 (f83c91a)`).
     - Onboarding screen footer.
     - `Settings -> About & Changelog` modal.
4. **Changelog Discipline**:
   - Maintain `CHANGELOG.md` following [Keep a Changelog](https://keepachangelog.com/) with every tagged version.

---

## Detailed Milestones

### `v0.1.0` — Workspace Foundation, Build Pipeline & Versioning Core
> **Goal**: Establish a fast-compiling Rust + React TS skeleton with visible version tracking from day one.

- [x] Initialize Cargo workspace (`crates/yt-core` for pure Rust domain/networking logic, `src-tauri` for desktop shell & IPC) + Vite React 19 TypeScript frontend.
- [x] Configure `build.rs` in Rust to inject SemVer, Git commit SHA, build timestamp, and target triple at compile time.
- [x] Add `get_app_info` Tauri command and render the live version badge in the React shell + `About` dialog.
- [x] Set up `rusqlite` in **WAL mode** (`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;`) + `moka` L1 in-memory cache for zero-lock concurrent reads/writes (no Redis needed for a single-user desktop client).
- [x] Configure structured logging with `tracing` + rotating local log files for debugging.
- [x] Create `CHANGELOG.md` and `scripts/bump-version.sh` to sync `Cargo.toml`, `tauri.conf.json`, and `package.json` and create annotated Git tags.
- **Exit Criteria**: App launches in <150ms to an empty shell displaying `v0.1.0` + Git commit hash, backed by an initialized SQLite database.

---

### `v0.2.0` — Frictionless 1-Click Google Auth & Onboarding
> **Goal**: Simplest possible onboarding—sign in with Google once and immediately load account identity & Premium status.

- [x] Design minimal 1-screen onboarding UI: App logo, single **"Continue with Google"** button, privacy note ("Credentials stay encrypted on your device"), and app version footer.
- [x] Implement isolated Tauri Google Sign-In window in Rust:
  - Opens `accounts.google.com` sign-in flow in a dedicated, sandboxed auth WebView.
  - Automatically detects sign-in completion, extracts required Google/YouTube session credentials (`SAPISID`, `SSID`, `HSID`, `SID`, `LOGIN_INFO`), and immediately closes the auth window.
  - Never exposes raw cookies/tokens to the React frontend.
- [x] Store session credentials encrypted in the native OS Keychain (`keyring` crate: macOS Keychain, Windows Credential Manager, Linux Secret Service).
- [x] Implement `SAPISIDHASH` request signer and session health check in `crates/yt-core`.
- [x] Fetch authenticated `/youtubei/v1/account/account_menu` & guide data on login to extract:
  - Account display name, channel handle, and avatar.
  - **YouTube Premium membership status** (`is_premium` boolean + Premium branding badge in top bar).
- [x] Support 1-click **Sign Out** (wipes OS Keychain + clears user tables in SQLite).
- [ ] Account switching (Brand Accounts picker).
- **Exit Criteria**: Cold-launching the app as a new user requires only clicking "Continue with Google" and completing Google login; relaunching skips onboarding instantaneously with Premium badge detected.

---

### `v0.3.0` — Rust InnerTube Data Engine & Blazing-Fast Caching
> **Goal**: Build the high-throughput Rust data layer so screens render instantaneously from local cache while updating in the background.

- [x] Build typed InnerTube client in `crates/yt-core` using `reqwest` + `rustls` with HTTP/2 multiplexing, persistent connection pooling, and Brotli/Gzip compression.
- [x] Pre-warm TLS connection to `www.youtube.com` on process startup before the WebView even finishes mounting.
- [x] Implement normalized SQLite cache tables (`videos`, `channels`, `feed_items`, `watch_progress`) for **Stale-While-Revalidate (SWR)**:
  - Return cached feed to React in `<10ms`.
  - Refresh from YouTube in a background Tokio task and push delta updates via Tauri events.
- [x] Build resilient JSON extractors (`serde_json` / pointer-based parsers) for InnerTube `richGridRenderer`, `videoRenderer`, and continuation tokens.
- [x] Render personalized logged-in **Home Feed** in React using cached + live data.
- **Exit Criteria**: Second app launch renders the logged-in user's Home feed in under 100ms before network round-trip completes.

---

### `v0.4.0` — Ultra-Fast Playback Engine & YouTube Premium Streams
> **Goal**: Instant, ad-free playback utilizing the logged-in user's YouTube Premium entitlements.

- [ ] Implement authenticated `/youtubei/v1/player` resolver in Rust passing user auth context to unlock **YouTube Premium** formats:
  - `1080p Premium` (enhanced bitrate `itag` variants).
  - Up to 4K/8K 60fps `VP9` / `AV1` video + highest-bitrate `Opus` (`251`) / `AAC` audio.
  - Zero server-side ad placements for Premium accounts.
- [ ] Implement signature / `n`-parameter deciphering in Rust (with cached player JS AST/regex extractor so playback never stalls on throttling).
- [ ] Build localhost Rust HTTP Range & dynamic DASH manifest proxy (`127.0.0.1:<port>`):
  - Generates lightweight MPD/HLS manifest in memory from adaptive formats.
  - Proxies and pre-buffers media chunks over pooled HTTP/2 connections to `*.googlevideo.com` to bypass CORS and avoid throttling.
- [ ] Build custom React + TypeScript player around native `<video>` + MSE (`shaka-player` minimal core or lightweight DASH MSE controller):
  - Quality selector (explicitly labeling `1080p Premium`), playback speed (`0.25x`–`4x`), captions/subtitles, chapters timeline, Theater mode, Fullscreen, and native Picture-in-Picture (PiP).
  - Keyboard shortcuts (`J`/`K`/`L`, `F`, `T`, `M`, `,`/`.`, `0`–`9`).
- **Exit Criteria**: Clicking a video begins playback in <350ms at full Premium quality without ads or YouTube iframe overhead.

---

### `v0.5.0` — Subscriptions & Channel Experience
> **Goal**: First-class management and browsing of the logged-in Google account's subscriptions.

- [ ] Implement `FEsubscriptions` Rust fetcher + continuation pagination + local SQLite indexing.
- [ ] Build **Subscriptions Feed** view in React:
  - Chronological grid/list toggle, Shorts hide/show toggle, Live/Upcoming filter, and instant local search across recent subscription uploads.
- [ ] Implement `/youtubei/v1/guide` subscription list sync:
  - Collapsible sidebar listing all subscribed channels with avatars, live badges, and new-content dots.
  - Instant sidebar filter input to jump to any subscribed creator in milliseconds.
- [ ] Build **Channel Page** view (`/youtubei/v1/browse` with channel ID):
  - Banner, avatar, subscriber count, **Subscribe / Subscribed** toggle button (`/youtubei/v1/subscription/subscribe` & `unsubscribe`).
  - Tabs: **Videos**, **Live**, **Shorts**, **Playlists**, and **Search within Channel**.
- **Exit Criteria**: Full parity with the logged-in account's subscriptions, instant channel navigation, and working subscribe/unsubscribe mutations.

---

### `v0.6.0` — Watch History, Channel Watched State & Two-Way Sync
> **Goal**: Complete visibility into what you've watched globally and per-channel, synced live with your Google account.

- [ ] **Account Watch History (`FEhistory`)**:
  - Dedicated **History** view grouped by date (`Today`, `Yesterday`, `This Week`, `Older`).
  - Search within account watch history.
  - Remove single item from history, clear/pause watch history controls.
- [ ] **Channel Watched History & Resume Bars**:
  - Parse `thumbnailOverlayResumePlaybackRenderer` (`percentDurationWatched`) and `isWatched` states on every video returned in Channel pages, Subscriptions, Home, and Search.
  - Maintain a local SQLite `watch_progress` ledger (`video_id`, `channel_id`, `watched_seconds`, `duration_seconds`, `percent`, `last_watched_at`) merged with InnerTube's server-reported progress so watched indicators update with **zero delay** right after watching.
  - Add per-channel filter bar on Channel pages & Subscriptions:
    - `All` | `Unwatched` | `Continue Watching` | `Watched`
    - Channel watched counter badge (e.g., *"42 / 118 watched on loaded videos"*) + option to manually **"Mark as Watched / Unwatched"**.
- [ ] **Two-Way Google Account Playback Sync**:
  - Background Rust worker sending authenticated `/api/stats/playback` (on start) and `/api/stats/watchtime` heartbeats (every 10–30s, on pause, and on close).
  - Automatic resume-from-last-position when opening a partially watched video (whether previously watched on mobile, TV, web, or `yt-rust`).
- **Exit Criteria**: Watching 50% of a video in `yt-rust` immediately shows a 50% red progress bar on that creator's Channel page and resumes from the exact timestamp on youtube.com / mobile YouTube app.

---

### `v0.7.0` — Search, Playlists & Queue Polish
> **Goal**: Round out daily-driver discovery and personal library features.

- [ ] Instant search bar with low-latency autocomplete suggestions and rich filters (Upload date, Duration, Sort by).
- [ ] Account Library integration: **Watch Later (`WL`)**, **Liked Videos (`LL`)**, and user-created playlists (view, add/remove video, reorder).
- [ ] Like / Dislike mutations synced to Google account.
- [ ] Comments drawer (lazy-loaded on demand with top/newest sort and nested replies so initial player load stays instant).
- [ ] Global `Cmd+K` / `Ctrl+K` Command Palette to search videos, jump to subscribed channels, filter history, or check app version.
- **Exit Criteria**: Users can search, queue videos, manage Watch Later / Likes, and navigate entirely via keyboard.

---

### `v0.8.0` — Extreme Speed & Resource Optimization
> **Goal**: Push responsiveness beyond any web or Electron client.

- [ ] **Hover-to-Prefetch**: Hovering a video card for >150ms triggers Rust to resolve `/youtubei/v1/player` and pre-connect to the media CDN in the background—making click-to-first-frame feel instantaneous (<100ms).
- [ ] **UI Virtualization**: Virtualize all video grids, history lists, and 500+ channel sidebars with `@tanstack/react-virtual` to hold steady 120fps scrolling.
- [ ] **Thumbnail Pipeline**: Rust-backed disk LRU thumbnail cache serving optimal resolutions (`mqdefault` / WebP) to keep WebView memory minimal.
- [ ] **Performance Budget Verification**:
  - Cold app startup to interactive cached UI: **`< 120 ms`**
  - Tauri IPC cached read round-trip: **`< 5 ms`**
  - Hover-prefetched video playback start: **`< 150 ms`**
  - Idle memory footprint: **`< 120 MB`**
- **Exit Criteria**: Automated benchmark suite in Rust (`cargo bench` + startup timer telemetry displayed in Developer/About overlay) passes all budgets.

---

### `v0.9.0` — Auto-Updater, Resilience & Beta Hardening
> **Goal**: Seamless version upgrades and self-healing against YouTube InnerTube changes.

- [ ] Integrate `tauri-plugin-updater` checking signed GitHub Releases against current SemVer version.
- [ ] In-app update banner (`"v0.9.1 available — View Changelog & Restart to Update"`) + built-in release notes viewer reading from tagged releases.
- [ ] Dynamic InnerTube client context configuration (allowing client version string / player extractor rules to update without waiting for a full OS reinstall if YouTube rotates parameters).
- [ ] Offline/degraded network handling (browse cached Subscriptions & Watch History while offline).
- **Exit Criteria**: App cleanly upgrades from `v0.9.0` -> `v0.9.1` in-app and preserves session + cache migrations smoothly.

---

### `v1.0.0` — Production Release
> **Goal**: Polished, signed, cross-platform v1.0 release.

- [ ] Automated SQLite schema migration verification across all `v0.x` upgrades.
- [ ] GitHub Actions CI/CD matrix triggered on `git tag v*`:
  - Runs `cargo clippy`, `cargo test`, `tsc --noEmit`, and bundle size checks.
  - Builds & signs macOS Universal/Apple Silicon (`.dmg`), Windows (`.msi` / `.exe`), and Linux (`.AppImage` / `.deb`).
  - Publishes release artifacts + updater `latest.json` + extracted `CHANGELOG.md` notes.
- **Exit Criteria**: Tagged `v1.0.0` release published with one-click installer, 1-click Google login, Premium playback, Subscriptions, and synced Watch History.

---

## Suggested Repository Layout

```text
yt-rust/
├── Cargo.toml                 # Workspace root (shared version)
├── CHANGELOG.md               # Version-by-version progress & release notes
├── ROADMAP.md                 # This roadmap & milestone checklist
├── package.json               # React + TypeScript frontend (synced version)
├── scripts/
│   └── bump-version.sh        # Syncs SemVer across Cargo, Tauri & npm + git tag
├── crates/
│   └── yt-core/               # Pure Rust engine (testable independent of UI)
│       ├── src/
│       │   ├── auth/          # Keychain, SAPISIDHASH signer, session refresh
│       │   ├── innertube/     # Home, Subscriptions, History, Channel, Search
│       │   ├── player/        # Premium stream resolver, decipher, localhost proxy
│       │   ├── sync/          # Two-way watchtime & history heartbeat worker
│       │   └── cache/         # SQLite WAL repository & SWR cache
├── src-tauri/                 # Tauri v2 desktop shell
│   ├── build.rs               # Injects version, git SHA, and build timestamp
│   ├── tauri.conf.json
│   └── src/
│       └── commands/          # Thin IPC command handlers & auth window manager
└── src/                       # React 19 + TypeScript + Vite frontend
    ├── components/
    │   ├── onboarding/        # 1-Click "Continue with Google" screen
    │   ├── player/            # Fast MSE player + Premium quality controls
    │   ├── channel/           # Channel tabs + Watched/Unwatched filters
    │   └── layout/            # Virtualized sidebar + live Version badge
    └── hooks/                 # Typed Tauri IPC & SWR hooks
```
