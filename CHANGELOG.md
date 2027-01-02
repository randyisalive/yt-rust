# Changelog

All notable changes to `yt-rust` are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2027-01-02 — Local-First Accounts, Ephemeral Google Data Import & YouTube-Style For You Engine

### Added
- **Ephemeral Connect-to-Import Google / YouTube Pipeline (`crates/yt-core/src/google_import.rs`, `src-tauri/src/commands/auth.rs`, `src-tauri/src/commands/data.rs`, `crates/yt-server/src/lib.rs`, `src/lib/takeoutZip.ts`)**:
  - Added read-only `GoogleImportManager` and `run_google_import` holding `GoogleSession` strictly in memory for the duration of an import job, calling `session.wipe()` (and wiping on `Drop`) without ever persisting Google cookies or tokens to `sessions.json` or the OS Keychain.
  - On desktop (`src-tauri`), added an isolated `google-import-auth` WebView (`start_google_import_auth`) that clears browsing data before opening and immediately upon capturing cookies in memory, closes the auth window, executes the import, emits live `import:progress` events, and wipes the in-memory session on completion or cancellation.
  - On `yt-server`, PWA, and `mobile/`, added one-time in-memory cookie-header import (`/api/google_import/start`, `/api/google_import/status`, `/api/google_import/cancel`) alongside offline Google Takeout `.zip` extraction (`src/lib/takeoutZip.ts` via `DecompressionStream`), `subscriptions.csv`, and `watch-history.json` uploads.
- **Full-Account Google Import Wizard & Dataset Harvester (`src/components/modals/GoogleImportModal.tsx`, `OnboardingView.tsx`, `SettingsView.tsx`, `TopBar.tsx`)**:
  - Harvests selectable YouTube datasets into the active Local Account with **Merge** or **Replace** conflict resolution, live `import:progress` stage telemetry (counts, HTTP 429 exponential backoff, and 1-click Cancel):
  - **Profile Identity**: fetches `/youtubei/v1/account/account_menu` to optionally populate local display name, `@handle`, and locally cached avatar via `ThumbnailCache::put`.
  - **Complete Subscriptions**: combines `/youtubei/v1/guide` with paginated `FEchannels` browse (`fetch_subscribed_channels_paginated` + `parse_channels_browse`) so 100–1,000+ subscribed channels import into `local_subscriptions`.
  - **Paginated Watch History**: paginates `FEhistory` across configurable depths (Quick ~200, Standard ~1,000, Deep ~5,000 items) into `videos` and `watch_progress`, preserving `percent_watched`, durations, and monotonic `last_watched_at` ordering.
  - **Liked Videos & Watch Later**: paginates `VLLL` into `local_ratings` (`LIKE`) and `VLWL` into a dedicated local `Watch Later` (`WL`) system playlist.
  - **User & Saved Playlists**: imports library playlists (`FEplaylist_aggregation` with `FElibrary` fallback) into SQLite `local_playlists` and `local_playlist_items`, records a non-sensitive `last_google_import:{account_id}` summary in `meta`, and immediately rebuilds `interest_clusters` and the Home feed cache.
- **Per-Account SQLite Isolation & Local Playlists — Schema v10 (`crates/yt-core/src/cache/db.rs`, `models.rs`, `data_transfer.rs`)**:
  - Automatically backs up pre-v10 databases (`yt-rust.db.bak-v9`) before migrating to `CURRENT_SCHEMA_VERSION = 10`.
  - Scoped all remaining global personalization tables by `account_id`, migrating `feed_items`, `muted_topics`, `ai_channels`, and new `user_ai_overrides` (decoupled from global `videos.user_ai_report`) to per-account composite primary keys.
  - Added `local_playlists` and `local_playlist_items` (separating `WL` Watch Later from `WTW` Want to Watch and supporting custom/imported playlists with full CRUD), plus per-account recommendation tables (`feed_impressions`, `not_interested_videos`, `blocked_channels`, `interest_clusters`, and `search_events`).
- **YouTube.com-Style Stage 1 Multi-Source Candidate Retrieval (`crates/yt-core/src/innertube/client.rs`, `innertube/local_rank.rs`, `innertube/discover.rs`)**:
  - Expanded `fetch_local_home_pool` into a 5-source concurrent candidate funnel (bounded by Tokio `Semaphore::new(8)`):
  - **Stratified Co-Visitation Graph Walk (`/youtubei/v1/next`)**: pulls related videos from up to 8 seeds split between **immediate session seeds** (watched in the last 2 hours) and **cluster-diverse seeds** (sampled across distinct interest clusters so binge sessions do not erase other hobbies).
  - **Indexed Subscription Upload Pool**: combines expanded `select_subscription_sample` rotation (up to 8 channels) with cached uploads from `local_subscriptions` (`list_cached_channel_uploads_for_subs`).
  - **Topic-Cluster Search Discovery (`/youtubei/v1/search`)**: synthesizes up to 3 targeted search queries from recent searches, top weighted bigrams, and interest clusters to discover **"New to you"** creators.
  - **Continue Watching & Saved Intent Recall**: surfaces unfinished (`15%..84%`) history items and unplayed `Want to Watch` / `Watch Later` videos.
  - **Controlled Serendipity Exploration**: blends fresh discovery videos from `FEwhat_to_watch` / `FEtrending` that pass AI, dislike, blocked-channel, and muted-topic filters.
- **YouTube.com-Style Stage 2 Multi-Objective Satisfaction Ranker (`crates/yt-core/src/innertube/local_rank.rs`, `cache/db.rs`)**:
  - Upgraded `LocalFeedSignals` and `compute_raw_score` to model **Expected Watch Time + User Satisfaction**:
  - **Dual-Horizon Affinity**: blends fast-adapting **short-term session intent** (2-hour half-life from recent watches and `search_events`) with stable **long-term core taste** (21-day half-life across watch history, likes, saves, and subscriptions).
  - **Watch-Time & Early-Bounce Weighting**: rewards real watched minutes and completion ratio, while penalizing early bounces (`<15%` and `<30s` on videos `>=4m`) and repeated unclicked impressions.
  - **Bigram Phrases & Co-Visitation Topic Clusters**: extracts title bigrams (`extract_title_bigrams`) and builds 6–12 auto-labeled user interest clusters (`build_interest_clusters`), persisted in `interest_clusters`.
  - **Age-Normalized View Velocity & Duration Affinity**: parses `view_count_text` (`parse_view_count`) and `published_text` into `views / hours_since_upload` breakout scoring and matches learned per-account duration bands (`<4m`, `4–15m`, `15–45m`, `45m+`).
- **YouTube.com-Style Stage 3 Impression Fatigue, Diversity & Home Topic Chips (`local_rank.rs`, `HomeFeedView.tsx`, `VideoCard.tsx`, `VideoPlayerView.tsx`, `LibraryView.tsx`, `SettingsView.tsx`)**:
  - **Impression Fatigue & Fresh-on-Refresh**: tracks `(account_id, video_id, shown_count, last_shown_at, clicked)` in `feed_impressions` and decays unclicked repeats so clicking **Refresh** deals fresh candidates.
  - **Sliding-Window Diversity & Familiar/Discovery Quotas**: enforces max 1 video per channel in top 8 and max 2 per 20, cluster interleaving penalties, and ~60% familiar / ~40% `"New to you"` balance.
  - **Stateful Personalized Infinite Scroll**: replaced unauthenticated `local:browse:` continuation with stateful `local:fyp:<pool_id>:<offset>` pagination backed by `MemoryCache` and on-demand `fetch_local_home_expansion`.
  - **Dynamic Home Topic Chips & Negative Feedback Controls**: renders scrollable topic chips on `HomeFeedView.tsx` (`All`, `New to you`, plus auto-generated `cluster:*` chips), adds **Save to Watch Later**, **Not interested**, and **Don't recommend channel** actions on `VideoCard.tsx` and `VideoPlayerView.tsx`, adds a **Don't Recommend Channels** unblock list in `SettingsView.tsx`, adds custom/imported playlist chips in `LibraryView.tsx`, and shows optional **"Why this video?"** reasons when `Stats for nerds` is enabled.

### Changed
- **Local-Account-Only Runtime & Onboarding Default (`OnboardingView.tsx`, `CreateLocalAccountModal.tsx`, `TopBar.tsx`, `src-tauri/src/commands/auth.rs`, `crates/yt-server/src/lib.rs`, `mobile/`)**:
  - Made **Create Local Account** (with optional 1-click **Import from Google / YouTube…**) the primary onboarding flow and sole runtime account type across desktop, `yt-server`, PWA, and `mobile/`.
  - Automatically converts any legacy `is_local = 0` Google account profiles in SQLite into `is_local = 1, is_premium = 0` Local Accounts on Schema v10 migration, migrating legacy subscribed channels and preserving user data locally.
  - Executed all runtime InnerTube requests (`browse`, `search`, `next`, `player`, `channel`, `playlist`, AI checks, and Smart Downloads) strictly without Google cookies (`session = None`).
