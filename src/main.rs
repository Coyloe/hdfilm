#![windows_subsystem = "windows"] // no console window

mod covers;
mod download;
mod grab;
mod library;
mod names;
mod splash;
mod stream;
mod titlebar;

use std::path::PathBuf;
use tao::{
    dpi::{LogicalSize, PhysicalPosition},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Fullscreen, Icon, ResizeDirection, Theme, WindowBuilder},
};
use webview2_com::{
    ContainsFullScreenElementChangedEventHandler,
    Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_NONE, ICoreWebView2_13, ICoreWebView2Profile3,
    },
};
use windows::core::{BOOL, Interface};
use wry::{MemoryUsageLevel, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

enum Ui {
    /// Page entered/left HTML fullscreen (player's fullscreen button).
    ElementFullscreen(bool),
    /// F11 from the page.
    ToggleFullscreen,
    /// The new version is in place and started: close this one.
    Exit,
    /// Mini player on/off: the player's picture-in-picture button.
    Mini(bool),
    /// Move the borderless mini window with the mouse (its top strip).
    Drag,
    /// The site is ready (or never will be): the loading screen can go.
    Shown,
    /// A click on the app's own title bar.
    Bar(titlebar::Cmd),
    /// The local library changed: its state (JSON) for the Library view.
    Library(String),
    Download(Option<String>), // open the player's İndir page in the app's panel, or close it
}

/// Mini player window size (logical px), 16:9.
const MINI: (f64, f64) = (480.0, 270.0);
const BG: (u8, u8, u8, u8) = (22, 20, 18, 255); // matches the splash, so no white flash

const URL: &str = "https://www.hdfilmcehennemi.nl/";
const RELEASES: &str = "https://github.com/Coyloe/hdfilm/releases/latest";
const DOWNLOAD: &str = "https://github.com/Coyloe/hdfilm/releases/latest/download/hdfilm.exe";
const UPDATED: &str = "--updated";

// Ad / popunder / tracker networks. Resolved to "not found" inside the browser's own DNS,
// so their scripts, iframes and video ads never load: the biggest RAM and CPU saving.
const BLOCKED: &[&str] = &[
    "doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com",
    "googletagservices.com", "adservice.google.com", "amazon-adsystem.com", "adnxs.com",
    "criteo.com", "criteo.net", "rubiconproject.com", "pubmatic.com", "taboola.com", "outbrain.com",
    "mgid.com", "adskeeper.co.uk", "adskeeper.com", "revcontent.com", "popads.net", "popcash.net",
    "propellerads.com", "propellerclick.com", "onclickads.net", "onclickalgo.com", "adsterra.com",
    "exoclick.com", "exosrv.com", "magsrv.com", "pemsrv.com", "realsrv.com", "juicyads.com",
    "trafficjunky.net", "trafficstars.com", "tsyndicate.com", "adcash.com", "acscdn.com",
    "hilltopads.net", "clickadu.com", "galaksion.com", "clickaine.com", "a-ads.com",
    "ad-maven.com", "admaven.com", "bidvertiser.com", "histats.com", "statcounter.com",
    "mc.yandex.ru", "mc.yandex.com", "hotjar.com", "clarity.ms", "scorecardresearch.com",
    "quantserve.com", "onesignal.com", "pushengage.com", "smartadserver.com", "adform.net",
    "fmhdfc.click", "googletagmanager.com", "cloudflareinsights.com", "jwpltx.com", // seen on this site: analytics only
];

// (min, max, default) per setting; order matches K in inject.js.
const SETTINGS: [(u16, u16, u16); 10] = [
    (100, 400, 100), // vol
    (0, 1, 0),       // hdr
    (50, 150, 100),  // br
    (50, 150, 100),  // ct
    (0, 200, 100),   // sat
    (50, 300, 100),  // spd
    (0, 1, 0),       // cmp
    (0, 6, 0),       // up (upscaler preset, 6 = AI via RTX VSR)
    (0, 3, 0),       // q  (quality: auto, max, balanced, saver)
    (0, 1, 0),       // bg (pause when minimized)
];

fn browser_args() -> String {
    let rules: Vec<String> = BLOCKED.iter().map(|d| format!("MAP {d} ~NOTFOUND, MAP *.{d} ~NOTFOUND")).collect();
    // BackForwardCache off: a left page is freed instead of kept alive in RAM.
    format!(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,BackForwardCache \
         --enable-blink-features=AudioVideoTracks --autoplay-policy=no-user-gesture-required --disable-background-networking \
         --disable-component-update --disable-sync --disable-extensions \
         \"--host-resolver-rules={}\"",
        rules.join(", ")
    )
}

// Main frame may only stay on the site (it changes TLDs, so match by name).
fn allowed(url: &str) -> bool { url.starts_with("about:") || url.contains("hdfilmcehennemi") }

/// Untrusted text (file or page IPC) -> clamped numbers, re-serialized.
fn parse_settings(s: &str) -> String {
    let mut it = s.trim().split(',');
    SETTINGS
        .iter()
        .map(|&(lo, hi, def)| {
            it.next().and_then(|v| v.trim().parse::<u16>().ok()).map_or(def, |v| v.clamp(lo, hi)).to_string()
        })
        .collect::<Vec<_>>()
        .join(",")
}

/// Changes every app start: the page keeps "once per launch" state (splash, update check) under it.
fn launch_id() -> String {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    t.as_millis().to_string()
}

fn settings_path() -> PathBuf {
    let dir = PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default()).join("hdfilm");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("settings.txt")
}

