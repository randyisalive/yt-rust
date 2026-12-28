#!/usr/bin/env bash
set -euo pipefail

# Syncs Semantic Version across Cargo.toml, src-tauri/tauri.conf.json, and package.json.
# Usage: ./scripts/bump-version.sh 0.2.0 [--tag]

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <semver> [--tag]"
  echo "Example: $0 0.2.0 --tag"
  exit 1
fi

NEW_VERSION="${1#v}"
CREATE_TAG="${2:-}"

if [[ ! "$NEW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "Error: '$NEW_VERSION' is not a valid SemVer string (expected X.Y.Z or X.Y.Z-prerelease)."
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Bumping yt-rust version to $NEW_VERSION..."

# 1. Update workspace Cargo.toml
perl -i -pe "s/^(version\s*=\s*\")[^\"]+(\")/\${1}${NEW_VERSION}\${2}/" "$ROOT_DIR/Cargo.toml"

# 2. Update src-tauri/tauri.conf.json, package.json, and package-lock.json using Node for safe JSON editing
LOCK_UPDATED="$(node -e '
const fs = require("fs");
const [version, tauriPath, pkgPath, lockPath] = process.argv.slice(1);
for (const filePath of [tauriPath, pkgPath]) {
  const raw = fs.readFileSync(filePath, "utf8");
  const data = JSON.parse(raw);
  data.version = version;
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}
if (fs.existsSync(lockPath)) {
  const raw = fs.readFileSync(lockPath, "utf8");
  const lock = JSON.parse(raw);
  lock.version = version;
  if (lock.packages && lock.packages[""]) {
    lock.packages[""].version = version;
  }
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n", "utf8");
  console.log("yes");
}
' "$NEW_VERSION" "$ROOT_DIR/src-tauri/tauri.conf.json" "$ROOT_DIR/package.json" "$ROOT_DIR/package-lock.json")"

echo "Updated:"
echo "  - Cargo.toml"
echo "  - src-tauri/tauri.conf.json"
echo "  - package.json"
if [[ "$LOCK_UPDATED" == "yes" ]]; then
  echo "  - package-lock.json"
fi

if [[ "$CREATE_TAG" == "--tag" ]]; then
  git -C "$ROOT_DIR" tag -a "v$NEW_VERSION" -m "Release v$NEW_VERSION"
  echo "Created annotated git tag: v$NEW_VERSION"
fi
