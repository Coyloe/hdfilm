<div align="center">

<img src="assets/readme/banner.svg" alt="HDFilm Desktop" width="100%">

<br>

[![Latest release](https://img.shields.io/github/v/release/Coyloe/hdfilm?style=flat-square&color=ff7a00&labelColor=161412&label=release)](../../releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Coyloe/hdfilm/total?style=flat-square&color=ff7a00&labelColor=161412)](../../releases)
![Platform](https://img.shields.io/badge/Windows-10%20%7C%2011-ff7a00?style=flat-square&labelColor=161412)
![Built with Rust](https://img.shields.io/badge/built%20with-Rust-ff7a00?style=flat-square&labelColor=161412)

### [⬇ Download hdfilm.exe](../../releases/latest/download/hdfilm.exe)

No installer. Download and run.

[Features](#features) · [Upscaler](#upscaler) · [Shortcuts](#shortcuts) · [Install](#install) · [For developers](#for-developers)

</div>

<br>

HDFilm Desktop opens HDFilmCehennemi in its own lightweight window, removes the ads, adds real picture and sound controls, and plays your local film library. The app's interface is in Turkish; button names below appear as they do in the app.

<div align="center">

<img src="assets/readme/library.png" alt="Library view with a poster grid" width="100%">

<sub>The library view, shown with made-up demo titles.</sub>

</div>

## Features

<table>
<tr>
<td width="50%" valign="top">

### 🎬 Watching
- Ads, popups and trackers blocked, no blank gaps left
- Picks the source with several qualities automatically
- Next episode appears in the last 10 seconds
- Always-on-top mini player
- Recently watched sidebar with progress and new-episode labels

</td>
<td width="50%" valign="top">

### 🎛️ Picture and sound
- Six upscaler presets, including NVIDIA RTX AI
- Fake HDR, brightness, contrast, saturation
- Volume boost up to 400% with a sound leveller
- Playback speed from 50% to 300%
- Data saver modes and a live data meter

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 📚 Library
- Poster grid of your own films and series
- Updates itself when files change
- Built-in player with resume, subtitles and audio tracks
- Search, watched marks, progress bars
- Posters stay available offline

</td>
<td width="50%" valign="top">

### 📥 Downloads
- The site's download page inside the app
- Runs in the background while you watch
- Progress and cancel button in settings
- Saves straight into your Library folder
- Bundled StreamDownloader for the playing video

</td>
</tr>
</table>

<table>
<tr>
<td width="62%" valign="middle">

### Everything in one panel

Press **F2** to open settings. Downloads, quality, upscaler, picture and sound live in one place, and changes apply while the film plays.

The window has its own dark title bar with Windows 11 snap, a splash screen with no white flash, and a one-click **Güncelle** (update) button when a new release is out.

</td>
<td width="38%">

<img src="assets/readme/settings.png" alt="Settings panel with a running download and its cancel button" width="100%">

</td>
</tr>
</table>

## Upscaler

Neither upscaler changes the film's colours, saturation or contrast.

| Preset | What it does |
|---|---|
| **Film** | Natural sharpness, keeps film grain |
| **Aksiyon** (Action) | Crisper detail in fast scenes |
| **Dizi** (Series) | Cleans up streaming compression artefacts |
| **Animasyon** (Animation) | Cleans flat colour areas, sharpens line art |
| **Eski film** (Old film) | Strong noise reduction for low-quality sources |
| **AI (NVIDIA RTX)** | RTX Video Super Resolution. Needs an RTX card and the setting turned on in the NVIDIA App. Picture settings are not applied in this mode |

The classic presets use Catmull-Rom scaling with CAS-style sharpening and adjust to the playing resolution.

## Shortcuts

| Key | Action |
|---|---|
| <kbd>F2</kbd> | Open or close settings |
| <kbd>F11</kbd> | Fullscreen |
| <kbd>F5</kbd> | Reload the page |
| <kbd>Space</kbd> <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | Library player: pause, seek 10 s, volume |
| <kbd>F</kbd> <kbd>M</kbd> <kbd>Esc</kbd> | Library player: fullscreen, mute, back |

## Install

1. Download [`hdfilm.exe`](../../releases/latest/download/hdfilm.exe).
2. Run it.

Needs Windows 10 or 11 with the Microsoft Edge WebView2 Runtime (included in Windows 11).

**Optional:** the **Videoyu indir** (download video) title bar button opens the bundled StreamDownloader, which saves to your Downloads folder and needs yt-dlp and ffmpeg:

```powershell
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg
```

## For developers

<details>
<summary><b>Build from source</b></summary>

<br>

```powershell
git clone https://github.com/Coyloe/hdfilm.git
cd hdfilm
cargo build --release
```

Output: `target\release\hdfilm.exe`

</details>

<details>
<summary><b>Code layout</b></summary>

<br>

| File | Contents |
|---|---|
| `src/main.rs` | Window, WebView2, blocking, fullscreen, settings |
| `src/inject.js`, `src/panel.css` | Settings panel, sound processing, quality and data meter |
| `src/upscale.js` | Classic upscaler (WebGL) |
| `src/ads.js` | Betting and casino ad filter |
| `src/history.js`, `src/posters.js` | Recently watched list, poster cache |
| `src/watch.js` | Auto next episode, mini player |
| `src/titlebar.rs`, `src/titlebar.html`, `src/libview.js` | Title bar and Library view |
| `src/player.js`, `src/stream.rs` | Library player and local video streaming |
| `src/library.rs`, `src/names.rs`, `src/covers.rs` | Library database, file name parsing, posters |
| `src/download.rs`, `src/download.js` | Download panel |
| `src/grab.rs`, `downloader/` | "Videoyu indir" button and the bundled StreamDownloader (C#) |
| `src/splash.rs` | Splash screen |

</details>

<details>
<summary><b>Where data is stored</b></summary>

<br>

- `%APPDATA%\hdfilm`: settings, watch history (with a backup), library database and posters
- `%LOCALAPPDATA%\hdfilm`: browser data and the unpacked StreamDownloader

</details>

## Good to know

- Upscaling and sound processing work only when the video server allows the player to access the video; otherwise they switch off and the video plays normally.
- Slow starts usually come from the site's video servers. Press ↻ to reload.

<div align="center">
<br>
<sub>Unofficial project with no connection to the site.</sub>
</div>
