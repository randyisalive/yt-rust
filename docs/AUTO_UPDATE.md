# macOS Auto-Update Pipeline

`yt-rust` now updates in-place from **GitHub Releases** using **Tauri v2's signed updater (`tauri-plugin-updater`)**.
After a one-time setup, you never have to run `npm run tauri build` locally again.

## One-Time Setup (5 minutes)

1. **Add the signing key to GitHub Actions Secrets**
   Your Ed25519 updater keypair was generated at `~/.tauri/yt-rust.key` (private, kept off Git) and `~/.tauri/yt-rust.key.pub` (public, already baked into `src-tauri/tauri.conf.json`).

   Copy the **entire** contents of `~/.tauri/yt-rust.key`:
   ```bash
   cat ~/.tauri/yt-rust.key | pbcopy
   ```
   Then go to **GitHub → `randyisalive/yt-rust` → Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `TAURI_SIGNING_PRIVATE_KEY`
   - Value: paste the clipboard contents
   - *(Optional)* Add `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` only if you generated the key with a password (default generated key has no password).

   > Keep a backup of `~/.tauri/yt-rust.key`. If you lose it, previously installed builds will reject future update signatures.

2. **Install the updater-enabled build once**
   Push the current commits and cut the first release (`npm run release -- 0.8.13`), wait for GitHub Actions to finish, and download the `.dmg` from [GitHub Releases](https://github.com/randyisalive/yt-rust/releases/latest) into `/Applications`.
   From that build onward, **every future version updates itself inside the app**.

## Shipping a New Version

Whenever you want a new macOS build:

```bash
npm run release -- 0.8.14
```

This script:
1. Bumps `package.json`, `package-lock.json`, `Cargo.toml`, `Cargo.lock`, and `src-tauri/tauri.conf.json`.
2. Commits `chore(release): v0.8.14` and creates tag `v0.8.14`.
3. Pushes `main` and `v0.8.14` to GitHub.
4. GitHub Actions (`.github/workflows/release.yml`) verifies the build, compiles a **Universal macOS binary** (`arm64` + `x86_64`), signs the updater tarball (`.app.tar.gz` + `.sig`), generates `latest.json`, and publishes a GitHub Release automatically.

You can also trigger a release from the GitHub Actions UI using **Run workflow** (`workflow_dispatch`).

## How Updates Work Inside the App

- Release builds quietly check `https://github.com/randyisalive/yt-rust/releases/latest/download/latest.json` ~8 seconds after launch.
- When a newer version is published, a green banner appears with **Notes** and **Update & Restart**.
- You can also trigger a check manually from **macOS Menu Bar → `yt-rust` → Check for Updates…** or **About yt-rust → Check for Updates**.
- Clicking **Update & Restart** downloads the signed archive, verifies its Ed25519 signature, replaces the `.app` bundle, and restarts automatically.

## Optional: Apple Notarization

To eliminate macOS Gatekeeper warnings on fresh `.dmg` installs, add these optional secrets to GitHub Actions (not required for in-app updates after initial install):
- `APPLE_CERTIFICATE`
- `APPLE_CERTIFICATE_PASSWORD`
- `APPLE_SIGNING_IDENTITY`
- `APPLE_ID`
- `APPLE_PASSWORD`
- `APPLE_TEAM_ID`
