#![windows_subsystem = "windows"] // no console window

use std::path::PathBuf;
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::IconExtWindows,
    window::{Fullscreen, Icon, Theme, WindowBuilder},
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
}

const BG: (u8, u8, u8, u8) = (20, 20, 20, 255); // matches the splash, so no white flash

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
    "googletagmanager.com", "cloudflareinsights.com", "jwpltx.com", // seen on this site: analytics only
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
    let rules: Vec<String> =
        BLOCKED.iter().map(|d| format!("MAP {d} ~NOTFOUND, MAP *.{d} ~NOTFOUND")).collect();
    // BackForwardCache off: a left page is freed instead of kept alive in RAM.
    format!(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,BackForwardCache \
         --autoplay-policy=no-user-gesture-required --disable-background-networking \
         --disable-component-update --disable-sync --disable-extensions \
         \"--host-resolver-rules={}\"",
        rules.join(", ")
    )
}

// Main frame may only stay on the site (it changes TLDs, so match by name).
fn allowed(url: &str) -> bool {
    url.starts_with("about:") || url.contains("hdfilmcehennemi")
}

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
    let mut saved = std::fs::read_to_string(&history).unwrap_or_default();
    if saved.len() > HISTORY_MAX {
        saved.clear();
    }
    let settings = parse_settings(&std::fs::read_to_string(&path).unwrap_or_default());
    let script = include_str!("inject.js")
        .replace("/*S*/", &settings)
        .replace("/*CSS*/", include_str!("panel.css"))
        .replace("/*UP*/", include_str!("upscale.js"))
        .replace("/*HIST*/", include_str!("history.js"))
        .replace("'/*H*/'", &js_string(&saved))
        .replace("/*ICON*/", include_str!(concat!(env!("OUT_DIR"), "/splash.b64")))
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
        .with_maximized(true)
        .build(&event_loop)
        .expect("window");

    let mut context = WebContext::new(Some(data_dir()));
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_url(URL)
        .with_background_color(BG)
        .with_additional_browser_args(browser_args())
        .with_initialization_script_for_main_only(script, false)
        .with_ipc_handler(move |req| {
            let body = req.body();
            if let Some(s) = body.strip_prefix("s:") {
                let _ = std::fs::write(&path, parse_settings(s));
            } else if body == "fs" {
                let _ = ipc_proxy.send_event(Ui::ToggleFullscreen);
            } else if let Some(h) = body.strip_prefix("h:") {
                if h.len() <= HISTORY_MAX {
                    let _ = std::fs::write(&history, h);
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
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny) // block popup ads
        .build(&window)?;
    disable_tracking_prevention(&webview);
    watch_element_fullscreen(&webview, proxy);

    // Window is fullscreen while the player is fullscreen or the user pressed F11.
    let (mut element_fs, mut user_fs, mut minimized) = (false, false, false);
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let before = element_fs || user_fs;
        match event {
            Event::UserEvent(Ui::ElementFullscreen(on)) => element_fs = on,
            Event::UserEvent(Ui::ToggleFullscreen) => user_fs = !user_fs,
            Event::UserEvent(Ui::Exit) => *control_flow = ControlFlow::Exit,
            // Minimized: hide the webview (pages get visibilitychange -> "pause when minimized")
            // and let WebView2 trim memory; restored: visible and full speed again.
            Event::WindowEvent { event: WindowEvent::Resized(_), .. } if window.is_minimized() != minimized => {
                minimized = !minimized;
                let _ = webview.set_visible(!minimized);
                let level = if minimized { MemoryUsageLevel::Low } else { MemoryUsageLevel::Normal };
                let _ = webview.set_memory_usage_level(level);
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => *control_flow = ControlFlow::Exit,
            _ => {}
        }
        let after = element_fs || user_fs;
        if after != before {
            window.set_fullscreen(after.then_some(Fullscreen::Borderless(None)));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nav_filter() {
        assert!(allowed("https://www.hdfilmcehennemi.nl/film/x"));
        assert!(!allowed("https://ads.example.com/"));
    }

    #[test]
    fn settings_clamped() {
        assert_eq!(parse_settings(""), "100,0,100,100,100,100,0,0,0,0");
        assert_eq!(parse_settings("999,5,10,120,abc,75,1,9,7,1"), "400,1,50,120,100,75,1,6,3,1");
        assert_eq!(parse_settings("1);alert(1"), "100,0,100,100,100,100,0,0,0,0");
    }

    #[test]
    fn history_is_a_string_literal() {
        assert_eq!(js_string(r#"[{"t":"a\b"}]"#), r#""[{\"t\":\"a\\b\"}]""#);
        // a hostile file cannot close the literal or break the line
        assert_eq!(js_string("\");alert(1)//\n\u{2028}</"), r#""\");alert(1)//\u000a\u2028\u003c/""#);
    }

    #[test]
    fn block_rules() {
        let a = browser_args();
        assert!(a.contains("MAP *.doubleclick.net ~NOTFOUND"));
        assert!(!a.contains("hdfilmcehennemi"));
    }
}
