[![Mepluh](assets/banner.svg)](https://github.com/fr1zs/mepluh)

<p align="center"><b>A fix for Mepluh, a mod for Medal</b></p>

<p align="center">
  <a href="#features">Features</a> · <a href="#one-command-install">Install</a> · <a href="#plugins">Plugins</a> · <a href="#themes">Themes</a>
</p>

---

![Mepluh settings inside Medal](assets/screenshot.png)

## Features

- 🚫 **No ads.** Every ad slot, sponsored card and promo campaign removed.
- 🕵️ **No telemetry.** Analytics, session replay and crash reporting are blocked.
- ⚙️ **Native settings.** Mepluh lives inside Medal's own settings, built with Medal's own components.
- 🔄 **One-click updates.** Check for updates and patch Medal straight from the Mepluh settings tab.
- 🎨 **Themes & Custom Accent.** OLED, Catppuccin, AMD Red, Transparency, your own `.css` files or any theme URL, plus a native Custom Accent Color picker applied live (including in-game overlay).
- 🫧 **Window Effects.** Live-configurable Acrylic, Mica, and Tabbed Mica backdrops with mouse-reactive outlines and transparency presets (zero restart required).
- ✏️ **Custom CSS.** A built-in Monaco editor with autocomplete and live preview.
- 💾 **Settings Backup & Restore.** Export and import all plugin settings, hotkeys, themes, custom accent color, and Custom CSS in a single JSON file.
- ⌨️ **Custom Hotkeys.** Rebind shortcuts for seeking, playback speed, frame stepping, frame screenshots, file copying, and fullscreen.
- 📐 **Compact Library.** Fit more clips on screen with adjustable card density, tighter spacing, full-width grid, and thumbnail-only mode.
- ⏩ **Arrow seeking.** Scrub through clips and switch between media using customizable arrow keys.
- 🔍 **Screenshot fixes.** Zoom and pan into screenshots, window or full-screen expand, Copy in the share dropdown, and Escape/click-outside to exit.
- 🔎 **Video fixes.** Zoom and pan, window-only fullscreen, playback speed & frame stepping, quick PNG frame screenshots, and Copy Link / Copy File in the share dropdown.
- 🎬 **Start on clips.** Launch straight into your clips library on startup instead of the home feed.
- 🖥️ **Desktop game detection.** Categorizes Screen Recording clips under the running game, if any.
- 🗂️ **Clip categorizer.** Batch-categorize old Screen Recording clips into their game folders.
- 📂 **Keep edits in game folder.** Keeps edited clips inside the game folder instead of the Edits folder.
- 🔌 **Clips Only.** Strip away social feeds and online clutter.
- 📴 **Offline playback.** Watch local clips and screenshots smoothly without an internet connection.
- 🎮 **Discord Rich Presence.** Broadcast your Medal activity directly to your Discord profile.
- 🔊 **Unlocked sound alerts.** Access restricted sound alerts right out of the box.

## One Command Install

*Requires Windows (PowerShell) and Medal. ([Bun](https://bun.sh) is installed automatically if missing)*   
  
**Run this command in a non-admin Powershell window:**

```sh
irm https://raw.githubusercontent.com/fr1zs/mepluh/main/install.ps1 | iex

```

**When Medal updates, Mepluh gets reinjected automatically. If not, just run the same command again in powershell after it updates.**


Open Medal's settings and look for the **Mepluh** section.

Mepluh has a built in updater, so when it updates all you have to do is press a button and it should be good to go!

To remove Mepluh, run `bun run uninject`

## Plugins (21)

| Plugin | What it does |
| --- | --- |
| NoAds | Removes every ad slot and blocks Medal's ad session. |
| NoPromotions | Removes sponsored cards, promo announcements and campaign banners. |
| NoTelemetry | Blocks Amplitude, session replay, Sentry (`sentry.io` & `sentry.medal.tv`) and LaunchDarkly uploads. |
| WindowEffects | Live-configurable Acrylic, Mica, and Tabbed Mica backdrops, blur, tint, transparency (including Off for OLED), and mouse-reactive outlines. |
| CompactLibrary | Fits more clips on screen in your Library with smaller cards, tighter spacing, full-width layout, and optional thumbnail-only mode. |
| CustomCSS | Applies `%APPDATA%\Mepluh\custom.css` live. |
| FeatureFlags | Overrides Medal's feature flags. |
| DevTools | Opens DevTools with F12 or Ctrl+Shift+I. |
| ArrowSeek | Seeks forward and backward in clips and switches between media with customizable hotkeys. |
| ScreenshotFixes | Zoom and pan on screenshots, window or whole-screen fullscreen, Escape/click-outside exit, custom hotkeys, and Copy in the share dropdown. |
| VideoFixes | Zoom and pan, window fullscreen, playback speed & frame stepping, quick PNG frame screenshots, custom hotkeys, Escape/click-outside exit, and Copy Link / Copy File in the share dropdown. |
| StartOnClips | Opens directly to your clips library on launch and prevents home-page redirects. |
| DesktopGameDetect | Categorizes Screen Recording clips under the running game whenever Medal detects a game alongside desktop capture. |
| KeepEditsInGameFolder | Saves trimmed and edited clips in the original clip's game folder instead of moving them to the Edits folder. |
| HideOnlineFeatures | Hides social, feed, and online-only tabs for a local-first experience with per-element toggles. |
| OfflinePlayback | Plays local clips and screenshots without requiring an active internet connection. |
| NoAutoUpdate | Prevents Medal from automatically downloading and installing updates. |
| AutoReinject | Automatically re-injects Mepluh whenever Medal updates (including silent background and restart updates). |
| RichPresence | Displays your current Medal activity on Discord Rich Presence. |
| Settings | Integrates Mepluh's configuration tab, per-plugin settings popups, and Settings Backup & Restore natively into Medal's settings. |
| UnlockSoundAlerts | Unlocks restricted sound alerts and audio effects. |

## Themes

Drop any `.css` file into `%APPDATA%\Mepluh\themes` and enable it under **Mepluh → Themes**. Online themes work too: just paste a link. Use **Custom Accent Color** in Quick Actions to override the accent color on any theme live (including the in-game overlay).

Built in: **OLED**, **Transparency**, **AMD Red** and **Catppuccin** (Latte, Macchiato, Mocha).

## ORIGINAL PROJECT
https://github.com/prettylittlelies/mepluh