- **Local-First Verification Suite (`crates/yt-core/src/innertube/local_rank.rs`, `cache/db.rs`, `auth/session.rs`)**:
  - Added unit tests covering `GoogleSession::wipe`, `purge_legacy_session_files`, Schema v9 → v10 migration & per-account isolation, cold-start local accounts, 1,000-item taste profiles & topic chips, binge-session cluster preservation, impression-fatigue rotation, and negative-feedback suppression.

### Removed
- **Persistent Google Sessions & Two-Way Google Telemetry (`Cargo.toml`, `crates/yt-core/Cargo.toml`, `crates/yt-core/src/auth/session.rs`, `crates/yt-core/src/sync/`, `src/components/modals/ImportCookiesModal.tsx`, `src-tauri/src/commands/*`, `crates/yt-server/src/lib.rs`)**:
  - Removed `keyring` dependency and persistent Google cookie vault storage (`MultiAccountSessionStore`, `FileSessionStore`, `KeyringSessionStore`), purging legacy `sessions.json` / `session.json` files on startup (`purge_legacy_session_files`).
  - Removed two-way outbound Google mutations and playback telemetry (`WatchtimeSyncClient` `/api/stats/watchtime` heartbeats, remote `subscription/subscribe|unsubscribe`, and remote `like/like|dislike`), keeping all user activity 100% local.
  - Replaced legacy `ImportCookiesModal.tsx` and persistent sign-in commands (`start_google_sign_in`, `add_google_account`, `import_cookie_session`, `refresh_account`) with `GoogleImportModal.tsx`.

## [0.9.2] - 2027-01-02 — Local Ranking, MUI/PWA, Packaging & Server Refactor

### Added
- **Local Account For You Scoring & Ranking Engine (`crates/yt-core/src/innertube/local_rank.rs`, `cache/db.rs`, `innertube/client.rs`, `src-tauri/src/commands/feed.rs`, `crates/yt-server/src/lib.rs`)**:
  - Added `LocalFeedSignals` and `Database::build_local_feed_signals(account_id)` to aggregate watch history (14-day recency-decayed, completion-weighted), likes/dislikes, Want to Watch, local subscriptions, muted topics, AI flags, and top-80 weighted title keywords.
  - Added `rank_local_candidates` to score candidates using source prior (related seeds > subscriptions > discovery), multi-source consensus boost, channel affinity + subscription bonus, title keyword matching, `published_text` recency decay, watch state (`+8` in progress, `-35` watched), and format tuning (`+2` long-form, `-3` Shorts), followed by a greedy channel-diversity pass so no single channel dominates the top slots.
  - Added `select_subscription_sample` to eliminate alphabetical bias by prioritizing live/new-content and high-affinity channels while reserving 2 hourly rotating exploration slots when subscribed to >6 channels.
- **PWA Support (`public/manifest.webmanifest`, `public/sw.js`, `public/icons/*`, `src/lib/pwa.ts`, `index.html`)**:
  - Added installable Progressive Web App manifest, icons (`favicon-32`, `apple-touch-icon`, `192`, `512`, `maskable-512`), and service worker caching for the app shell and static assets.
- **Arch Linux Packaging (`packaging/arch/PKGBUILD`, `packaging/arch/yt-rust.desktop`, `packaging/arch/README.md`, `README.md`)**:
  - Added Arch Linux `PKGBUILD`, desktop entry, and packaging instructions.
- **Mobile App Parity Sync (`mobile/`)**:
  - Synced the mobile app to `v0.9.1` with updates to `LockScreen`, `PlayerHost`, `ChannelScreen`, `LibraryScreen`, `StatsAndSettingsScreen`, `VideoCard`, `TopBar`, `Modals`, and API client/types.
- **Vite Dev Proxy (`vite.config.ts`)**:
  - Added `/api`, `/stream`, and `/embed` dev proxy rules targeting `YT_API_URL` (default `http://127.0.0.1:3010`).

### Changed
- **MUI Component Migration & Light/Dark Theme (`src/theme.ts`, `src/components/**`, `src/index.css`, `package.json`)**:
  - Replaced the Lucide-based UI with Material UI (`@mui/material`, `@mui/icons-material`, Emotion) components and added light/dark theme support with follow-up refinements across `App.tsx`, `Sidebar`, `TopBar`, `MobileBottomNav`, `AboutModal`, `SettingsView`, `LockScreen`, `VideoPlayerView`, and `InfiniteScrollSentinel`.
- **Reusable `yt-server` Library Crate (`crates/yt-server/src/lib.rs`, `crates/yt-server/src/main.rs`, `src-tauri/Cargo.toml`, `src-tauri/src/commands/system.rs`)**:
  - Extracted the server implementation from `main.rs` into `crates/yt-server/src/lib.rs` (with `main.rs` delegating to `yt_server::run_standalone()`) and depended on `yt-server` from `src-tauri`.
- **Local Home Feed Pipeline (`innertube/client.rs`, `src-tauri/src/commands/feed.rs`, `crates/yt-server/src/lib.rs`)**:
  - Upgraded `fetch_local_home_feed_ranked` to pull related videos from **all up to 4** clean watch/like/save seeds (previously capped at 2), exclude disliked/muted/AI-flagged videos from seeds and feed results (respecting `user_ai_report == -1` overrides), and filter/re-rank discovery continuation pages.
  - Removed duplicated `collect_local_seed_video_ids` helpers in Tauri and `yt-server` and removed the redundant `next_continuation.is_none()` backfill check.
  - Added 120s stale-while-revalidate background refresh to `yt-server`'s `home_feed_handler` to match desktop behavior.
- **Release Script Guard (`scripts/release.sh`)**:
  - Required a matching `## [X.Y.Z]` entry in `CHANGELOG.md` before bumping versions, committing, and tagging a release.
  - Updated the post-push message to drop the removed in-app updater check prompt.

### Removed
- **Tauri Auto-Updater (`.github/workflows/release.yml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`, `src-tauri/src/macos_native.rs`, `crates/yt-core/src/config.rs`, `src/components/ui/UpdateBanner.tsx`, `src/components/ui/UpdaterStatusPanel.tsx`, `docs/AUTO_UPDATE.md`)**:
  - Removed `tauri-plugin-updater`, updater signing/verification steps and `latest.json` generation from the release workflow, `UpdateBanner` / `UpdaterStatusPanel` UI components, unused `UpdateCheckResult` / `is_newer_semver` helpers, and obsolete `docs/AUTO_UPDATE.md`.

### Fixed
- **Docker & Server Static Asset Delivery (`Dockerfile`, `crates/yt-server/src/lib.rs`)**:
  - Included `public` in the Docker build, served the PWA manifest and service worker with explicit content types and no-cache headers, and routed static assets separately so missing icons return `404` instead of the SPA fallback.
- **Show-More Continuation Token Parsing (`crates/yt-core/src/innertube/parser.rs`, `crates/yt-core/src/innertube/discover.rs`)**:
  - Parsed continuation tokens nested under `button.buttonRenderer.command.continuationCommand.token` in `continuationItemRenderer`, with unit test coverage.
- **YouTube Embed Parameters (`crates/yt-core/src/player/proxy.rs`)**:
  - Added `iv_load_policy=3` and `fs=0` to the embedded player URL parameters (with unit test assertion).
- **Unauthenticated Watch/Recommendation Request Headers (`crates/yt-core/src/innertube/discover.rs`)**:
  - Added standard `WEB` headers (`Origin`, `Referer`, `User-Agent`, `X-YouTube-Client-Name`, `X-YouTube-Client-Version`) to unauthenticated `/youtubei/v1/next` calls for improved recommendation reliability.

## [0.9.1] - 2026-12-30 — Video Card Context Menu Fix

### Fixed
- **Clipped Video Card Context Menu (`VideoCard.tsx`, `src/index.css`)**:
  - Rendered the card `…` action menu (`.video-action-menu`) in a `document.body` portal so it is no longer clipped by scroll containers, `contain`, or `content-visibility: auto` stacking contexts.
  - Added viewport-aware positioning (`useLayoutEffect` + scroll/resize tracking) that flips the menu upward near the bottom edge (accounting for the mobile bottom nav when visible), clamps within the viewport with `maxHeight` scrolling on short screens, and dismisses when scrolled out of view.
  - Added `--z-popover: 90` so the open menu stays above the top bar, sidebar, mini-player, and mobile bottom nav while remaining below modals, and stopped click/keydown propagation inside the portaled menu so menu actions don't trigger card selection.

