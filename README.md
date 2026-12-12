# HDFilm Desktop

A lightweight Windows desktop app, written in Rust, that opens HDFilmCehennemi in its own window. It removes ads, adds picture and sound controls, and plays your local film library.

<img src="assets/splash.png" width="160" alt="HDFilm logo">

The app's interface is in Turkish. Button names below are shown as they appear in the app.

## Features

### Watching
- **Small and fast:** Uses the WebView2 engine built into Windows instead of bundling a browser. Single window: launching again brings the open one to the front.
- **Ad and tracker blocking:** Ad, popup and analytics domains are blocked, betting and casino banners are removed without leaving blank gaps, and popup windows never open. The main window cannot be redirected off the site.
- **Upscaler:** Two kinds, neither changes the film's colours, saturation or contrast.
  - **Classic:** Catmull-Rom scaling plus CAS-style sharpening, tuned per preset and adjusted automatically to the playing resolution.
  - **AI (NVIDIA RTX):** RTX Video Super Resolution. Needs an RTX card and the setting turned on in the NVIDIA App.

  | Preset | What it does |
  |---|---|
  | Film | Natural sharpness, keeps film grain |
  | Aksiyon (Action) | Crisper detail in fast scenes |
  | Dizi (Series) | Cleans up streaming compression artefacts |
  | Animasyon (Animation) | Cleans flat colour areas, sharpens line art |
  | Eski film (Old film) | Strong noise reduction for low-quality sources |
  | AI (NVIDIA RTX) | NVIDIA's AI upscaler; picture settings are not applied in this mode |

- **Quality and data saving:** Automatic, Highest, Balanced (720p and below) or Saver. Works only on sources that offer more than one quality (for example Rapidrame, which is selected automatically).
- **Live data meter:** Playing resolution, current Mbps, hourly estimate, total downloaded and a 40-second graph.
- **Picture and sound:** Fake HDR, brightness, contrast, saturation, volume boost up to 400%, sound leveller, playback speed 50% to 300%.
- **Auto next episode:** A "next episode" box appears in the last 10 seconds.
- **Mini player:** Turns the window into a small always-on-top player in the bottom-right corner.
- **Recently watched:** A sidebar with posters, your episode and remaining time, an episode list per series, and a "Yeni bölüm" (new episode) label.

### Library and downloads
- **İndir (download) panel:** Opens the site's own download page inside the app. Downloads keep running in the background while you watch, show progress in the settings panel, can be cancelled there, and are saved to your Library folder.
- **Videoyu indir (download video):** When a video is playing, this title bar button opens the bundled StreamDownloader with the video already filled in. It is packed inside `hdfilm.exe` and saves to your Downloads folder. It needs [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [ffmpeg](https://ffmpeg.org) installed (`winget install yt-dlp.yt-dlp` and `winget install Gyan.FFmpeg`).
- **Kitaplık (Library):** Pick a folder of films and series (`.mp4 .mkv .webm .avi`). It is scanned including subfolders and watched for changes. Titles, seasons and episodes are read from file names; posters come from TVMaze (series) and Wikipedia (films) and work offline.
- **Built-in player:** Plays MP4, WebM and MKV inside the app, resumes where you left off, offers next episode, audio track selection and `.srt` / `.vtt` subtitles. Files it cannot play (AVI, AC3/DTS MKV) can be opened in an external player.

### The window
- **Own title bar** with Library button, resizing and Windows 11 snap; hidden in fullscreen.
- **Splash screen** until the site is ready, with no white flash.
- **Update notice:** When a newer release exists, "Güncelle" (Update) downloads it, replaces the app and restarts it.

## Shortcuts

| Key | Action |
|---|---|
| F2 | Open or close settings |
| F11 | Fullscreen |
| F5 | Reload the page |
| Space, ←/→, ↑/↓, F, M, Esc | Library player: pause, seek 10 s, volume, fullscreen, mute, back |

## Installation

### Ready-made build

Download `hdfilm.exe` from the [Releases](../../releases) page and run it. No installer needed.

Requires Windows 10 or 11 and the Microsoft Edge WebView2 Runtime (included with Windows 11).

### Build from source

```powershell
git clone https://github.com/Coyloe/hdfilm.git
cd hdfilm
cargo build --release
```

Output: `target\release\hdfilm.exe`

## Where data is stored

- `%APPDATA%\hdfilm`: settings, watch history (with a backup), library database and posters
- `%LOCALAPPDATA%\hdfilm`: browser data (cookies, cache)

## Code layout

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
| `src/splash.rs` | Splash screen |
| `src/grab.rs`, `downloader/` | "Videoyu indir" button and the bundled StreamDownloader (C#, built by `build.rs`) |

## Notes

- Upscaling and sound processing work only when the video server allows the player to access the video; otherwise they switch off and the video plays normally.
- Slow starts usually come from the site's video servers. Press ↻ to reload.

This is an unofficial project with no connection to the site.
