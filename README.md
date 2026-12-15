# Abyssal Gravity

Modular, non-invasive **Deep Ocean Bioluminescent Theme & Interactive Overlay Engine** for **Google Antigravity Desktop App (v2.x)** on **Windows** and **Linux**.

## Preview

<table>
  <tr>
    <th width="50%">Cyan Bioluminescence</th>
    <th width="50%">Cobalt Deep</th>
  </tr>
  <tr>
    <td><img src="assets/preview-1.png" width="100%"></td>
    <td><img src="assets/preview-2.png" width="100%"></td>
  </tr>
  <tr>
    <th>Teal Abyss</th>
    <th>Violet Dusk (Plus Mascot)</th>
  </tr>
  <tr>
    <td><img src="assets/preview-3.png" width="100%"></td>
    <td><img src="assets/preview-4.png" width="100%"></td>
  </tr>
</table>


- Does **not** patch or modify `app.asar`.
- Uses local Chrome DevTools Protocol (`127.0.0.1`) with live hot-reload for `custom.css`, `config.json`, and `theme-runtime.js`.
- All theme files are safely persisted under `~/.gemini/antigravity/ocean-theme/` (Linux) or `%USERPROFILE%\.gemini\antigravity\ocean-theme\` (Windows), surviving application updates.

## Key Features

- **Deep Abyssal Palette & Bioluminescent Glow:** Underwater volumetric light rays, glowing center `'A'` logo, frosted quick-prompt suggestion pills, and single-frame dark-glass popovers.
- **Wave-Flowing Sidebar Divider & Composer Shimmer:** GPU-composited vertical flowing wave glow along the left sidebar divider and subtle top-rim shimmer on the chat composer (configurable speed & toggle).
- **Ambient & Cursor Jellyfish Engine:** Host-mounted ambient jellyfish canvas (clipped strictly to the center workspace and auto-dimmed during active conversations) + 3-mode cursor (`Custom Cursor`, `Follower`, `Off`) with fading bubble trail.
- **macOS Traffic-Light Window Controls:** Left-side red, yellow, and green macOS traffic-light buttons mounted beside the `Antigravity` titlebar menu with hover symbols (`×`, `−`, `+`).
- **Optional Custom Mascot Overlay:** Supports PNG, WebP, GIF, JPEG, and AVIF (up to 25 MB, with automatic transparent canvas optimization for large static PNGs while preserving animated GIFs) plus decimal-precision editable `X% / Y%` custom offsets.

## Files

- `custom.css`: Deep abyssal palette, Antigravity 2.x design token overrides (`!important`), wave-flowing divider, composer shimmer, macOS traffic lights, and dark-glass settings panel.
- `theme-runtime.js`: Interactive canvas engine, dynamic layout/DOM tracker, mascot optimizer, and bottom-right floating **Theme Settings** panel.
- `config.json`: Persistent user preferences.
- `assets/`: Optional user-uploaded custom mascot images.
- `cdp-daemon.mjs`: Lightweight cross-platform background watcher & CDP hot-reload injector.
- `install.mjs` / `uninstall.mjs`: Cross-platform install and clean uninstall scripts.

## Commands (Windows & Linux)

Install (or update):
```bash
node install.mjs
```

Run a one-shot injection without starting the background daemon:
```bash
node cdp-daemon.mjs --once
```

Uninstall cleanly (removes DOM/CSS injection, stops background watcher, removes autostart & launcher flags):
```bash
node uninstall.mjs
```

Uninstall and delete `~/.gemini/antigravity/ocean-theme/` completely:
```bash
node uninstall.mjs --purge
```