## [0.9.0] - 2026-12-29 — Playlist Playback, Player UX Overhaul & Channel Name Fix

### Added
- **Playlist Playback & Queue (`src/App.tsx`, `ChannelView.tsx`, `LibraryView.tsx`, `VideoPlayerView.tsx`, `src/types/app.ts`)**:
  - Added full continuous playlist playback with an interactive **Playlist Queue Panel** above Recommended Videos showing track index, thumbnails, durations, AI 9router curation reasons, **Shuffle**, **Clear Queue**, and click-to-jump.
  - Wired **Play All** and track click playback from Channel Creator Playlists, AI Channel Playlists, and Library tabs (**Want to Watch**, **Smart Downloads**, **Watch Later**, **Liked Videos**), with automatic advance when a video ends (both cached `<video>` and YouTube iframe).
- **Player Prev & Next Buttons (`VideoPlayerView.tsx`, `App.tsx`)**:
  - Added **Prev** / **Next** buttons in both the main player action bar and Mini-Player bar (with `Shift+P` / `Shift+N` shortcuts and macOS media key support). Navigates the active playlist queue when playing a playlist, or watch-back stack / top recommendation otherwise.
- **Player Share Button (`VideoPlayerView.tsx`)**:
  - Added a **Share** button in the player toolbar that copies the YouTube watch URL (`https://www.youtube.com/watch?v=<id>`) with clipboard/Web Share fallback and `"Copied!"` feedback.
- **Animated Collapsible Collection Button Group (`VideoPlayerView.tsx`, `src/index.css`)**:
  - Grouped **Cache Video**, **Want to Watch**, **Report AI**, **Don't Recommend**, and **Flag Channel AI** under a single **Collection** pill button (with active indicator dot) that smoothly expands and collapses on click.

### Removed
- **Theater Mode (`VideoPlayerView.tsx`, `src/index.css`)**:
  - Removed the Theater mode button, `T` keyboard shortcut, shortcut hint, and `.player-theater` layout rule.
- **Sidebar Version Status Pill (`Sidebar.tsx`, `App.tsx`)**:
  - Removed the bottom `v0.x.x (sha)` version status pill from the sidebar (version remains accessible from the top bar and **About yt-rust**).

### Fixed
- **Search Error Handling & Headers (`crates/yt-core/src/innertube/discover.rs`, `SearchView.tsx`, `App.tsx`)**:
  - Sent standard `WEB` headers (`Origin`, `Referer`, `User-Agent`, `X-YouTube-Client-Name`, `X-YouTube-Client-Version`) on unauthenticated searches, checked HTTP status, detected HTML rate-limit/verification responses instead of throwing raw JSON errors, and added diagnostic warnings when 0 videos parse.
  - Caught search failures in `App.tsx` (instead of silently falling through to `"No results found"`), cleared stale results on new searches, and rendered an error state with a **Retry** button in `SearchView.tsx`.
- **Missing Channel Names Showing as "Channel" (`crates/yt-core/src/innertube/subscriptions.rs`, `cache/db.rs`, `src-tauri/src/commands/subscriptions.rs`, `crates/yt-server/src/main.rs`)**:
  - Expanded `parse_channel_metadata` to read titles and handles from `pageHeaderViewModel` (`dynamicTextViewModel.text`), `c4TabbedHeaderRenderer` text objects, and `microformatDataRenderer`, with `is_placeholder_channel_title` detection and unit tests.
  - Hardened `save_local_subscription` and `save_subscribed_channels` SQL upserts so placeholder titles (`"Channel"`, empty, or raw channel IDs from continuation responses) never overwrite real channel names.
  - Added automatic self-healing in `get_guide_channels` / `guide_handler` and cached backfill in `get_channel_page` / `channel_handler` to repair existing `"Channel"` rows automatically.

## [0.8.18] - 2026-12-28 — Channel Creator Playlists, AI Channel Playlists & Reset Local Data

### Added
- **Reset Local Account Data (`crates/yt-core/src/cache/db.rs`, `data_transfer.rs`, `src-tauri/src/commands/data.rs`, `crates/yt-server/src/main.rs`, `SettingsView.tsx`)**:
  - Added a **Reset Local Data** action under **Settings → Interface & Storage** with an inline **Confirm Reset / Cancel** step.
  - Transactionally clears the active account's local subscriptions, watch history, Want to Watch, ratings, muted topics, flagged AI channels, user AI overrides, AI channel playlists (`ai_playlists:*`), cached feed lists, and local UI personalization (`yt-rust:home-mode`, `yt-rust:selected-home-channels`, `yt-rust:search-history`), while keeping your account record, sessions, PIN/password lock, 9router config, smart-downloaded files, and other accounts intact.
  - Wired Tauri command `reset_local_account_data` and `yt-server` route `POST /api/data/reset`.
- **Channel Creator Playlists (`crates/yt-core/src/innertube/parser.rs`, `subscriptions.rs`, `ChannelView.tsx`, `App.tsx`)**:
  - Parsed YouTube creator playlists from `gridPlaylistRenderer`, `playlistRenderer`, and `lockupViewModel` (`LOCKUP_CONTENT_TYPE_PLAYLIST`) on channel **Playlists** tabs, with continuation pagination and deduplication.
  - Added playlist card grid (thumbnail, video count overlay, search filter, infinite scroll) and in-channel drill-down view powered by `getLibraryPlaylist` with **Back to Playlists** and **Play First** actions.
- **AI Channel Playlists via 9router (`crates/yt-core/src/smart_cache.rs`, `cache/db.rs`, `src-tauri/src/commands/subscriptions.rs`, `crates/yt-server/src/main.rs`, `ChannelView.tsx`)**:
  - Added **Generate AI Playlist** with an optional custom goal prompt, using the configured 9router endpoint and the app/system language (`navigator.language` with OS locale fallback) to curate playlists from a channel's videos (auto-fetching channel videos if fewer than 5 are cached in SQLite).
  - Persisted AI-generated playlists per channel in SQLite `meta` (`ai_playlists:{channel_id}`, up to 20 most recent), with `AI` badges, delete controls, and numbered drill-down playback displaying each video's 9router selection reason.
  - Wired Tauri commands (`generate_ai_channel_playlist`, `delete_ai_channel_playlist`) and `yt-server` routes (`POST /api/channel/{id}/ai_playlist`, `DELETE /api/channel/{id}/ai_playlist/{playlist_id}`).

### Fixed
- **Channel Playlists Tab Feed Pollution (`src-tauri/src/commands/subscriptions.rs`)**:
  - Skipped caching channel **Playlists** tab responses into `FeedKind::ChannelVideos` so viewing a channel's playlists no longer overwrites its cached video list.

## [0.8.17] - 2026-12-28 — Smart Downloads (9router), Access Lock, Data Transfer & Tabbed Settings

### Added
- **Import / Export YouTube Data (`crates/yt-core/src/data_transfer.rs`, `src-tauri/src/commands/data.rs`, `yt-server`, `SettingsView.tsx`)**:
  - Added full `yt-rust` JSON backup export/import (subscriptions, watch history, Want to Watch, ratings, video metadata, muted topics, AI flags/overrides, and UI preferences) plus portable Takeout-compatible `subscriptions.csv` export.
  - Added auto-detecting importer supporting `yt-rust` `.json` backups, Google Takeout `subscriptions.csv`, and Google Takeout `watch-history.json`, with **Merge** or **Replace** mode and instant state refresh under **Settings → Interface & Storage**.
- **Smart Video Caching & Dedicated Smart Downloads Page (`crates/yt-core/src/smart_cache.rs`, `DownloadsView.tsx`, `LibraryView.tsx`, `SettingsView.tsx`)**:
  - Added OpenAI-compatible **AI 9router** integration (`http://localhost:20128/v1` default) with endpoint/key/model configuration, live **Test 9router** check, custom AI selection prompt, candidate feed selector, quality cap (`360p`/`720p`/`1080p`), storage/count limits, auto-run schedule, and watched/LRU eviction.
  - Added pure-Rust downloader with automatic `ffmpeg` detection (including `/opt/homebrew/bin/ffmpeg` and `/usr/local/bin/ffmpeg`) for 720p/1080p remuxing, progressive MP4 fallback, SQLite schema v9 `cached_videos` table, and HTTP `Range` (`206 Partial Content`) offline streaming on both macOS desktop (`/cached-video/<id>`) and `yt-server` (`/api/smart_cache/stream/<id>`).
  - Added a dedicated **Smart Downloads** navigation page (`DownloadsView.tsx`) in Sidebar, Mobile Bottom Nav, and Command Palette (`⌘K`) with storage bar, status filters (`All`, `Ready`, `AI 9router`, `Downloading`, `Failed`), search, retry, delete, **Configure 9router** shortcut, and offline playback (`<video>` with `Cached Offline` / `Stream Online` toggle).
  - Added `Cached` / `Caching…` badges and **Download to Local Cache** / **Remove from Local Cache** actions on every video card menu and player toolbar.
