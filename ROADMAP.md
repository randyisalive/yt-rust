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
| **v0.3.1** | macOS Sign-In Cookie Fix | Main-thread `WKWebView` cookie reads, broader cookie matching, diagnostic logging | `[x]` | `v0.3.1` |
| **v0.4.0** | Fast Player & Premium | Local Rust stream proxy, MSE player, `1080p Premium` & 4K streams | `[x]` | `v0.4.0` |
| **v0.5.0** | Subscriptions & Channels | Account subscriptions feed, sidebar channels, channel tabs | `[x]` | `v0.5.0` |
| **v0.6.0** | Watch History & Channel Progress | Account history, per-channel watched filters, two-way watch sync | `[x]` | `v0.6.0` |
| **v0.7.0** | Search, Playlists & Queue | Instant search, Watch Later / Liked playlists, `Cmd+K` palette, pre-1.0 CI/CD & updater baseline | `[x]` | `v0.7.0` |
| **v0.7.1** | macOS Playback Fix | Multi-client fallback (`ANDROID` → `IOS` → `WEB`), H.264/AAC priority, normalized proxy headers | `[x]` | `v0.7.1` |
| **v0.7.2** | Playback 403 & Feed Parsing | Default Premium Player, 1 MiB Range clamping, full `lockupViewModel` parser | `[x]` | `v0.7.2` |
| **v0.7.3** | In-App Changelog Page | Compile-time embedded `CHANGELOG.md` viewer with live search & badges | `[x]` | `v0.7.3` |
| **v0.8.0** | Speed & UI/UX Multitasking | Hover prefetch, mini-player, universal PiP, scrollable navbars, mobile UX, infinite scroll, Home `For You` / `Selected Subscriptions` modes | `[x]` | `v0.8.0` |
| **v0.8.1** | macOS Native App Support | Native macOS window chrome, AppKit menus, media keys / Now Playing, `.icns` + Universal `.dmg`, code signing & notarization | `[x]` | `v0.8.1` |
| **v0.8.2** | Keychain & Error 153 Fix | Zero-prompt local session store and localhost `/embed` wrapper eliminating YouTube Error 153 | `[x]` | `v0.8.2` |
| **v0.8.3** | Settings, User Stats & AI Filter | Window drag fix, Settings page, YouTube & app usage stats, and AI-generated video filter | `[x]` | `v0.8.3` |
| **v0.8.4** | AI Disclosure Detection Fix | Detect YouTube *"Made with AI"* via `/next` `howThisWasMadeSectionViewModel` with cached batch scan | `[x]` | `v0.8.4` |
| **v0.8.5** | Watch Sync, AI Engine & Switch Guard | Watch history sync fix, multi-signal AI engine + user self-report, and Switch Video confirmation popup | `[x]` | `v0.8.5` |
| **v0.8.6** | Want to Watch Tagging | 1-click bookmark tagging across feeds & player with dedicated Library tab | `[x]` | `v0.8.6` |
| **v0.8.7** | AI Flag Modal, Preview & Proxy Cache | AI flag confirmation popup, muted hover video preview, smooth scrolling, Keep-Alive RAM-cached lookahead Rust proxy & telemetry | `[x]` | `v0.8.7` |
| **v0.8.8** | Clean Preview, Topic Mute & Up Next | Control-free native `<video>` hover preview, live TTFB Rust proxy + A/V barrier sync, Don't Recommend Topic filter & Watch recommendations | `[x]` | `v0.8.8` |
| **v0.8.9** | Black Screen & 403 PO-Token Fix | Fix React hook crash + `ErrorBoundary`, HTTP 403 circuit breaker, 480p clean preview, seamless auto-switch to Premium Player | `[x]` | `v0.8.9` |
| **v0.8.10** | Mini-Player Scale, Search History & Resource Log | Half-scale Mini-Player YouTube controls, search history + recommendation autocomplete, `React.memo` low-resource optimization & `resources.log` | `[x]` | `v0.8.10` |
| **v0.8.11** | Root Logs & Remove Rust Proxy Player | Write `yt-rust.log` & `resources.log` to `<repo-root>/logs/`, remove dual-element Rust Proxy video player mode | `[x]` | `v0.8.11` |
| **v0.8.12** | Card Menu UX, Multi-Account, Bandwidth & Docker | Labeled `⋮` action menus, switchable 2+ accounts, toggleable Stats for nerds (off by default), expand auto-scroll, bandwidth monitoring & Docker Compose server | `[x]` | `v0.8.12` |
| **v0.8.13** | Signed Auto-Update & Stability Fixes | Ed25519-signed macOS auto-updater, Error 150 `localhost` fix, Docker startup/OOM/`libdbus` fixes, mobile player & Developer mode | `[x]` | `v0.8.13` |
| **v0.8.14** | Native PiP & Updater Diagnostics | Native always-on-top macOS PiP window (`⌘⇧P`) and GitHub auto-updater status checker | `[x]` | `v0.8.14` |
| **v0.8.15** | Automated Cloud Releases | Auto-release on `main` version bumps with version-sync checks & `npm run bump` | `[x]` | `v0.8.15` |
| **v0.8.17** | Smart Downloads, Lock, Data Transfer & Tabs | 9router AI Smart Downloads (`yt-dlp`/`ffmpeg`/403 bypass), PIN/password lock, import/export, tabbed Settings, infinite watch recs & filterable Changelog | `[x]` | `v0.8.17` |
| **v0.8.18** | Channel & AI Playlists & Reset | Creator playlists tab, 9router AI Channel Playlists, and transactional Reset Local Data | `[x]` | `v0.8.18` |
| **v0.9.0** | Playlist Playback & Player Overhaul | Continuous playlist queue, Prev/Next, Share, collapsible Collection menu, search error handling & channel name self-healing | `[x]` | `v0.9.0` |
| **v0.9.1** | Video Card Context Menu Fix | `document.body` portal menu with viewport-aware flip/clamp & `--z-popover` layering | `[x]` | `v0.9.1` |
| **v0.9.2** | Local Ranking, MUI/PWA, Packaging & Refactor | Local For You engine, MUI migration + PWA, Arch `PKGBUILD`, mobile `v0.9.1` sync, `yt-server` lib extraction, updater removal & player/parser fixes | `[x]` | `v0.9.2` |
| **v1.0.0** | Stable Production Release | Cross-platform signed builds, CI/CD release automation & final QA sign-off | `[ ]` | `v1.0.0` |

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
     - Top bar / **About yt-rust** modal (sidebar version pill was removed in `v0.9.0`).
     - Onboarding screen footer.
     - `Settings -> Updates` / `About & Changelog` modal.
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
- [x] Account switching (multi-account switcher for 2+ Google accounts shipped in `v0.8.12`).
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

