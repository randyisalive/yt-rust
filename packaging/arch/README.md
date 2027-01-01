# Arch Linux Packaging (`yt-rust`)

Install `yt-rust` cleanly on Arch Linux (or Arch-based distros like CachyOS / EndeavourOS) using `makepkg`.

## Build & Install (Latest Tagged Release)

```bash
cd packaging/arch
makepkg -si
```

This installs:
- Binary: `/usr/bin/yt-rust`
- Desktop entry: `/usr/share/applications/yt-rust.desktop`
- Icons: `/usr/share/icons/hicolor/{32x32,128x128,256x256,512x512}/apps/yt-rust.png`

## Updating to a New Version

1. Update `pkgver` in `PKGBUILD` to match the new release tag (`vX.Y.Z`) and reset `pkgrel=1`.
2. Re-run `makepkg -si` inside `packaging/arch`.

If you modify `yt-rust.desktop`, refresh its checksum before building:

```bash
updpkgsums
```

## Optional Runtime Packages

- `libayatana-appindicator` — system tray icon support
- `gnome-keyring` or `kwallet` — Secret Service backend for OS keyring session storage
- `gst-plugins-good`, `gst-plugins-bad`, `gst-libav` — additional GStreamer codecs for WebKit media playback

## Uninstall

```bash
sudo pacman -R yt-rust
```