- **PIN / Password Access Lock (`crates/yt-core/src/access_lock.rs`, `LockScreen.tsx`, `TopBar.tsx`, `SettingsView.tsx`)**:
  - Added optional **4–8 digit PIN** or **Password** lock protecting both macOS desktop startup and `yt-server` web/API access (with pure-Rust SHA-256, 100k-iteration salted KDF, constant-time comparison, 5-attempt 15s cooldown, inactivity auto-lock, and optional `YT_ACCESS_PIN` / `YT_ACCESS_PASSWORD` Docker env vars).
  - Added full-screen Lock Screen with numeric keypad and password show/hide input, plus TopBar lock button and **Settings → Security & Lock** management.
- **Tabbed Settings Page UX (`SettingsView.tsx`, `src/index.css`)**:
  - Organized Settings into 6 clean, non-sticky scrollable tabs (**Feeds & AI**, **Playback**, **Interface & Storage**, **Smart Cache**, **Security & Lock**, **Updates**) with keyboard navigation, dynamic status/count badges, and persisted active tab (`yt-rust:settings-tab`).
- **Infinite Scroll for Watch Recommendations (`discover.rs`, `App.tsx`)**:
  - Paginated `/youtubei/v1/next` recommendations strictly from `secondaryResults` (avoiding leaking comments continuation tokens), removed the 24-video cap, and added `InfiniteScrollSentinel` below the player with stale-request guarding (`activeVideoIdRef`).
- **Video Uploaded Time on Video Cards (`parser.rs`, `VideoCard.tsx`)**:
  - Added clock icon + non-clipping uploaded time display on video cards and enhanced `lockupViewModel`, `playlistVideoRenderer`, and accessibility-label fallback parsing.
- **Unreleased Changes + Filterable & Searchable Changelog Page (`ChangelogView.tsx`, `src/index.css`)**:
  - Updated the in-app **Changelog** page to render the `[Unreleased]` section at the top with an `Upcoming` badge so every new update is immediately visible inside the app.
  - Added category filter chips (`All`, `Added`, `Fixed`, `Changed`, `Removed`) with live counts, a version selector dropdown, item-level search filtering with a clear button, filter summary bar, and inline match highlighting (`<mark>`).

### Changed
- **Guaranteed `.dmg` Asset in Every GitHub Release (`.github/workflows/release.yml`, `docs/AUTO_UPDATE.md`)**:
  - Passed `--bundles app,dmg` explicitly to `tauri-action` and added a post-publish verification/upload step (`gh release upload --clobber`) so every macOS release always includes the universal `.dmg` installer alongside `.app.tar.gz`, `.sig`, and `latest.json`.

### Removed
- **Show Comments Button (`VideoPlayerView.tsx`, `App.tsx`)**:
  - Removed the Comments toggle button and drawer slot from the video player (backend comment endpoints kept intact).

### Fixed
- **`yt-dlp` Output Filename Mismatch (`crates/yt-core/src/smart_cache.rs`)**:
  - Fixed `yt-dlp completed but output file was not found` caused by `--merge-output-format mp4` appending `.mp4` onto `.mp4.tmp`. Switched to `<id>.ytdlp.%(ext)s` with `--remux-video mp4`, `--no-continue`, `--force-overwrites`, robust output discovery, and cleanup of leftover `.ytdlp.*` / `.mp4.tmp.mp4` temp files.
- **AI 9router Explanation Language (`smart_cache.rs`, `ipc.ts`, `main.rs`, `commands/smart_cache.rs`)**:
  - Passed the app/browser system language (`navigator.language` with OS locale fallback via `YT_LANGUAGE`, `LC_ALL`, `LC_MESSAGES`, `LANG`, and macOS `AppleLanguages`/`AppleLocale`) into the 9router system prompt so every explanation matches your system language.
- **Watch Online / Play Offline Button Alignment (`src/index.css`)**:
  - Fixed missing icon spacing and vertical centering on `.cached-video-actions` buttons in **Smart Downloads** and **Library → Smart Downloads**.
- **Smart Download HTTP 403 PO-Token Bypass (`crates/yt-core/src/player/resolver.rs`, `crates/yt-core/src/smart_cache.rs`)**:
  - Added `ANDROID_VR` (`Oculus Quest 3`) InnerTube player profile and `PlayerResolver::resolve_all` so downloads automatically fail over across **`ANDROID_VR` → `IOS` → `ANDROID` → `WEB`** whenever YouTube returns HTTP `403` (PO-Token/GVS block) on a single client.
  - Excluded commonly blocked `itag 160` when alternative formats exist, added automatic `yt-dlp` fallback (when installed on the host, with `--ffmpeg-location`), and surfaced clear `brew install yt-dlp` guidance when all raw clients return HTTP `403`.
- **Crash on Manual Download / Retry (`src-tauri/src/commands/smart_cache.rs`, `crates/yt-core/src/smart_cache.rs`)**:
  - Made `cache_video_now` `async` so Tauri executes it on the Tokio runtime instead of panicking with `there is no reactor running` inside `queue_download`, and guarded `Handle::try_current()` in `queue_download` so it returns an error cleanly instead of panicking.
- **Smart Download "No downloadable MP4 stream found" Error (`crates/yt-core/src/smart_cache.rs`)**:
  - Enabled adaptive video + audio downloading & `ffmpeg` muxing for **all** qualities including **`360p`** (previously gated to `>= 720p`, failing whenever YouTube omitted progressive `itag 18` MP4 streams).
  - Added WebM/VP9/AV1/Opus adaptive fallbacks (with smart `ffmpeg` `-c copy` vs `aac`/`libx264` args), automatic **1 MiB HTTP Range chunk fallback** when Googlevideo returns HTTP `403` on unbounded GETs, `ffmpeg` HLS manifest download fallback, and detailed format counts in error messages.
- **Channel Detail Video User Icon & Metadata (`parser.rs`, `subscriptions.rs`, `ChannelView.tsx`)**:
  - Fixed `lockupViewModel` row-0 metadata parsing where view counts (`103K views`) were misclassified as `channel_title` on channel pages, added `pageHeaderRenderer` avatar fallback, and backfilled/enriched channel avatars & names on channel video lists including continuation pages.

## [0.8.15] - 2026-12-28 — Automated Cloud Releases on main Version Bumps

### Changed
- **GitHub Actions Auto-Release on `main` (`.github/workflows/release.yml`, `scripts/bump-version.sh`, `package.json`, `docs/AUTO_UPDATE.md`)**:
  - Added `check-release` job to verify `Cargo.toml`, `package.json`, and `src-tauri/tauri.conf.json` version sync and automatically build, sign, and publish universal macOS GitHub Releases on `main` version bumps (with concurrency & duplicate-release guards).
  - Exposed `npm run bump` and updated `scripts/bump-version.sh` to keep `package-lock.json` in sync and strip optional leading `v`.

## [0.8.14] - 2026-12-28 — Native macOS Picture-in-Picture & GitHub Auto-Updater Status Checker

### Added
- **Native Always-on-Top Picture-in-Picture Window (`src-tauri/src/commands/pip.rs`, `PipWindowApp.tsx`)**:
  - Added native macOS floating PiP window (`⌘⇧P`) with seamless timestamp handoff back to the main player.
- **GitHub Auto-Updater Status Checker (`UpdaterStatusPanel.tsx`, `src-tauri/src/commands/system.rs`)**:
  - Added live diagnostics checking Tauri's signed updater plugin, `latest.json` manifest validity, and GitHub Releases assets from both **About yt-rust** and **Settings**.

## [0.8.13] - 2026-12-25 — Signed macOS Auto-Update Pipeline & Stability Fixes

### Added
- **Signed macOS Auto-Update Pipeline (`tauri-plugin-updater`, `.github/workflows/release.yml`, `scripts/release.sh`)**:
  - Added Ed25519-signed in-app auto-updates via GitHub Releases with background launch checks, live download progress banner, and **Check for Updates…** menu item.