- [x] Implement authenticated `/youtubei/v1/player` resolver in Rust passing user auth context to unlock **YouTube Premium** formats:
  - `1080p Premium` (enhanced bitrate `itag` variants).
  - Up to 4K/8K 60fps `VP9` / `AV1` video + highest-bitrate `Opus` (`251`) / `AAC` audio.
  - Zero server-side ad placements for Premium accounts.
- [ ] Implement signature / `n`-parameter deciphering in Rust (with cached player JS AST/regex extractor for ciphered formats when YouTube omits direct URLs).
- [x] Build localhost Rust HTTP Range proxy (`127.0.0.1:<port>`):
  - Proxies media chunks over pooled HTTP/2 connections to `*.googlevideo.com` with strict SSRF host validation to bypass CORS and enable instant seeking.
- [x] Build custom React + TypeScript player around native `<video>` (+ companion adaptive audio sync):
  - Quality selector (explicitly labeling `1080p Premium`), playback speed (`0.25x`–`4x`), captions/subtitles, Theater mode *(later removed in `v0.9.0`)*, Fullscreen, and native Picture-in-Picture (PiP).
  - Keyboard shortcuts (`J`/`K`/`L`, `F`, `T` *(removed in `v0.9.0`)*, `M`, `,`/`.`, `0`–`9`).
- **Exit Criteria**: Clicking a video begins playback in <350ms at full Premium quality without ads or YouTube iframe overhead.

---

### `v0.5.0` — Subscriptions & Channel Experience
> **Goal**: First-class management and browsing of the logged-in Google account's subscriptions.

- [x] Implement `FEsubscriptions` Rust fetcher + continuation pagination + local SQLite indexing.
- [x] Build **Subscriptions Feed** view in React:
  - Chronological grid/list toggle, Shorts hide/show toggle, Live/Upcoming filter, and instant local search across recent subscription uploads.
