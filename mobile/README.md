# yt-rust Mobile Companion (React Native / Expo SDK 58)

Native iOS & Android companion app for `yt-rust` that connects directly to your self-hosted `yt-server` (over Tailscale or local Wi-Fi, e.g. `http://100.119.160.66:3010`).

## Features

- **Server Onboarding**: Enter & verify your `yt-server` address once (saved locally via `AsyncStorage`). Supports HTTP over LAN/Tailscale out of the box.
- **Full Account Parity**: Create/switch **Local Accounts** or connect **Google Accounts** (via cookie import) directly from the app.
- **Persistent Full ↔ Mini-Player**: Single `WebView` mounted across Full and Mini states so playback never reloads. Back automatically docks to Mini-Player with `40×40` touch-friendly Play/Pause & Close buttons.
- **Sticky Player + Scrollable Action Badges**: Pin the 16:9 player while scrolling through metadata, horizontal action badges (`Like`, `Dislike`, `Comments`, `Want to Watch`, `Report AI`, `Don't Recommend`, `Flag Channel AI`), collapsible description, Comments, and Recommendations.
- **Feeds & Channels**: `For You`, `Subscriptions`, and `Selected` channel feeds with pull-to-refresh, infinite scroll, AI & Shorts filters, and a searchable full Subscriptions modal.
- **Watch History, Library & Search**: Date-grouped history with resume sync, `Want to Watch` / `Watch Later` / `Liked Videos`, autocomplete search with history & filters.
- **Stats & Settings**: Live server bandwidth chart (24h), 7-day activity bars, top channels, AI filter toggles, muted topics manager, and cache reset.

## Quickstart

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with **Expo Go** on your iPhone or Android device, then enter your `yt-server` URL (e.g. `http://100.119.160.66:3010`).

## Typecheck

```bash
cd mobile
npm run typecheck
```