### Fixed
- **YouTube Error 150 ("This video is unavailable") in Embedded Player (`crates/yt-core/src/player/proxy.rs`, `src/components/player/VideoPlayerView.tsx`)**:
  - Root cause: YouTube rejects embedded iframes whose `Referer` / `origin` uses the raw loopback IP `http://127.0.0.1:<port>`, returning `onError: 150` even for videos that allow embedding (e.g. `pwttrLqfhPM`, `JJ3EbHJsXWQ`, `dQw4w9WgXcQ`).
  - Switched `StreamProxy`'s `base_url` and `build_embed_html` `origin` from `http://127.0.0.1:{port}` to **`http://localhost:{port}`**.
  - Added a best-effort IPv6 loopback listener (`[::1]:{port}`) alongside `127.0.0.1:{port}` since macOS resolves `localhost` to `::1` before `127.0.0.1`.
  - Updated unit tests to assert `origin=http://localhost:12345` and reject `127.0.0.1`.
- **Docker `yt-server` Startup Panic on Unwritable Log Dir (`crates/yt-server`)**:
  - Avoided `tracing_appender::rolling::daily` panics when `./logs` is unwritable (e.g. `root:root` bind mount) by falling back to `<data_dir>/logs` → stdout-only, and mirrored logs to stdout.
- **Docker Release Build OOM (`SIGKILL`) (`Dockerfile`)**:
  - Reduced release build memory pressure (`CARGO_PROFILE_RELEASE_LTO=false`, `CARGO_PROFILE_RELEASE_CODEGEN_UNITS=4`, `CARGO_BUILD_JOBS=2`).
- **Docker Headless `libdbus-sys` Build Failure (`crates/yt-core`)**:
  - Made `keyring` optional in `yt-core` so headless Linux `yt-server` builds without D-Bus system headers.
- **Mobile Web Player & Action Badges (`VideoPlayerView.tsx`, `LibraryView.tsx`, `TopBar.tsx`, `src/index.css`)**:
  - Made action badge bars horizontally scrollable, kept the playing video visible while scrolling (sticky edge-to-edge on mobile `<= 768px`, floating bottom-right on desktop `>= 769px`), simplified the **Back** button to always minimize into Mini-Player, and enlarged mobile Mini-Player touch targets.
- **Collapsed Sidebar Icons & Navigation Categorization (`Sidebar.tsx`, `SettingsView.tsx`)**:
  - Centered collapsed sidebar icons and split optional Developer pages (`Changelog`, `Code Stats`, `Roadmap & Status`) behind a toggleable Developer mode.
- **Dropdown z-index Layering (`src/index.css`)**:
  - Unified the global CSS z-index scale and elevated TopBar stacking context so account switcher and search suggestion dropdowns always render above page content.

### Changed
- **Reverted Experimental Light-Theme Redesign & UX Pass (`bc18a52`)**:
  - Reverted `5f42711` and `d9dd885` back to the previous basic dark UI (`4d130da`).

## [0.8.12] - 2026-12-25 — Card Menu UX, Multi-Account Switcher, Stats for Nerds, Expand Auto-Scroll, Bandwidth Monitor & Docker Compose

### Added
- **Multi-Account Switcher (2+ Google Accounts)**:
  - Added `AccountSessionVault` & `MultiAccountSessionStore` (`sessions.json`, `0600` perms, automatic migration from legacy `session.json`) in `crates/yt-core/src/auth/session.rs` and SQLite multi-account tracking (`list_accounts`, `set_active_account_id`, `delete_account`).
  - Added Tauri commands `add_google_account` (opens clean `AddSession` WebView clearing prior cookies so a 2nd account can be added), `switch_account`, `remove_account`, and `import_cookie_session`.
  - Upgraded `TopBar` account pill into a clickable switcher dropdown listing all saved accounts, active check, 1-click switch, remove, **`Add another account`**, refresh, and sign out.
  - Added `ImportCookiesModal.tsx` for connecting/adding accounts in self-hosted Docker / Web browser mode.
- **Toggleable "Stats for nerds" (Disabled by Default)**:
  - Added `statsForNerds: false` preference (hiding `Live InnerTube · 385.8 ms` on Home and latency badges on Search unless explicitly enabled under **Settings → Interface & Storage → Stats for nerds**).
- **Bandwidth Monitoring (`crates/yt-core/src/bandwidth.rs`, SQLite schema v7)**:
  - Lock-free atomic `BandwidthTracker` counting egress, ingress, upstream RX/TX, requests, live/peak throughput, and category breakdown (`Media`, `API`, `Embed`, `Static`).
  - Persists hourly rollups in SQLite `bandwidth_hourly` (flushed every 30s) and appends timestamped entries to `logs/bandwidth.log` every 5 minutes.
  - Added live **Server & Network Bandwidth** dashboard (live throughput, session/today/all-time totals, breakdown bar, 24-hour chart, reset button) in **User & Server Stats**.
- **Docker Compose Self-Hosted Deployment (`crates/yt-server`, `Dockerfile`, `docker-compose.yml`)**:
  - New headless Rust `axum` server (`crates/yt-server`) exposing `/api/*`, same-origin `/embed/{id}` and `/stream/{token}`, static React SPA serving, bandwidth middleware, and `/api/health`.
  - Multi-stage `Dockerfile` + `docker-compose.yml` persisting `/data` (SQLite + sessions) and mounting `./logs:/app/logs`.
  - Updated `src/lib/ipc.ts` with a dual Tauri / REST `/api/*` bridge so the exact same frontend runs natively on macOS and in Docker.

### Changed & Fixed
- **Clearer Card Action UX (`VideoCard.tsx`)**: Replaced cryptic tiny hover icon buttons with a single clean **`⋮`** button opening a text-labeled dropdown menu (`Save to Want to Watch`, `Mark as watched`, `Don't recommend this topic`, `Report as AI-generated`, `Remove from history`).
- **Mini-Player Expand Auto-Scroll (`App.tsx`)**: Expanding from Mini-Player (or opening any video) now immediately scrolls the content pane to `top: 0` so the playing video is visible right away.

## [0.8.11] - 2026-12-25 — Root Source Folder Logs & Remove Rust Proxy Video Player

### Changed
- **Logs Written to Root Source Folder (`src-tauri/src/lib.rs`)**:
  - Added `resolve_log_dir` so `yt-rust.log` and `resources.log` are written directly to `<repo-root>/logs/` (`/Users/rei/Documents/GitHub/yt-rust/logs/`, already gitignored), falling back to the OS app data directory on standalone installs elsewhere.
- **Removed Rust Proxy Video Player Mode (`VideoPlayerView.tsx`, `SettingsView.tsx`, `App.tsx`)**:
  - Removed the `Premium Player` / `Rust Proxy` switcher, dual-element `<video>` + `<audio>` player, quality/speed popover, and dead fallback/polling code—significantly shrinking `VideoPlayerView.tsx` and the JS bundle.
  - Kept the lightweight localhost HTTP server solely for the Error-153-proof `/embed/<id>` wrapper and spotless control-free hover previews.

## [0.8.10] - 2026-12-25 — Compact Mini-Player Controls, Search History Autocomplete & Resource Optimization Log

### Changed & Optimized
- **Proportional Mini-Player Controls (`src/index.css`)**:
  - Scaled the embedded YouTube `<iframe>` inside `.player-host-mini` to `50%` (`width: 200%; height: 200%; transform: scale(0.5); transform-origin: top left`) so YouTube's title bar, play button, CC, settings, share icon, and progress bar stay sleek and compact instead of covering the Mini-Player.
  - Slightly tightened `.player-host-mini` (`340px`) and `.mini-player-bar` padding.
- **Low-Resource React & CSS Optimization (`VideoCard.tsx`, `App.tsx`, `VideoPlayerView.tsx`, `index.css`)**:
  - Note: `yt-rust` uses **zero-runtime pure CSS** (lighter than Tailwind) for minimal CSS/bundle footprint.
  - Wrapped `VideoCard` in `React.memo` and stabilized callbacks in `App.tsx` so feed cards skip redundant re-renders during playback ticks, scrolling, AI scans, and modal toggles.
  - Disabled idle buffer polling in `VideoPlayerView` when minimized or in `Premium Player` mode; added `contain: layout style paint` on thumbnails and `content-visibility: auto` on `.history-group`.

### Added
- **Search Autocomplete with Search History & Recommendations (`TopBar.tsx`)**:
  - Disabled macOS native spellcheck pill overlays (`autoComplete="off"`, `spellCheck={false}`).
  - Added persisted **Recent Searches** (`yt-rust:search-history`, max 20 items, per-item remove `×` + **Clear** button) combined with live debounced **YouTube Suggestions** and full keyboard navigation (`ArrowDown` / `ArrowUp` / `Enter` / `Escape`).