- [x] Implement `/youtubei/v1/guide` subscription list sync:
  - Collapsible sidebar listing all subscribed channels with avatars, live badges, and new-content dots.
  - Instant sidebar filter input to jump to any subscribed creator in milliseconds.
- [x] Build **Channel Page** view (`/youtubei/v1/browse` with channel ID):
  - Banner, avatar, subscriber count, **Subscribe / Subscribed** toggle button (`/youtubei/v1/subscription/subscribe` & `unsubscribe`).
  - Tabs: **Videos**, **Live**, **Shorts**, **Playlists**, and **Search within Channel**.
- **Exit Criteria**: Full parity with the logged-in account's subscriptions, instant channel navigation, and working subscribe/unsubscribe mutations.

---

### `v0.6.0` — Watch History, Channel Watched State & Two-Way Sync
> **Goal**: Complete visibility into what you've watched globally and per-channel, synced live with your Google account.

- [x] **Account Watch History (`FEhistory`)**:
  - Dedicated **History** view grouped by date (`Today`, `Yesterday`, `This Week`, `Older`).
  - Search within account watch history.
  - Remove single item from history (local SQLite ledger).
- [x] **Channel Watched History & Resume Bars**:
  - Parse `thumbnailOverlayResumePlaybackRenderer` (`percentDurationWatched`) and `isWatched` states on every video returned in Channel pages, Subscriptions, Home, and Search.
  - Maintain a local SQLite `watch_progress` ledger (`video_id`, `channel_id`, `watched_seconds`, `duration_seconds`, `percent`, `last_watched_at`) merged with InnerTube's server-reported progress so watched indicators update with **zero delay** right after watching.
  - Add per-channel filter bar on Channel pages & Subscriptions:
    - `All` | `Unwatched` | `Continue Watching` | `Watched`
    - Channel watched counter badge (e.g., *"42 / 118 watched on loaded videos"*) + option to manually **"Mark as Watched / Unwatched"**.
- [x] **Two-Way Google Account Playback Sync**:
  - Background Rust worker sending authenticated `/api/stats/watchtime` heartbeats (every 15s, on pause, and on close).
  - Automatic resume-from-last-position when opening a partially watched video.
- **Exit Criteria**: Watching 50% of a video in `yt-rust` immediately shows a 50% red progress bar on that creator's Channel page and resumes from the exact timestamp on youtube.com / mobile YouTube app.

---

### `v0.7.0` — Search, Playlists & Queue Polish
> **Goal**: Round out daily-driver discovery and personal library features.

- [x] Instant search bar with low-latency autocomplete suggestions and rich filters (Upload date, Duration).
- [x] Account Library integration: **Watch Later (`WL`)** and **Liked Videos (`LL`)**.
- [x] Like / Dislike mutations synced to Google account.
- [x] Comments drawer (lazy-loaded on demand when toggled in player; toggle button removed from player UI in `v0.8.17`, backend endpoints retained).
- [x] Global `Cmd+K` / `Ctrl+K` Command Palette to search videos, jump to subscribed channels, navigate views, or check app version.
- **Exit Criteria**: Users can search, queue videos, manage Watch Later / Likes, and navigate entirely via keyboard.

---

### `v0.8.0` — Extreme Speed & Resource Optimization
> **Goal**: Push responsiveness beyond any web or Electron client.

- [x] **Hover-to-Prefetch**: Hovering a video card for >180ms triggers Rust to resolve `/youtubei/v1/player` into the L1 `moka` cache.
- [ ] **UI Virtualization**: Virtualize very large video grids and 500+ channel sidebars with `@tanstack/react-virtual` (future enhancement).
- [x] **Thumbnail Pipeline**: Rust-backed disk LRU thumbnail cache manager (`ThumbnailCache`) with eviction stats.
- [x] **Performance Telemetry**: Live IPC round-trip latency and cache hit-rate metrics exposed in `Roadmap & Status` and `About`.
- **Exit Criteria**: Automated benchmark suite in Rust (`cargo bench` + startup timer telemetry displayed in Developer/About overlay) passes all budgets.

---

### `v0.9.0` — Playlist Playback, Player UX Overhaul & Channel Name Fix
> **Goal**: Ship continuous playlist playback, streamline player controls, harden search errors, and self-heal placeholder channel names. *(Auto-updater shipped across `v0.8.13`–`v0.8.15`.)*