/// Untrusted text (history file) -> a JS string literal: the page JSON.parses it, it never runs as code.
fn js_string(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2);
    o.push('"');
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            c if (c as u32) < 0x20 || c == '<' || c == '\u{2028}' || c == '\u{2029}' => {
                o.push_str(&format!("\\u{:04x}", c as u32))
            }
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

const HISTORY_MAX: usize = 32 * 1024;

/// Never leaves a half-written file: the text goes to a temp file, is flushed to disk, then replaces the
/// old one in one step. A plain write truncates first, so a kill at that moment (Windows shutting down
/// while the page saves on close) left an empty history.
fn write_atomic(path: &std::path::Path, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = PathBuf::from(format!("{}.tmp", path.display()));
    let mut f = std::fs::File::create(&tmp)?;
    f.write_all(text.as_bytes())?;
    f.sync_all()?;
    drop(f);
    std::fs::rename(&tmp, path)
}

/// The history file as the page wrote it (a JSON array). A good file is also copied to history.bak;
/// a missing, cut-short or oversized one falls back to that copy. "[]" is kept: the user emptied the list.
fn load_history(path: &std::path::Path) -> String {
    let complete = |s: &str| {
        let t = s.trim();
        t.len() <= HISTORY_MAX && t.starts_with('[') && t.ends_with(']')
    };
    let bak = path.with_extension("bak");
    let cur = std::fs::read_to_string(path).unwrap_or_default();
    if complete(&cur) {
        if cur.trim() != "[]" {
            let _ = write_atomic(&bak, &cur);
        }
        return cur;
    }
    let old = std::fs::read_to_string(&bak).unwrap_or_default();
    if complete(&old) { old } else { String::new() }
}

/// WebView2 profile (cookies, cache). Its default is a "<exe>.WebView2" folder next to the exe,
/// e.g. in Downloads; keep it in %LOCALAPPDATA%\hdfilm instead (per-user, no admin needed).
fn data_dir() -> PathBuf {
    let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("hdfilm");
    // Older versions kept it next to the exe: move it once so logins and the Cloudflare pass survive.
    // shortcut: rename fails across drives (exe on another drive): then a fresh profile, old folder stays.
    if !dir.exists() {
        if let Ok(exe) = std::env::current_exe() {
            let old = exe.with_extension("exe.WebView2");
            let _ = std::fs::rename(old, &dir);
        }
    }
    dir
}