- **Resource Usage & Savings Log (`resources.log`, `log_resource_stats`)**:
  - Added Rust command computing live process **RSS MB**, **L1 moka hit rate**, **Rust Proxy RAM & chunk hits**, **disk thumbnail cache MB**, **SQLite WAL size**, optional **JS Heap MB**, and **estimated network MB saved**, appended automatically to `~/Library/Application Support/com.ytrust.desktop/logs/resources.log` on startup and every 5 minutes.
  - Added live **Resource Usage & Savings Log** card with **Log Snapshot** button in **Settings → Interface & Storage**.

## [0.8.9] - 2026-12-25 — Fix Black Screen, PO-Token 403 Circuit Breaker & Seamless Auto-Switch

> All versions are now tracked strictly below `v1.0.0` (target stable milestone).

### Fixed
- **Black Screen on Launch / Sign-In (`src/App.tsx`, `src/components/ui/ErrorBoundary.tsx`)**:
  - Moved `filteredRecommendations = useMemo(...)` above the early onboarding `return` to fix the fatal React Rules-of-Hooks crash (`Rendered fewer hooks than expected`).
  - Added a top-level React `ErrorBoundary` in `src/main.tsx` so unexpected UI errors display a clean recovery screen with **Reload App** instead of a blank dark window.
- **Rust Proxy 403 Storm & Audio/Video Desync (`crates/yt-core/src/player/proxy.rs`, `VideoPlayerView.tsx`)**:
  - Root cause confirmed from live logs & Googlevideo probe: YouTube enforces server-side **PO-Token `HTTP 403`** past byte `1,048,575` on unauthenticated `ANDROID` / `IOS` adaptive audio (`itag 140` / `251`) and low-res video (`itag 160` / `134`), causing WKWebView to retry `403` endlessly (stalling & desyncing audio/video).
  - Added a **5-minute `HTTP 403` circuit breaker** (`blocked_chunks`) in `StreamProxy` to immediately stop hammering Googlevideo when a chunk is PO-Token blocked (`X-YT-Rust-PO-Token-Blocked: 1`).
  - Updated `VideoPlayerView` to **seamlessly auto-switch to `Premium Player` at the exact current timestamp** when direct Rust Proxy audio/video hits a PO-Token `403` error, with a clear dismissible notice (zero lag, synced audio, 1080p/4K).
- **Hover Video Preview 403 Fix (`src-tauri/src/commands/player.rs`)**:
  - Fixed `get_preview_stream_url` to skip `itag 160` (144p, frequently `403`-blocked) and prefer progressive MP4 → `480p` H.264 (`itag 135`) → `720p` H.264 (`itag 136`).

## [0.8.8] - 2026-12-24 — Clean Hover Preview, Topic Mute & Watch Recommendations

### Fixed & Performance
- **Spotless Control-Free Hover Video Preview (`VideoCard.tsx`, `get_preview_stream_url`)**:
  - Replaced YouTube `<iframe>` hover previews (which showed title bars, logo, share, and controls) with a pure native muted HTML5 `<video>` element streamed directly from the local Rust proxy (`controls={false}`, `loop`, `object-fit: cover`).
  - Removed the `Preview` pill and hide corner badges while previewing for a completely clean video preview.
- **Rust Proxy Lag & A/V Desync Fix (`crates/yt-core/src/player/proxy.rs`, `VideoPlayerView.tsx`)**:
  - Implemented **live TTFB streaming** on foreground cache misses (`resp.chunk().await` forwarded directly to WKWebView as packets arrive while caching into 128 MiB `moka` RAM cache).
  - Gated sequential lookahead prefetch (`LOOKAHEAD_CHUNKS = 2`) so tiny MP4 header probes (`< 64 KiB` at byte 0) never trigger wasted parallel downloads.
  - Defaulted **Rust Proxy** mode to muxed single-clock progressive MP4 (`720p Synced MP4` when available) for zero A/V desync out of the box, while keeping adaptive `1080p`/`4K` selectable.
  - Upgraded adaptive dual-stream sync with a **dual `waiting`/`canplay` barrier** on both `<video>` and `<audio>` plus a `requestAnimationFrame` hard-clock drift check (`> 120ms`, zero pitch-warping).

### Added
- **Don't Recommend This Topic (`MuteTopicModal.tsx`, `src/lib/topicFilter.ts`, SQLite schema v6)**:
  - Added `muted_topics` SQLite table with `add_muted_topic`, `remove_muted_topic`, and `list_muted_topics` IPC commands + unit test.
  - Added **Ban / Don't Recommend** button on every `VideoCard` and in the `VideoPlayerView` toolbar, with smart English + Indonesian topic suggestions and custom phrase entry.
  - Filters muted topics live across Home, Subscriptions, Channel, Search, and Watch Recommendations, with a **Muted Topics** manager in Settings.
- **Watch Page Recommendations (`get_video_recommendations`)**:
  - Added real YouTube `/youtubei/v1/next` related videos grid below the player description & comments drawer (with instant cached fallback, `No AI` + muted topic filtering, clean hover preview, Want to Watch, AI Flag, and Topic Mute).

## [0.8.7] - 2026-12-24 — Hover Preview, AI Flag Popup, Smooth Scrolling & Turbo Rust Proxy

### Added
- **AI Flag Confirmation Popup (`FlagAiModal.tsx`)**:
  - Clicking **Report AI / Not AI** or **Flag Channel AI** across Home, Subscriptions, Channel, History, Library, Search, or Player now opens a confirmation modal showing the video thumbnail, title, channel, and detected signals before applying.
  - Includes an optional **"Also flag channel as AI"** checkbox when flagging a video, plus `Escape` / `Enter` keyboard support.
- **Video Preview on Mouse Hover (`src/lib/hoverPreview.ts`, `VideoCard.tsx`)**:
  - Deliberate 550ms hover on desktop plays a muted, looping inline preview via `/embed/<id>?preview=1` with smooth fade-in and a `Preview` pill.
  - Global single-slot coordinator ensures only one preview runs at a time, automatically cancels on scroll for 120fps scrolling, and can be toggled in **Settings → Video preview on mouse hover**.
- **Pro Player Enhancements (`VideoPlayerView.tsx`)**:
  - Live **Rust Proxy Engine** telemetry popover (buffer seconds ahead, RAM cache hit rate, prefetched chunks, cached MB), quick speed pills (`0.75x`–`2x`), **`?` Keyboard Shortcuts** strip, and 1-click **Switch to Premium Player** error recovery.
  - Smooth floating **Back-to-Top** button and YouTube-style click-active-nav-to-scroll-top.

### Fixed & Performance
- **Turbo Rust Media Proxy (`crates/yt-core/src/player/proxy.rs`)**:
  - Upgraded from `Connection: close` per chunk to persistent **HTTP/1.1 Keep-Alive** + `TCP_NODELAY`, eliminating hundreds of TCP handshakes per video.
  - Dedicated pooled HTTP/2 upstream client (`pool_max_idle_per_host(32)`, adaptive HTTP/2 window, no gzip/brotli CPU waste on binary streams) so InnerTube API / AI batch scans never starve media streaming.
  - Added **96 MiB `moka` chunk cache** with exact sub-range slicing (`<0.2ms` repeat probes & seeks), **in-flight request coalescing**, and **3-chunk sequential background lookahead prefetching**.
  - Added `get_proxy_stats` IPC command exposing real-time hit rate, prefetched chunks, and RAM cache usage.
- **Player Progress Effect Lag Fix**: Stabilized `onReportProgress` via ref + `useCallback` so parent re-renders never tear down and recreate IFrame listeners or watch-history timers.
- **Drift-Free A/V Sync**: Gently nudges companion audio `playbackRate` (`±4%`) for minor jitter (`0.06s`–`0.35s`) instead of hard-seeking on every `timeupdate`.
- **Smooth Scrolling (`src/index.css`, `ScrollableBar.tsx`)**:
  - Added YouTube-style smooth scroll, momentum scrolling, sleek dark thin scrollbars, `content-visibility: auto` + `contain: layout style` on feed cards, and snappy instant horizontal wheel delta in `ScrollableBar`.

## [0.8.6] - 2026-12-24 — Want to Watch Video Tagging

### Added
- **Want to Watch SQLite Storage (`schema v5`)**: Added `want_to_watch` table (`set_want_to_watch`, `list_want_to_watch`, `list_want_to_watch_ids`) with unit tests and full metadata preservation.
- **Tauri IPC Commands**: `set_want_to_watch`, `get_want_to_watch`, and `get_want_to_watch_ids`.
- **1-Click Bookmark Tagging Everywhere**:
  - Bookmark toggle button & **`Saved`** corner badge on every `VideoCard` across Home, Subscriptions, Channel, Search, and Library.
  - **`Want to Watch` / `Saved`** button right inside the `VideoPlayerView` toolbar.
  - Dedicated **`Want to Watch (N)`** tab as the default view in **Library** alongside Watch Later (`WL`) and Liked Videos (`LL`).

