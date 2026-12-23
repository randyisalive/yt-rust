# Changelog

All notable changes to `yt-rust` are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