/// Edge tracking prevention blocks storage for some third-party player/CDN hosts,
/// which leaves those players stuck loading. Ads are blocked by DNS instead.
fn disable_tracking_prevention(webview: &WebView) {
    unsafe {
        let Ok(profile) = webview.webview().cast::<ICoreWebView2_13>().and_then(|w| w.Profile()) else { return };
        if let Ok(p) = profile.cast::<ICoreWebView2Profile3>() {
            let _ = p.SetPreferredTrackingPreventionLevel(COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_NONE);
        }
    }
}

/// WebView2 only fills the webview on HTML fullscreen; forward it so the window goes fullscreen too.
fn watch_element_fullscreen(webview: &WebView, proxy: EventLoopProxy<Ui>) {
    let handler = ContainsFullScreenElementChangedEventHandler::create(Box::new(move |sender, _| {
        if let Some(wv) = sender {
            let mut fs = BOOL(0);
            unsafe { wv.ContainsFullScreenElement(&mut fs)? };
            let _ = proxy.send_event(Ui::ElementFullscreen(fs.as_bool()));
        }
        Ok(())
    }));
    let mut token = 0i64;
    let _ = unsafe { webview.webview().add_ContainsFullScreenElementChanged(&handler, &mut token) };
}

/// Replaces this exe with the latest release and starts it. A running exe can be renamed but not
/// overwritten: exe -> exe.old (deleted by the new one), download -> exe. Err: nothing was replaced.
fn self_update() -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    let exe = std::env::current_exe()?;
    let (new, old) = (exe.with_extension("exe.new"), exe.with_extension("exe.old"));
    let root = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into()));
    let ok = Command::new(root.join(r"System32\curl.exe"))
        .args(["-fsSL", "--max-time", "600", "-o"])
        .arg(&new)
        .arg(DOWNLOAD)
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW: no console flash
        .status()?
        .success();
    let bytes = std::fs::read(&new).unwrap_or_default();
    if !ok || bytes.len() < 100_000 || !bytes.starts_with(b"MZ") {
        let _ = std::fs::remove_file(&new);
        return Err(std::io::Error::other("download"));
    }
    let _ = std::fs::remove_file(&old);
    std::fs::rename(&exe, &old)?;
    if let Err(e) = std::fs::rename(&new, &exe) {
        let _ = std::fs::rename(&old, &exe);
        return Err(e);
    }
    Command::new(&exe).arg(UPDATED).spawn()?;
    Ok(())
}