## [0.8.5] - 2026-12-24 — Watch History Sync, Multi-Signal AI Engine + Self-Report & Switch Video Popup

### Fixed
- **Watch History Sync with `yt-rust` Watched Videos**:
  - Added real-time playback progress tracking inside **Premium Player (`iframe`)** mode via YouTube IFrame API `infoDelivery` (`currentTime`, `duration`, `playerState`), saving progress on play start, every 10s, on pause, on end, and on close/switch.
  - Updated `report_watch_progress` to persist full video metadata (`videos` table) so every watched video—including Search & deep-link plays—always renders in Watch History and User Stats.
  - Updated `get_watch_history` to **always merge** local `watch_progress` videos with YouTube's `FEhistory` (never dropping locally watched videos) and automatically refresh Watch History when navigating to the tab.
- **Upgraded AI-Generated Detection Engine (`crates/yt-core/src/ai_engine.rs`)**:
  - Multi-signal weighted scoring engine combining: (1) User self-report overrides (video & channel, highest priority), (2) Official YouTube `howThisWasMadeSectionViewModel` / *"Made with AI"* disclosures, (3) Automatic channel reputation learning (`>= 2` confirmed AI videos), and (4) Title/description/hashtag explicit AI-tool disclosures (ElevenLabs, Runway Gen-3/4, Kling AI, Sora, Veo 2/3, Midjourney, Suno, Udio, etc.).
  - SQLite **schema v4** migration adding `ai_score`, `ai_reasons`, `user_ai_report`, and `ai_channels`.
  - Added 1-click **Report AI / Not AI** buttons on every `VideoCard` and in the `VideoPlayerView` toolbar, plus **Flag Channel AI** and a **Flagged AI Channels** manager in Settings.

### Added
- **Switch Video Confirmation Popup (`SwitchVideoModal.tsx`)**:
  - Clicking a new video while another video is already playing shows a side-by-side popup comparing **Currently playing** vs **Selected video** with **`Keep Watching`**, **`Play New Video`**, and a **`Don't ask again`** option (also toggleable under Settings → Playback).

## [0.8.4] - 2026-12-24 — Fix AI-Generated Video Detection (`No AI` Filter)

### Fixed
- **Root Cause**: YouTube omits the *"Made with AI"* / *"Altered or synthetic content"* disclosure from feed/channel list JSON (`videoRenderer` / `lockupViewModel`) and only emits it inside `/youtubei/v1/next` under `howThisWasMadeSectionViewModel` (`"Sounds or visuals were altered or fully generated"`) and `"AI: Content was made with AI"`.
- Updated `detect_ai_generated` in `crates/yt-core/src/innertube/parser.rs` to match YouTube's exact `/youtubei/v1/next` disclosure markers (zero false positives verified against normal videos).
- Added SQLite **schema v3** migration (`ai_checked` column) so each video is checked against `/youtubei/v1/next` at most once ever and cached permanently.
- Added `check_videos_ai_batch` Tauri command scanning unchecked videos concurrently (max 8 parallel HTTP/2 requests) and returning cached SQLite flags in `<1ms`.
- Wired automatic background AI scanning across Home, Subscriptions, Channel, and Search so videos flagged *"Made with AI"* disappear automatically and increment the `No AI (N)` counter live.

## [0.8.3] - 2026-12-24 — Window Drag Fix, Settings, User Stats & AI Video Filter

### Fixed
- **Window Dragging on macOS**: Added `core:window:allow-start-dragging`, `core:window:allow-toggle-maximize`, and `core:window:allow-minimize` permissions to `src-tauri/capabilities/default.json` and wired explicit `getCurrentWindow().startDragging()` / `toggleMaximize()` handlers (`src/lib/windowDrag.ts`) on `TopBar`, `Sidebar`, and a dedicated macOS top drag strip.

### Added
- **Settings Page (`SettingsView.tsx`)**: Customize AI video filtering (`hideAiVideos`, `strictAiKeywords`), Shorts visibility, default Homepage mode, default Player engine (`Premium Player` / `Rust Proxy`), default playback speed, auto-resume, minimize-to-Mini-Player, sidebar collapse, cache/latency pill, clear cache, reset defaults, and sign out.
- **User Stats Page (`UserStatsView.tsx`)**: Complete YouTube & `yt-rust` analytics powered by SQLite WAL (`get_user_stats`) — total watch time, completed & in-progress videos, average completion %, AI-flagged video count, subscriptions breakdown, 7-day SVG activity bar chart, Top Watched Channels leaderboard, app launches, videos opened, L1 hit rate, SQLite DB size, and disk thumbnail cache size.
- **AI Video Filter (`detect_ai_generated`, `src/lib/aiFilter.ts`)**:
  - Schema v2 migration safely adding `is_ai_generated` to SQLite `videos`.
  - Detects YouTube's official *"Altered or synthetic content"* disclosure flags across both `videoRenderer` and `lockupViewModel`, plus optional strict title keyword filtering (`[AI]`, `AI generated`, `AI cover`, `Sora`, `Midjourney`, etc.).
  - Enabled by default with quick **`No AI (N)` / `Show AI`** toggle chips across Home, Subscriptions, Channel, and Search, plus an **`AI`** badge on `VideoCard` when shown.
- Added `User Stats` and `Settings` (`Cmd+,`) entries to Sidebar, Mobile Bottom Nav, `Cmd+K` Command Palette, and macOS AppKit `Go` menu.

## [0.8.2] - 2026-12-24 — Fix macOS Keychain Password Prompt & YouTube Error 153

### Fixed
- **Zero-Prompt Session Storage on macOS**:
  - Replaced legacy `login` keychain reads with `CachingSessionStore<FileSessionStore>` storing the Google session inside `app_data_dir/session.json` with owner-only `0600` Unix permissions (same security model as Chrome/Firefox/Safari cookie stores). Ad-hoc/unsigned macOS builds and new users no longer get macOS login keychain password prompts across rebuilds or launches.
  - Added in-memory caching inside `CachingSessionStore` so disk storage is read at most once per launch instead of on every IPC command.
  - Kept `KeyringSessionStore` exported in `yt-core` for Developer-ID signed releases.
- **YouTube Embed Error 153 (`Video player configuration error`)**:
  - Added an XSS-safe `/embed/<video_id>` HTML wrapper route to the local Rust HTTP server (`http://127.0.0.1:<port>/embed/<id>`) that serves YouTube's embed iframe with a valid `http://127.0.0.1:<port>/` `Referer` header and `origin` parameter instead of `tauri://localhost`, eliminating Error 153 in packaged macOS `.app` builds while preserving `postMessage` Mini-Player Play/Pause controls.
- **macOS Sidebar Polish**:
  - Marked `.sidebar-brand` as `flex-shrink: 0` with extra top padding under the macOS Overlay traffic lights so the first navigation item never clips.

## [0.8.1] - 2026-12-24 — macOS Native App Support

### Added
- **Native macOS Window Chrome, Vibrancy & Lifecycle**:
  - Enabled `titleBarStyle: "Overlay"`, `hiddenTitle`, `transparent`, and `macOSPrivateApi` with traffic-light safe-area spacing and `data-tauri-drag-region` headers.
  - Added native macOS `NSVisualEffectView` sidebar vibrancy (`window-vibrancy`, `NSVisualEffectMaterial::Sidebar`).
  - `Cmd+W` hides the main window to the Dock keeping playback alive, and clicking the Dock icon restores it (`RunEvent::Reopen`).
- **Native AppKit Menu Bar & Status Bar Tray** (`src-tauri/src/macos_native.rs`):
  - Full macOS menu bar (`yt-rust`, `Edit`, `View`, `Playback`, `Go` with `Cmd+1..4` & `Cmd+K`, and `Window`) plus Status Bar tray icon with Play/Pause, Show, and Quit actions.
- **macOS Now Playing & Hardware Media Keys** (`src-tauri/src/commands/media.rs`):
  - Integrated `souvlaki` (`MPNowPlayingInfoCenter` + `MPRemoteCommandCenter`) for MacBook media keys (`F7`/`F8`/`F9`), AirPods controls, Control Center, and Lock Screen metadata.
- **Standalone macOS Packaging & Deep Links**:
  - Generated Apple HIG squircle `src-tauri/icons/icon.icns` (`16x16`–`1024x1024`), added `src-tauri/Info.plist` (`LSMinimumSystemVersion 12.0`, `127.0.0.1` ATS exception, `ytrust://` URL scheme), and `src-tauri/Entitlements.plist`.
  - Added compile-time `build.rs` snapshot fallback for `get_code_stats` so standalone `/Applications/yt-rust.app` works outside the repo.
  - Handled `RunEvent::Opened` for `ytrust://watch?v=<id>` deep links.
