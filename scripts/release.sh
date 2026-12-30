#!/usr/bin/env bash
set -euo pipefail

# One-command macOS release helper for yt-rust.
# Usage: npm run release -- 0.8.13
# Bumps version across package.json, Cargo.toml, and src-tauri/tauri.conf.json,
# commits, tags v0.8.13, and pushes so GitHub Actions builds, signs, and publishes
# the macOS auto-update bundle + latest.json automatically.

VERSION="${1:-}"
if [ -z "$VERSION" ]; then
  echo "Usage: npm run release -- <semver>  (example: npm run release -- 0.8.13)"
  exit 1
fi

VERSION="${VERSION#v}"
if ! echo "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "Error: '$VERSION' is not a valid semver (expected X.Y.Z)."
  exit 1
fi

TAG="v${VERSION}"

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Error: working tree has uncommitted tracked changes. Commit or stash them first."
  exit 1
fi

if git rev-parse "$TAG" >/dev/null 2>&1; then
  echo "Error: tag $TAG already exists."
  exit 1
fi

ESCAPED_VERSION="${VERSION//./\\.}"
if [ ! -f CHANGELOG.md ] || ! grep -qE "^## \[${ESCAPED_VERSION}\]( |$)" CHANGELOG.md; then
  echo "Error: CHANGELOG.md is missing an entry for [${VERSION}]."
  echo "Add a '## [${VERSION}] - YYYY-MM-DD' section to CHANGELOG.md and commit it before releasing."
  exit 1
fi

echo "Bumping yt-rust to ${TAG}..."

node -e '
const fs = require("fs");
const ver = process.argv[1];

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
pkg.version = ver;
fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");

const tauri = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8"));
tauri.version = ver;
fs.writeFileSync("src-tauri/tauri.conf.json", JSON.stringify(tauri, null, 2) + "\n");

let cargo = fs.readFileSync("Cargo.toml", "utf8");
const next = cargo.replace(/^version = "[^"]+"/m, `version = "${ver}"`);
if (next === cargo) throw new Error("Failed to update version in Cargo.toml");
fs.writeFileSync("Cargo.toml", next);
' "$VERSION"

if [ -f package-lock.json ]; then
  node -e '
  const fs = require("fs");
  const ver = process.argv[1];
  const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
  lock.version = ver;
  if (lock.packages && lock.packages[""]) lock.packages[""].version = ver;
  fs.writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
  ' "$VERSION"
fi

echo "Updating Cargo.lock..."
cargo check -p yt-rust >/dev/null

FILES=(package.json Cargo.toml src-tauri/tauri.conf.json)
if [ -f package-lock.json ] && git ls-files --error-unmatch package-lock.json >/dev/null 2>&1; then
  FILES+=(package-lock.json)
fi
if [ -f Cargo.lock ] && git ls-files --error-unmatch Cargo.lock >/dev/null 2>&1; then
  FILES+=(Cargo.lock)
fi

git add "${FILES[@]}"
git commit -m "chore(release): ${TAG}"
git tag -a "$TAG" -m "yt-rust ${TAG}"
git push origin HEAD "$TAG"

echo ""
echo "Done! Pushed ${TAG} to GitHub."
echo "Track the build here: https://github.com/randyisalive/yt-rust/actions"
echo "Once finished, open yt-rust -> Check for Updates (or restart the app)."
