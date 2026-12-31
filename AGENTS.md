# AGENT.md

Project rules for AI agents working in `yt-rust`.

## Dev Mode Changes
- Whenever making changes during development, clearly show:
  1. **What changed** (concise summary grouped by behavior/area with clickable file paths).
  2. **How to check the changes** (exact verification commands run—e.g. `cargo test -p yt-core`, `cargo check --workspace`, `npm run typecheck`, `npm run build`—plus manual steps to test the affected feature in the running app when relevant).

## Pushing & Version Changes
- Always update `CHANGELOG.md` with a summary of what changed whenever pushing a release or changing the version.
- Follow the existing [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format (`## [X.Y.Z] - YYYY-MM-DD — Title`, grouped under `### Added`, `### Changed`, `### Fixed`, `### Removed`).
- Commit the `CHANGELOG.md` entry before running `scripts/release.sh` (the script enforces a matching `## [X.Y.Z]` heading before bumping versions and tagging).
- Use valid SemVer without leading zeros (e.g. `0.9.1`, not `0.9.01`).
