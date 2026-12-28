# macOS Auto-Update Pipeline

`yt-rust` updates in-place from **GitHub Releases** using **Tauri v2's signed updater (`tauri-plugin-updater`)**.
After a one-time setup, you never have to run `npm run tauri build` locally again.

## One-Time Setup (5 minutes)

1. **Ensure the GitHub repository is public**
   Tauri's built-in updater downloads `https://github.com/randyisalive/yt-rust/releases/latest/download/latest.json` without authentication, so `randyisalive/yt-rust` must be public.

2. **Add the signing key to GitHub Actions Secrets**
   Your Ed25519 updater keypair lives at `~/.tauri/yt-rust.key` (private, kept off Git) and `~/.tauri/yt-rust.key.pub` (public, already baked into `src-tauri/tauri.conf.json`).

   Copy the **entire** contents of `~/.tauri/yt-rust.key`:
   ```bash
   cat ~/.tauri/yt-rust.key | pbcopy
   ```
   Then go to **GitHub → `randyisalive/yt-rust` → Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `TAURI_SIGNING_PRIVATE_KEY`
   - Value: paste the clipboard contents
   - *(Optional)* Add `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` only if you generated the key with a password (default generated key has no password).

   > Keep a backup of `~/.tauri/yt-rust.key`. If you lose it, previously installed builds will reject future update signatures.

3. **Install the updater-enabled build once**
   Copy the `.dmg` from [GitHub Releases](https://github.com/randyisalive/yt-rust/releases/latest) into `/Applications`.
   From that build onward, **every future version updates itself inside the app**.

## Shipping a New Version (Matches VPS `git pull main`)

Whenever you want to release a new version to both your VPS and your Mac app:

1. **Bump the version locally** (keeps `Cargo.toml`, `package.json`, `package-lock.json`, and `src-tauri/tauri.conf.json` in sync):
   ```bash
   npm run bump -- 0.8.15
   ```
2. **Commit and push `main`:**
   ```bash
   git add -A && git commit -m "chore(release): v0.8.15" && git push origin main
   ```
3. **Update your VPS as usual:**
   ```bash
   git pull origin main
   ```
   (and rebuild/restart Docker if needed).
4. **Wait for GitHub Actions to publish the macOS update:**
   `.github/workflows/release.yml` automatically checks version sync, detects that `v0.8.15` has not been tagged or released yet, compiles a **Universal macOS binary** (`arm64` + `x86_64`), builds & verifies the `.dmg` installer (`--bundles app,dmg` + post-publish `gh release upload` check), signs `.app.tar.gz` + `.sig`, generates `latest.json`, and publishes the GitHub Release.
   Normal pushes to `main` that do **not** bump the version skip the macOS release build automatically.
5. **Update the Mac app:**
   Open `/Applications/yt-rust.app` — it checks quietly ~8 seconds after launch, or click **macOS Menu Bar → `yt-rust` → Check for Updates…** (or **About yt-rust → Check for Updates**) → **Update & Restart**.

### Alternative Release Triggers

- **One-command bump + commit + tag + push:**
  ```bash
  npm run release -- 0.8.15
  ```
- **Manual rebuild from GitHub UI:**
  Go to **Actions → Release → Run workflow** (`workflow_dispatch`).

## How Updates Work Inside the App

- Release builds quietly check `https://github.com/randyisalive/yt-rust/releases/latest/download/latest.json` ~8 seconds after launch.
- When a newer version is published, a banner appears with **Notes** and **Update & Restart**.
- You can also trigger a check manually from **macOS Menu Bar → `yt-rust` → Check for Updates…**, **About yt-rust → Check for Updates**, or **Settings → Auto-Updater & GitHub Status**.
- Clicking **Update & Restart** downloads the signed archive, verifies its Ed25519 signature, replaces the `.app` bundle, and restarts automatically.

## Optional: Apple Notarization

To eliminate macOS Gatekeeper warnings on fresh `.dmg` installs, add these optional secrets to GitHub Actions (not required for in-app updates after initial install):
- `APPLE_CERTIFICATE`
- `APPLE_CERTIFICATE_PASSWORD`
- `APPLE_SIGNING_IDENTITY`
- `APPLE_ID`
- `APPLE_PASSWORD`
- `APPLE_TEAM_ID`