- **Universal `.dmg` & CI/CD Signing**:
  - Configured styled `.dmg` layout in `tauri.conf.json` and updated `.github/workflows/release.yml` for `--target universal-apple-darwin` plus optional Apple Developer signing & notarization secrets.

## [0.8.0] - 2026-12-24 — UI/UX Audit & Fluid Multitasking Overhaul

### Added
- **UI/UX Audit (`ROADMAP.md`)**: Documented daily-driver UX friction findings and shipped the `v1.1.0` Fluid Multitasking milestone.
- **Persistent Player & Floating Mini-Player**:
  - Active video player stays mounted at a stable DOM slot across all page transitions so navigating to Home, Subscriptions, Search, Channels, History, Library, or Changelog automatically docks playback into a floating Mini-Player (`I` shortcut) with zero reload or pause.
  - Mini-Player bar with title/channel, Play/Pause (YouTube IFrame `postMessage` & Direct `<video>`), 1-click Picture-in-Picture, Expand, and Close controls.
- **Universal Picture-in-Picture (`P` shortcut)**:
  - Exposed 1-click PiP across both `Premium Player` and `Rust Proxy` modes (including WebKit `webkitSetPresentationMode("picture-in-picture")` fallback) from both the full player and Mini-Player.
- **Scrollable Navbars**:
  - Independent scrollable vertical Sidebar rail (`overscroll-behavior: contain`, sticky channel filter, active channel highlight) handling 995+ subscriptions cleanly at any window height.
  - Reusable horizontal `ScrollableBar` component (`src/components/ui/ScrollableBar.tsx`) with mouse-wheel horizontal translation and left/right chevron controls.
- **Mobile-Responsive Layout (`360px`+)**:
  - Lowered Tauri minimum window size to `360x480` (`src-tauri/tauri.conf.json`).
  - Added slide-over mobile Sidebar drawer, fixed `MobileBottomNav` (`src/components/layout/MobileBottomNav.tsx`), expandable mobile TopBar search, 1-column mobile cards, and compact horizontal Mini-Player docked above the bottom bar.
- **Automatic Infinite Scrolling**:
  - Added `load_more_subscriptions_feed` Tauri command and `continuation` pagination support to `search_youtube`.
  - Added `IntersectionObserver`-powered `InfiniteScrollSentinel` (`src/components/ui/InfiniteScrollSentinel.tsx`) across **Home**, **Subscriptions**, **Channel**, and **Search**.
- **Homepage Modes (`For You` / `Subscriptions` / `Selected Subscriptions`)**:
  - Segmented Homepage mode switcher persisted in `localStorage` (`For You`, `Subscriptions`, and `Selected`).
  - Scrollable multi-select subscribed-channel picker with instant search, pinning selected creators and interleaving their latest uploads round-robin into a custom curated homepage.

## [0.7.3] - 2026-12-24 — In-App Changelog Page

### Added
- `get_changelog` Tauri command embedding the root `CHANGELOG.md` at compile time (`include_str!`) so release notes never drift from the repo.
- Dedicated **Changelog** page (`ChangelogView.tsx`) accessible from the sidebar, `Cmd+K` Command Palette, and `AboutModal`.
- Live search filter across versions and release notes, `Current` badge highlighting the running app version, color-coded `Added` / `Fixed` / `Removed` section badges, and inline `` `code` `` / **bold** rendering.

## [0.7.2] - 2026-12-24 — Fix Playback 403s & Home/Subscriptions Feed Parsing

### Fixed
- **Video Playback**:
  - Defaulted `VideoPlayerView` to **Premium Player** (authenticated YouTube player reusing the user's logged-in `WKWebView` Premium cookies for instant `1080p Premium` / 4K playback, zero ads, and zero PO-Token/403 errors), with a 1-click toggle to **Rust Proxy** mode.
  - Updated `StreamProxy` to clamp oversized `Range: bytes=0-<EOF>` requests into 1 MiB chunks (`parse_range_header` + `content_length`) so Googlevideo stops returning `HTTP 403 Forbidden` on full-file ranges.
- **Home / Subscriptions / History Feeds**:
  - Added full `lockupViewModel` parser (`parse_lockup_view_model`) in `crates/yt-core/src/innertube/parser.rs` (including `thumbnailViewModel` `sources`, duration/LIVE badges, `startPercent` red watched bars, channel avatar/ID, view count, and published time).
  - Updated `history.rs` to also parse `lockupViewModel` items and increased recursive depth limit from `24` to `32`.
  - Added diagnostic key logging when Home or Subscriptions browse responses parse 0 videos.

## [0.7.1] - 2026-12-24 — Fix Video Playback on macOS WKWebView

### Fixed
- Switched `PlayerResolver` to a multi-client fallback chain (`ANDROID` `20.10.38` -> `IOS` `20.10.4` -> authenticated `WEB`) because YouTube's `WEB` client returned `UNPLAYABLE` or ciphered/blocked `360p`-only streams without adaptive video/audio URLs.
- Forwarded the exact matching client `User-Agent` through `StreamProxy`, normalized canonical response headers (`Content-Type`, `Content-Length`, `Content-Range`), added `flush()` and non-2xx upstream warning logs.
- Deduplicated adaptive tracks per `itag` (keeping original/default language) and prioritized H.264 (`avc1`) MP4 + AAC (`mp4a` `140`) for native hardware decoding in macOS `WKWebView`.
- Bumped player cache key to `v2:{video_id}` so stale `WEB`-only entries aren't reused.
- Added explicit `MediaError` display overlay and tighter audio/video sync (`waiting`/`playing`/`timeupdate`/`ratechange`) in `VideoPlayerView`.

## [0.7.0] - 2026-12-24 — Pre-1.0 Production Readiness, Search & Playlists

### Added
- **v0.5.0 Subscriptions & Channels**: `FEsubscriptions` feed, `/youtubei/v1/guide` sidebar channel list with live/new badges and filter input, Channel view (`Videos` / `Live` / `Shorts` / `Playlists` tabs), and Subscribe/Unsubscribe mutations.
- **v0.6.0 Watch History & Two-Way Sync**: Date-grouped `FEhistory` view with local SQLite fallback, per-channel `All / Unwatched / Continue Watching / Watched` filters, watched counter badge, manual Mark Watched/Unwatched toggle, and two-way `/api/stats/watchtime` heartbeat sync.
- **v0.7.0 Search, Library & Command Palette**: Live TopBar search with autocomplete, search filters, Watch Later (`WL`) & Liked Videos (`LL`) library, Like/Dislike mutations, lazy-loaded comments drawer, and global `Cmd+K` / `Ctrl+K` Command Palette.
- **v0.8.0 Speed & Prefetch**: Hover-to-Prefetch (180ms hover warms `/youtubei/v1/player` into L1 `moka`), disk LRU `ThumbnailCache` manager, and live telemetry metrics.
- **v0.9.0 Resilience & Updater**: GitHub Releases SemVer update checker in `AboutModal`, dynamic `ClientConfig` support, SQLite `meta` key/value storage, and offline detection banner with cached SQLite browsing.
- **v1.0.0 Release Infrastructure**: `.github/workflows/release.yml` CI/CD matrix (macOS, Ubuntu, Windows) running `npm run build`, `cargo test`, and `cargo clippy`, plus complete `README.md`.

## [0.4.0] - 2026-12-24 — Ultra-Fast Playback Engine & YouTube Premium Streams

### Added
- `crates/yt-core/src/player/`:
  - Authenticated `/youtubei/v1/player` resolver detecting `1080p Premium` enhanced bitrate (`itag` `616`/`356`/`721`), 4K VP9/AV1 adaptive video, Opus/AAC audio, progressive MP4, captions, and `playbackTracking` URLs.
  - Localhost HTTP Range streaming proxy (`127.0.0.1:<port>`) with pooled HTTP/2 `reqwest`, opaque token lookup, `206 Partial Content` range forwarding, CORS headers, and strict `*.googlevideo.com` SSRF allowlist.
- Tauri v2 player commands: `resolve_video_player`, `prefetch_video`, and `get_proxy_base_url`.
- React `VideoPlayerView` with quality selector (`1080p Premium` label), playback speed (`0.25x`–`4x`), captions, Theater mode, Fullscreen, native PiP, adaptive companion audio sync, and keyboard shortcuts (`Space`/`K`, `J`/`L`, `M`, `F`, `T`, `,`/`.`, `0`–`9`).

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