- [x] Update checker command (`check_for_updates`), signed Ed25519 macOS auto-updater (`v0.8.13`), status diagnostics panel (`v0.8.14`), and automated cloud releases (`v0.8.15`).
- [x] Dynamic InnerTube client context config (`ClientConfig` struct & SQLite `meta` key/value storage).
- [x] Offline/degraded network handling (banner + browse cached Subscriptions, Home & Watch History from SQLite WAL).
- [x] **Playlist Playback & Queue**: Continuous playback with **Playlist Queue Panel** (track index, thumbnails, durations, AI 9router reasons, **Shuffle**, **Clear Queue**, click-to-jump) wired to Creator Playlists, AI Channel Playlists, and Library tabs (**Want to Watch**, **Smart Downloads**, **Watch Later**, **Liked Videos**).
- [x] **Player Controls Overhaul**: Added **Prev / Next** buttons (`Shift+P` / `Shift+N` + media keys), **Share** button with clipboard/Web Share fallback, and animated collapsible **Collection** button group (**Cache Video**, **Want to Watch**, **Report AI**, **Don't Recommend**, **Flag Channel AI**).
- [x] **Cleanup**: Removed Theater mode (`T` shortcut & `.player-theater`) and bottom sidebar version pill.
- [x] **Search Error Handling**: Standard `WEB` headers on unauthenticated searches, HTTP status & HTML rate-limit checks, and error UI with **Retry** button.
- [x] **Channel Name Self-Healing**: Expanded `parse_channel_metadata`, guarded SQL upserts against placeholder `"Channel"` titles, and added automatic backfill on guide/channel fetches.

---

### `v0.9.1` — Video Card Context Menu Fix
> **Goal**: Keep video card action menus unclipped and inside the viewport on every screen size.

- [x] Render card `…` context menu (`.video-action-menu`) in a `document.body` portal so scroll containers, `contain`, and `content-visibility: auto` never clip it.
- [x] Add viewport-aware positioning (`useLayoutEffect` + scroll/resize tracking) that flips upward near the bottom edge, clamps height with scrolling on short screens, and dismisses when scrolled out of view.
- [x] Add `--z-popover: 90` stacking layer and stop click/keydown propagation inside the portaled menu.

---

### `v0.9.2` — Local Ranking, MUI/PWA, Packaging & Server Refactor
> **Goal**: Bring personalized, diversity-aware ranking and matching SWR behavior to local accounts across desktop and `yt-server`.

- [x] **`LocalFeedSignals` (`crates/yt-core`)**: Aggregate watch history (14-day recency-decayed, completion-weighted), likes/dislikes, Want to Watch, local subscriptions, muted topics, AI flags, and top-80 weighted title keywords.
- [x] **`rank_local_candidates` & Greedy Diversity Pass**: Score by source prior, multi-source consensus, channel affinity/subscription bonus, title keywords, `published_text` recency decay, watch state (`+8` in progress, `-35` watched), and format tuning (`+2` long-form, `-3` Shorts), preventing single-channel dominance.
- [x] **`select_subscription_sample`**: Prioritize live/new-content and high-affinity channels with 2 hourly rotating exploration slots when subscribed to >6 channels.
- [x] **Pipeline & Parity**: Pull related videos from up to 4 clean seeds, exclude disliked/muted/AI-flagged items (honoring `user_ai_report == -1`), filter/re-rank continuation pages, unify seed helpers, and add 120s SWR background refresh to `yt-server`'s `home_feed_handler`.
- [x] **Unauthenticated `/next` Headers**: Add standard `WEB` headers to unauthenticated `/youtubei/v1/next` calls for improved recommendation reliability.

---

### `v1.0.0` — Production Release (Planned)
> **Goal**: Polished, signed, cross-platform v1.0 release.

- [x] SQLite schema & `watch_progress` persistence tests passing.
- [x] GitHub Actions CI/CD matrix (`.github/workflows/release.yml`) triggered on `git tag v*`:
  - Runs `cargo clippy`, `cargo test`, `tsc --noEmit`, and `npm run build`.
  - Builds macOS, Windows, and Linux artifacts via `tauri-apps/tauri-action` (plus guaranteed universal `.dmg` upload & automated `main` version-bump releases from `v0.8.15`/`v0.8.17`).
- [x] Complete `README.md` and `CHANGELOG.md`.
- [ ] InnerTube resilience & final `v1.0.0` release sign-off.
- **Exit Criteria**: Tagged `v1.0.0` release published with one-click installer, 1-click Google login, Premium playback, Subscriptions, and synced Watch History.

---

### `v0.8.0` (formerly `v1.1.0`) — UI/UX Audit & Fluid Multitasking Overhaul
> **Goal**: Eliminate browsing/playback friction discovered during `v1.0.x` daily-driver audit and deliver seamless multitasking, mobile responsiveness, infinite scrolling, and customizable Homepage curation.

#### UI/UX Audit Findings
1. **Interrupted Playback on Navigation**: Leaving the player view previously unmounted the player and stopped playback, preventing users from browsing feeds or searching while watching.
2. **PiP & Multitasking Friction**: Picture-in-Picture was hidden in default `Premium Player` mode and unavailable outside the full player screen.
3. **Navbar Overflow**: Large subscription lists (e.g., 995+ channels) and dense filter rows lacked independent scroll containers and horizontal scroll controls.
4. **Rigid Desktop-Only Window (`minWidth: 900`)**: Narrow split-screen and mobile viewports clipped the sidebar, top bar actions, and horizontal list cards.
5. **Manual Pagination Only**: Users had to click "Load more" manually on Home, while Subscriptions, Channel, and Search lacked automatic infinite scroll continuations.
6. **Single-Mode Homepage**: Users could not switch the Homepage between algorithmic **For You** recommendations and a curated **Selected Subscriptions** feed of specific favorite creators.

#### `v1.1.0` Action Checklist
- [x] **Persistent Player & Floating Mini-Player**:
  - Keep active player mounted across all route changes; automatically dock into a floating bottom-right Mini-Player when navigating away (or pressing `I` / Minimize).
  - Mini-Player controls: Play/Pause (both IFrame `postMessage` & Direct `<video>`), 1-click Picture-in-Picture, Expand to Full Player, and Close.
- [x] **Universal Picture-in-Picture (PiP)**:
  - Expose 1-click PiP (`P` shortcut + toolbar & Mini-Player button) across both `Premium Player` and `Rust Proxy` modes using native WebKit `requestPictureInPicture()`.
- [x] **Scrollable Navbars (Vertical Rail + Horizontal Chip Strip)**:
  - Independent smooth scrolling on Sidebar navigation + 995+ subscribed channels list (`overscroll-behavior: contain`, active channel highlight).
  - Reusable horizontal `ScrollableBar` component with wheel/touch momentum scrolling and left/right chevron buttons.
- [x] **Mobile-Responsive Layout (`360px`+)**:
  - Lower Tauri `minWidth` to `360` (`minHeight: 480`) for split-screen and mobile portrait layouts.
  - Slide-over mobile sidebar drawer for full channel access, fixed bottom navigation bar, compact mobile TopBar with expandable search, responsive 1-column cards, and mobile-docked Mini-Player above the bottom bar.
- [x] **Automatic Infinite Scrolling**:
  - Add backend continuation pagination to `get_subscriptions_feed` (`load_more_subscriptions_feed`) and `search_youtube`.
  - Add `IntersectionObserver` (`InfiniteScrollSentinel`) across **Home**, **Subscriptions**, **Channel**, and **Search** for zero-click continuous browsing.
- [x] **Homepage Mode Filter (`For You` vs `Selected Subscriptions`)**:
  - Segmented Homepage switcher: **For You** (`FEwhat_to_watch`), **All Subscriptions**, and **Selected Subscriptions** mode.
  - Scrollable multi-select subscribed-channel picker persisted locally so users can curate a custom homepage showing uploads from specific chosen creators.
- **Exit Criteria**: Users can play any video, minimize it into the floating Mini-Player or OS PiP window, infinitely scroll Home (`For You` or `Selected Subscriptions`), Subscriptions, Channels, and Search, and resize smoothly down to `360px` mobile layout.

---

### `v0.8.1` (formerly `v1.2.0`) — macOS Native App Support
> **Goal**: Make `yt-rust` feel and behave like a true first-class macOS application—from AppKit window chrome, menus, and hardware media keys to a signed, notarized Universal `.app` / `.dmg` bundle ready for `/Applications`.

- [x] **Native macOS Window Chrome, Vibrancy & Lifecycle**:
  - Enable `titleBarStyle: "Overlay"` with traffic-light safe-area spacing and `data-tauri-drag-region` on the Sidebar header and TopBar.
  - Add native macOS `NSVisualEffectView` sidebar vibrancy (`NSVisualEffectMaterial::Sidebar`) via `window-vibrancy`.
  - Implement standard macOS window lifecycle: `Cmd+W` hides the window while keeping playback/app alive in the Dock, and clicking the Dock icon restores the window (`RunEvent::Reopen`).
- [x] **Native AppKit Menu Bar & Optional Menu Bar Tray**:
  - Build full macOS menu bar in Rust (`yt-rust`, `Edit` with native Copy/Paste/Undo/Select All for search & filter inputs, `View` with Sidebar/Mini-Player/PiP/Fullscreen, `Playback` with Play/Pause/Seek/Mute, `Go` with Home/Subscriptions/History/Library/Changelog/Code Stats, and `Window`).
  - Add macOS Status Bar (tray) icon with Now Playing label, Play/Pause, Show Window, and Quit actions.
- [x] **macOS Now Playing & Hardware Media Key Support**:
  - Integrate `MPNowPlayingInfoCenter` + `MPRemoteCommandCenter` (via `souvlaki`) so **MacBook media keys (`F7`/`F8`/`F9`)**, **AirPods tap controls**, **Control Center**, and the **Lock Screen** display video title, channel, thumbnail artwork, and control playback.
- [x] **Native macOS Bundle, Icons, Entitlements & Deep Links**:
  - Generate full Apple HIG `icon.icns` (`16x16` through `1024x1024` with macOS squircle geometry) and configure `src-tauri/Info.plist` (`LSMinimumSystemVersion = 12.0`, `LSApplicationCategoryType = public.app-category.video`, localhost `127.0.0.1` ATS exception for the Rust range proxy).
  - Add hardened runtime entitlements (`src-tauri/Entitlements.plist`) and register custom URL scheme (`ytrust://watch?v=<id>`) for opening YouTube links directly in `yt-rust`.
  - Ensure standalone `/Applications/yt-rust.app` works completely independent of the git checkout (compile-time snapshot fallback in `get_code_stats` via `build.rs`).
- [x] **Universal Binary (`.app` / `.dmg`), Code Signing & Apple Notarization**:
  - Configure Universal macOS build (`--target universal-apple-darwin`) and styled `.dmg` drag-to-Applications layout in `tauri.conf.json`.
  - Wire Apple Developer code signing + `notarytool` notarization secrets into `.github/workflows/release.yml`.
- [ ] **macOS Gestures & Native Notifications**:
  - Trackpad two-finger swipe Back/Forward navigation and optional native macOS notifications for live streams / new uploads from Selected Subscriptions (future polish).
- **Exit Criteria**: `yt-rust.app` installs cleanly from a Universal `.dmg` into `/Applications`, launches with native macOS Overlay titlebar & AppKit menus, responds to MacBook/AirPods media keys & Dock reopen, and passes Gatekeeper notarization.

---

### `v0.8.12` — Card Menu UX, Multi-Account, Bandwidth Monitor & Docker Compose
- [x] **Multi-Account Switcher (2+ Google Accounts)**: `MultiAccountSessionStore` (`sessions.json` with `0600` perms & legacy migration), SQLite multi-account support, `TopBar` switcher dropdown, and `ImportCookiesModal.tsx` for Docker/web mode.
- [x] **Toggleable "Stats for nerds"**: Defaults to `false`, hiding latency badges unless enabled in Settings.
- [x] **Bandwidth Monitoring (SQLite schema v7)**: Lock-free `BandwidthTracker`, hourly rollups (`bandwidth_hourly`), `logs/bandwidth.log`, and live dashboard in **User & Server Stats**.
- [x] **Docker Compose Self-Hosted Server (`crates/yt-server`)**: Headless `axum` server (`/api/*`, `/embed/{id}`, `/stream/{token}`, static SPA), multi-stage `Dockerfile`, `docker-compose.yml`, and dual Tauri/REST bridge in `src/lib/ipc.ts`.
- [x] **Card Action Menu & Expand Auto-Scroll**: Labeled `⋮` action menu on `VideoCard` and scroll-to-top when expanding from Mini-Player.

---

### `v0.8.13` — Signed macOS Auto-Update Pipeline & Stability Fixes
- [x] **Signed macOS Auto-Update Pipeline**: `tauri-plugin-updater` with Ed25519 signing via GitHub Releases, background launch checks, live progress banner, and **Check for Updates…** menu item.
- [x] **Error 150 Fix**: Switched embed wrapper origin/listener to `http://localhost:{port}` (with IPv6 `[::1]` fallback) instead of `127.0.0.1`.
- [x] **Docker & Headless Fixes**: Fallback log dir handling, reduced release build memory (`LTO=false`, `CODEGEN_UNITS=4`, `JOBS=2`), and optional `keyring` feature for headless Linux builds.
- [x] **Mobile Player & Developer Mode**: Scrollable action bars, sticky mobile player, centered collapsed sidebar icons, toggleable Developer mode pages, and unified z-index layering.
- [x] Reverted experimental light-theme redesign back to the dark UI.

---

### `v0.8.14` — Native macOS Picture-in-Picture & Auto-Updater Status Checker
- [x] **Native Always-on-Top PiP Window (`⌘⇧P`)**: Floating macOS PiP window (`PipWindowApp.tsx`, `commands/pip.rs`) with timestamp handoff back to the main player.
- [x] **GitHub Auto-Updater Status Checker**: Live diagnostics (`UpdaterStatusPanel.tsx`) checking updater plugin, `latest.json`, and release assets from **About** and **Settings**.

---

### `v0.8.15` — Automated Cloud Releases on `main` Version Bumps
- [x] **GitHub Actions Auto-Release**: Added `check-release` job validating `Cargo.toml`, `package.json`, and `src-tauri/tauri.conf.json` version sync to auto-build, sign, and publish universal macOS releases on `main`.
- [x] Exposed `npm run bump` and updated `scripts/bump-version.sh` to sync `package-lock.json` and strip leading `v`.

---

### `v0.8.17` — Smart Downloads (9router), Access Lock, Data Transfer & Tabbed Settings
- [x] **Smart Video Caching & Smart Downloads Page**: OpenAI-compatible AI **9router** integration, pure-Rust downloader with `ffmpeg` muxing (all qualities incl. `360p`), `ANDROID_VR` → `IOS` → `ANDROID` → `WEB` failover + `yt-dlp` fallback, Range chunk fallback, SQLite schema v9 `cached_videos`, offline `Range` streaming, and dedicated **Smart Downloads** page (`DownloadsView.tsx`).
- [x] **Import / Export YouTube Data**: Full `yt-rust` JSON backup export/import, Takeout `subscriptions.csv` export, and auto-detecting importer (`.json`, `subscriptions.csv`, `watch-history.json`) with **Merge** / **Replace** modes.
- [x] **PIN / Password Access Lock**: Optional 4–8 digit PIN or password lock (`access_lock.rs`, `LockScreen.tsx`) with salted SHA-256 KDF, cooldown, auto-lock, and `YT_ACCESS_PIN` / `YT_ACCESS_PASSWORD` Docker env vars.
- [x] **Tabbed Settings & UX Polish**: 6 persisted Settings tabs, infinite scroll for watch recommendations, uploaded time display on `VideoCard`, filterable/searchable in-app **Changelog** page displaying `[Unreleased]`, guaranteed `.dmg` release asset upload, and removed Comments toggle button from player UI.
- [x] **Fixes**: `yt-dlp` output filename mismatch, system-language 9router explanations, button alignment in Smart Downloads, async `cache_video_now` reactor fix, and channel detail metadata/avatar parsing.

---

### `v0.8.18` — Channel Creator Playlists, AI Channel Playlists & Reset Local Data
- [x] **Channel Creator Playlists**: Parse creator playlists (`gridPlaylistRenderer`, `playlistRenderer`, `lockupViewModel`), card grid with continuation/dedup, and in-channel drill-down playback.
- [x] **AI Channel Playlists via 9router**: Generate custom-prompt playlists in the system language, persisted per channel in SQLite `meta` (`ai_playlists:{channel_id}`), with `AI` badges, delete controls, and selection reasons.
- [x] **Reset Local Account Data**: Transactional reset under **Settings → Interface & Storage** with inline confirmation (`POST /api/data/reset` & `reset_local_account_data`).
- [x] **Fix**: Prevented channel **Playlists** tab responses from overwriting `FeedKind::ChannelVideos` cache.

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
