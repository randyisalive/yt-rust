# yt-rust

A blazingly fast desktop YouTube client built with **Rust** (`crates/yt-core`), **Tauri v2**, and **React 19 + TypeScript**.

## Highlights

- **1-Click Google Onboarding** — Sign in once inside an isolated native WebView window. Session credentials stay encrypted in your OS Keychain (`keyring`), never exposed to React, with zero Google Cloud API keys required.
- **YouTube Premium Support** — Automatic Premium entitlement detection, ad-free streams, and `1080p Premium` enhanced bitrate labels via authenticated `/youtubei/v1/player`.
- **Two-Tier In-Process Cache (No Redis)** — L1 async `moka` memory cache + L2 SQLite **WAL mode** database for instant cold starts and Stale-While-Revalidate feeds.
- **Localhost Rust Range Proxy** — Pooled HTTP/2 streaming on `127.0.0.1:<port>` with strict `*.googlevideo.com` allowlist and `206 Partial Content` range seeking.
- **Subscriptions & Channels** — Chronological `FEsubscriptions` feed, filterable sidebar channel list with live/new dots, channel tabs (`Videos`, `Live`, `Shorts`, `Playlists`), and Subscribe/Unsubscribe mutations.
- **Watch History & Per-Channel Watched State** — Date-grouped `FEhistory`, local search, red progress bars everywhere, per-channel `All / Unwatched / Continue Watching / Watched` filters, manual Mark Watched/Unwatched, and two-way `/api/stats/watchtime` sync back to Google.
- **Search, Library & Command Palette** — Autocomplete search, Watch Later (`WL`), Liked Videos (`LL`), Like/Dislike, lazy-loaded comments, Hover-to-Prefetch, and global `Cmd+K` / `Ctrl+K` Command Palette.
- **SemVer Build Tracking** — Single source of truth synced via `./scripts/bump-version.sh`, embedded into the binary by `src-tauri/build.rs`, and displayed in the sidebar footer and About dialog.

## Quickstart

```bash
# Install frontend dependencies
npm install

# Run in development (with native macOS/Windows/Linux Tauri shell)
npm run tauri dev

# Build production frontend & run Rust checks
npm run build
cargo test -p yt-core
cargo clippy --workspace --all-targets
```

> On macOS with Homebrew `rustup`, add `/opt/homebrew/opt/rustup/bin` to your `PATH` before running `cargo` or `npm run tauri dev`.

## Arch Linux Installation (`packaging/arch/`)

Install `yt-rust` as a native package on Arch Linux (or Arch-based distros like CachyOS / EndeavourOS) using `makepkg`:

```bash
cd packaging/arch
makepkg -si
```

See [packaging/arch/README.md](./packaging/arch/README.md) for installed paths, updates, optional dependencies (tray icon, Secret Service keyring, GStreamer codecs), and uninstalling.

## Docker Compose Deployment (Self-Hosted Server)

Deploy `yt-rust` as a lightweight headless Rust + React web server (`crates/yt-server`) with built-in bandwidth monitoring and multi-account support:

```bash
# Build and start on http://localhost:3010 (override with YT_PORT=8080)
docker compose up -d --build

# Check health & live bandwidth / resource logs
curl http://localhost:3010/api/health
tail -f logs/bandwidth.log logs/resources.log
```

- Data (SQLite WAL DB, thumbnail cache, `0600` multi-account `sessions.json`) persists in the `yt_rust_data` Docker volume (`/data`).
- Logs (`yt-rust-server.log`, `bandwidth.log`, `resources.log`) are mounted to `./logs`.
- In browser/server mode, click **Sign in** (or **Add another account** in the TopBar account switcher) to import a YouTube `Cookie` header from your browser DevTools.
- Open **User & Server Stats** to view live throughput, session/today/all-time egress & upstream RX, category breakdown, and the 24-hour bandwidth chart.

## React Native Companion App (`mobile/`)

Connect from iOS or Android using the Expo companion app wired directly to your `yt-server`:

```bash
cd mobile
npm install
npx expo start
```

See [mobile/README.md](./mobile/README.md) for details.

## Versioning

Bump all manifests (`Cargo.toml`, `src-tauri/tauri.conf.json`, `package.json`) and create an annotated Git tag:

```bash
./scripts/bump-version.sh 1.0.1 --tag
```

Track progress in [ROADMAP.md](./ROADMAP.md) and release notes in [CHANGELOG.md](./CHANGELOG.md).