/// After an update: deletes the previous exe once its process has exited.
fn remove_old_exe() {
    let Ok(exe) = std::env::current_exe() else { return };
    let old = exe.with_extension("exe.old");
    std::thread::spawn(move || {
        for _ in 0..30 {
            if !old.exists() || std::fs::remove_file(&old).is_ok() {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    });
}

/// One window only: a second start brings the running window to the front and exits.
/// Two windows overwrote each other's history and could keep playing behind each other.
/// Started by an update: waits (up to 10 s) for the old version to close instead.
fn already_running() -> bool {
    use windows::{
        Win32::{
            Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError},
            System::Threading::CreateMutexW,
            UI::WindowsAndMessaging::{FindWindowW, IsIconic, SW_RESTORE, SetForegroundWindow, ShowWindow},
        },
        core::{PCWSTR, w},
    };
    let updated = std::env::args().any(|a| a == UPDATED);
    unsafe {
        for _ in 0..40 {
            // The handle stays open for the life of the process; that is the lock.
            let Ok(h) = CreateMutexW(None, false, w!("Local\\hdfilm-single-instance")) else { return false };
            if GetLastError() != ERROR_ALREADY_EXISTS {
                return false;
            }
            if !updated {
                break;
            }
            let _ = CloseHandle(h); // ours would keep the mutex alive after the old one exits
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        if let Ok(h) = FindWindowW(PCWSTR::null(), w!("HDFilm")) {
            if IsIconic(h).as_bool() {
                let _ = ShowWindow(h, SW_RESTORE);
            }
            let _ = SetForegroundWindow(h);
        }
    }
    true
}

fn main() -> wry::Result<()> {
    if already_running() {
        return Ok(());
    }
    remove_old_exe();
    let path = settings_path();
    let history = path.with_file_name("history.json");
    let saved = load_history(&history);
    let settings = parse_settings(&std::fs::read_to_string(&path).unwrap_or_default());
    let script = include_str!("inject.js")
        .replace("/*S*/", &settings)
        .replace("/*CSS*/", include_str!("panel.css"))
        .replace("/*UP*/", include_str!("upscale.js"))
        .replace("/*HIST*/", include_str!("history.js"))
        .replace("/*WATCH*/", include_str!("watch.js"))
        .replace("/*POST*/", include_str!("posters.js"))
        .replace("/*ADS*/", concat!(include_str!("ads.js"), include_str!("dlfmt.js"), include_str!("dlrow.js")))
        .replace("'/*H*/'", &js_string(&saved))
        .replace("/*V*/", env!("CARGO_PKG_VERSION"))
        .replace("/*L*/", &launch_id());

    let event_loop = EventLoopBuilder::<Ui>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let ipc_proxy = event_loop.create_proxy();
    let update_proxy = event_loop.create_proxy();
    let window = WindowBuilder::new()
        .with_title("HDFilm")
        .with_theme(Some(Theme::Dark))
        .with_background_color(BG)
        .with_window_icon(Icon::from_resource(1, None).ok())
        .with_inner_size(LogicalSize::new(1280.0, 800.0))
        .with_decorations(false) // the app draws its own title bar (titlebar.rs)
        .with_undecorated_shadow(true) // Windows 11 shadow, and resizing from the sides and bottom
        .with_visible(false)
        .build(&event_loop)
        .expect("window");
    window.set_maximized(true);
    window.set_visible(true);
    let k = window.scale_factor();
    let splash_window = splash::open(&window, &event_loop, BG, (titlebar::HEIGHT * k) as i32);

    let mut context = WebContext::new(Some(data_dir()));
    let size = window.inner_size().to_logical::<f64>(k);
    let bar_proxy = event_loop.create_proxy();
    let icon = include_str!(concat!(env!("OUT_DIR"), "/splash.b64"));
    let bar = titlebar::build(&window, &mut context, size, icon, browser_args(), settings_path().with_file_name("posters"), move |c| drop(bar_proxy.send_event(Ui::Bar(c))))?;
    let (lib_proxy, dl_proxy, close_proxy) = (event_loop.create_proxy(), event_loop.create_proxy(), event_loop.create_proxy());
    let lib = library::start(settings_path().with_file_name(""), move |s| drop(lib_proxy.send_event(Ui::Library(s))));
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_bounds(titlebar::bounds(size, true, false).1)
        .with_url(URL)
        .with_background_color(BG)
        .with_additional_browser_args(browser_args())
        .with_initialization_script_for_main_only(script, false)
        .with_ipc_handler(move |req| {
            let body = req.body();
            if let Some(s) = body.strip_prefix("s:") {
                let _ = write_atomic(&path, &parse_settings(s));
            } else if body == "fs" {
                let _ = ipc_proxy.send_event(Ui::ToggleFullscreen);
            } else if body == "mini:1" || body == "mini:0" {
                let _ = ipc_proxy.send_event(Ui::Mini(body == "mini:1"));
            } else if body == "drag" {
                let _ = ipc_proxy.send_event(Ui::Drag);
            } else if let Some(id) = body.strip_prefix("dlcancel:").and_then(|id| id.parse().ok()) {
                download::cancel(id);
            } else if body == "shown" {
                let _ = ipc_proxy.send_event(Ui::Shown);
            } else if let Some(h) = body.strip_prefix("h:") {
                if h.len() <= HISTORY_MAX {
                    let _ = write_atomic(&history, h);
                }
            } else if body == "update" {
                // Fixed URLs, never one from the page. If the exe can't be replaced (offline, no write
                // access to its folder): the download page in the default browser instead.
                let proxy = update_proxy.clone();
                std::thread::spawn(move || match self_update() {
                    Ok(()) => drop(proxy.send_event(Ui::Exit)),
                    Err(_) => drop(std::process::Command::new("explorer").arg(RELEASES).spawn()),
                });
            }
        })
        .with_navigation_handler(|url| allowed(&url))
        .with_new_window_req_handler(move |url, _| { // only İndir opens, in the app's panel; other popups are ads
            drop(download::page(&url).then(|| dl_proxy.send_event(Ui::Download(Some(url))))); wry::NewWindowResponse::Deny })
        .build_as_child(&window)?;
    disable_tracking_prevention(&webview);
    let late = event_loop.create_proxy();
    splash::give_up(&webview, move || drop(late.send_event(Ui::Shown)));
    watch_element_fullscreen(&webview, proxy);
    grab::watch(&webview, &bar); // the "Videoyu indir" button
    // Window is fullscreen while the player is fullscreen or the user pressed F11.
    let (mut element_fs, mut user_fs, mut minimized) = (false, false, false);
    // While mini: where the window was, its size and whether it was maximized.
    let mut restore = None;
    let mut splash = Some(splash_window);
    let (mut library, mut last_drag, mut maximized, mut player_fs, mut dl) = (false, std::time::Instant::now(), None, false, download::Panels::default());
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let before = element_fs || user_fs || player_fs;
        let relayout = matches!(event, Event::UserEvent(_) | Event::WindowEvent { event: WindowEvent::Resized(_) | WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. }, .. });
        match event {
            Event::UserEvent(Ui::Bar(c)) => {
                match c {
                    titlebar::Cmd::Min => window.set_minimized(true),
                    titlebar::Cmd::Max => window.set_maximized(!window.is_maximized()),
                    titlebar::Cmd::Close => *control_flow = ControlFlow::Exit,
                    // shortcut: a fixed 500 ms, not the user's double-click time (GetDoubleClickTime).
                    titlebar::Cmd::Drag if last_drag.elapsed().as_millis() < 500 => window.set_maximized(!window.is_maximized()),
                    titlebar::Cmd::Drag => {
                        last_drag = std::time::Instant::now();
                        let _ = window.drag_window();
                    }
                    titlebar::Cmd::Grab => grab::launch(),
                    titlebar::Cmd::ResizeTop => drop(window.drag_resize_window(ResizeDirection::North)),
                    titlebar::Cmd::Library(on) => (library, _) = (on, lib.send(library::Msg::State)),
                    titlebar::Cmd::Lib(op) => drop(lib.send(library::Msg::Op(op))),
                    titlebar::Cmd::Fullscreen(on) => player_fs = on, // the Library's player: the bar fills the screen
                }
                let _ = webview.set_visible(!library && !minimized);
                if library { (dl.close(), splash = None); }
                if !library {
                    let _ = webview.focus(); // keys (space, F11) go to the player again
                }
            }
            Event::UserEvent(Ui::Library(state)) => drop(bar.evaluate_script(&format!("window.libState&&libState({state})"))),
            Event::UserEvent(Ui::ElementFullscreen(on)) => element_fs = on,
            Event::UserEvent(Ui::ToggleFullscreen) => user_fs = !user_fs,
            Event::UserEvent(Ui::Exit) => *control_flow = ControlFlow::Exit,
            // Same window, so one taskbar button with the app's name and icon. Size and place fixed here, not by the page.
            Event::UserEvent(Ui::Mini(true)) if restore.is_none() => {
                if element_fs || user_fs {
                    window.set_fullscreen(None);
                    (element_fs, user_fs) = (false, false);
                }
                let pos = window.outer_position().unwrap_or_default();
                restore = Some((pos, window.inner_size(), window.is_maximized()));
                window.set_maximized(false);
                window.set_always_on_top(true);
                window.set_inner_size(LogicalSize::new(MINI.0, MINI.1));
                if let Some(m) = window.current_monitor() {
                    // shortcut: a fixed bottom margin for the taskbar, not the monitor's work area; read rcWork
                    // (GetMonitorInfo) if a side or top taskbar covers the mini window.
                    let (p, s, k) = (m.position(), m.size(), m.scale_factor());
                    let x = p.x + s.width as i32 - ((MINI.0 + 16.0) * k) as i32;
                    let y = p.y + s.height as i32 - ((MINI.1 + 64.0) * k) as i32;
                    window.set_outer_position(PhysicalPosition::new(x, y));
                }
            }
            Event::UserEvent(Ui::Mini(false)) => {
                if let Some((pos, size, maximized)) = restore.take() {
                    window.set_always_on_top(false);
                    window.set_inner_size(size);
                    window.set_outer_position(pos);
                    window.set_maximized(maximized);
                }
            }
            Event::UserEvent(Ui::Drag) if restore.is_some() => drop(window.drag_window()),
            Event::UserEvent(Ui::Shown) => splash = None, // dropping it closes it
            Event::UserEvent(Ui::Download(None)) => { dl.close(); let _ = webview.focus(); }
            Event::UserEvent(Ui::Download(Some(u))) => {
                let (close, s) = (close_proxy.clone(), webview.bounds().unwrap_or_default()); // relayout below sets the real bounds
                dl.open(download::build(&window, &mut context, &u, s, browser_args(), settings_path().with_file_name("library.db"), &webview, move || drop(close.send_event(Ui::Download(None)))).ok());
            }
            // Minimized: hide the webview (pages get visibilitychange -> "pause when minimized")
            // and let WebView2 trim memory; restored: visible and full speed again.
            Event::WindowEvent { event: WindowEvent::Resized(_), .. } if window.is_minimized() != minimized => {
                minimized = !minimized;
                let _ = webview.set_visible(!minimized && !library);
                let level = if minimized { MemoryUsageLevel::Low } else { MemoryUsageLevel::Normal };
                let _ = webview.set_memory_usage_level(level);
            }
            // The site (or the Library) gets the keys when the window comes back (taskbar, Alt+Tab, restore).
            Event::WindowEvent { event: WindowEvent::Focused(true), .. } => {
                let _ = if library { bar.focus() } else if let Some(d) = dl.shown() { d.focus() } else { webview.focus() };
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => *control_flow = ControlFlow::Exit,
            _ => {}
        }
        let after = element_fs || user_fs || player_fs;
        if after != before {
            window.set_fullscreen(after.then_some(Fullscreen::Borderless(None)));
        }
        if relayout {
            // No bar in fullscreen or the mini player: the site fills the window.
            let shown = !after && restore.is_none();
            let (b, s) = titlebar::bounds(window.inner_size().to_logical(window.scale_factor()), shown, library && (shown || player_fs));
            let _ = bar.set_bounds(b);
            let _ = (webview.set_bounds(s), dl.shown().map(|d| d.set_bounds(s)));
            let _ = bar.set_visible(shown || player_fs);
            if let Some(w) = &splash {
                splash::place(w, &window, if shown { (titlebar::HEIGHT * window.scale_factor()) as i32 } else { 0 });
            }
            if maximized != Some(window.is_maximized()) {
                maximized = Some(window.is_maximized());
                let _ = bar.evaluate_script(&format!("setMax({})", window.is_maximized()));
            }
        }
    });
}

#[cfg(test)]
mod tests;
