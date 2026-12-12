//! The player's İndir page in a panel over the site (a third WebView), restyled by download.js to look like the
//! app. The quality buttons, Cloudflare check and hourly limit stay the site's own: the panel only shows them.
//! A closed panel that is still downloading is only hidden, so the file keeps coming while a film plays.
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;
use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_DOWNLOAD_STATE, ICoreWebView2, ICoreWebView2_4, ICoreWebView2_13, ICoreWebView2DownloadOperation};
use webview2_com::{BytesReceivedChangedEventHandler, DownloadStartingEventHandler, StateChangedEventHandler, take_pwstr};
use windows::core::{HSTRING, Interface, PWSTR};
use wry::{Rect, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

fn host(url: &str) -> Option<&str> {
    url.strip_prefix("https://")?.split(['/', '?', '#']).next()
}

/// The player's İndir link. Every other popup from the site is an ad.
pub fn page(url: &str) -> bool {
    host(url).is_some_and(|h| ["hdfilmcehennemi.download", "cehennempass.pw"].contains(&h))
}

/// One download's speed, measured between two reports.
struct Meter {
    id: usize,
    name: String,
    at: Instant,
    got: i64,
    speed: f64,
    done: bool,
    cancelled: bool,
}

thread_local! {
    /// The downloads still running, by row id, for the settings row's cancel button (UI thread only).
    static RUNNING: RefCell<HashMap<usize, (ICoreWebView2DownloadOperation, Rc<RefCell<Meter>>)>> = RefCell::default();
}

/// Stops a download; WebView2 deletes the unfinished file.
pub fn cancel(id: usize) {
    let Some((op, meter)) = RUNNING.with(|r| r.borrow().get(&id).cloned()) else { return };
    meter.borrow_mut().cancelled = true;
    let _ = unsafe { op.Cancel() };
}

/// Bytes per second, smoothed so the number does not jump around.
fn smooth(old: f64, bytes: i64, secs: f64) -> f64 {
    let now = bytes.max(0) as f64 / secs;
    if old == 0.0 { now } else { old * 0.7 + now * 0.3 }
}

/// Sends the numbers to the panel's bar (download.js) and the settings row on the site (dlrow.js), twice a
/// second and at once when the download ends.
// shortcut: a stalled download sends nothing, so the last speed stays on screen; add a timer if that confuses.
fn report(pages: &[ICoreWebView2; 2], op: &ICoreWebView2DownloadOperation, m: &RefCell<Meter>, busy: &Cell<u32>) -> windows::core::Result<()> {
    unsafe {
        let (mut got, mut total, mut state) = (0, 0, COREWEBVIEW2_DOWNLOAD_STATE::default());
        op.BytesReceived(&mut got)?;
        op.TotalBytesToReceive(&mut total)?;
        op.State(&mut state)?;
        let mut m = m.borrow_mut();
        let secs = m.at.elapsed().as_secs_f64();
        if m.done || (state.0 == 0 && secs < 0.5 && got > 0) {
            return Ok(());
        }
        if state.0 != 0 {
            m.done = true;
            busy.set(busy.get().saturating_sub(1));
            RUNNING.with(|r| r.borrow_mut().remove(&m.id));
        } else if got > 0 {
            m.speed = smooth(m.speed, got - m.got, secs);
            (m.at, m.got) = (Instant::now(), got);
        }
        let d = serde_json::json!({ "id": m.id, "name": m.name, "got": got, "total": total, "speed": m.speed, "state": if m.cancelled && state.0 == 1 { 3 } else { state.0 } });
        for (page, f) in pages.iter().zip(["hdxProgress", "hdxDownload"]) {
            let _ = page.ExecuteScript(&HSTRING::from(format!("window.{f}&&{f}({d})")), None);
        }
        Ok(())
    }
}

/// WebView2's own download bar never showed in the panel, so it is turned off and the pages draw their own.
/// `busy` counts the downloads still running in this panel.
fn show_progress(webview: &WebView, site: ICoreWebView2, busy: Rc<Cell<u32>>) -> windows::core::Result<()> {
    static NEXT: AtomicUsize = AtomicUsize::new(1);
    let pages = [webview.webview(), site];
    let starting = DownloadStartingEventHandler::create(Box::new(move |_, args| unsafe {
        let Some(args) = args else { return Ok(()) };
        args.SetHandled(true)?;
        let op = args.DownloadOperation()?;
        let mut path = PWSTR::null();
        args.ResultFilePath(&mut path)?;
        let name = Path::new(&take_pwstr(path)).file_name().unwrap_or_default().to_string_lossy().into_owned();
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let meter = Rc::new(RefCell::new(Meter { id, name, at: Instant::now(), got: 0, speed: 0.0, done: false, cancelled: false }));
        RUNNING.with(|r| r.borrow_mut().insert(id, (op.clone(), meter.clone())));
        busy.set(busy.get() + 1);
        let mut token = 0;
        let (p, m, b) = (pages.clone(), meter.clone(), busy.clone());
        op.add_BytesReceivedChanged(
            &BytesReceivedChangedEventHandler::create(Box::new(move |op, _| op.map_or(Ok(()), |op| report(&p, &op, &m, &b)))),
            &mut token,
        )?;
        let (p, m, b) = (pages.clone(), meter.clone(), busy.clone());
        op.add_StateChanged(
            &StateChangedEventHandler::create(Box::new(move |op, _| op.map_or(Ok(()), |op| report(&p, &op, &m, &b)))),
            &mut token,
        )?;
        report(&pages, &op, &meter, &busy)
    }));
    unsafe { webview.webview().cast::<ICoreWebView2_4>()?.add_DownloadStarting(&starting, &mut 0) }
}

pub struct Panel {
    view: WebView,
    busy: Rc<Cell<u32>>,
}

/// The panel on screen, plus closed ones that are still downloading.
#[derive(Default)]
pub struct Panels {
    shown: Option<Panel>,
    hidden: Vec<Panel>,
}

impl Panels {
    pub fn open(&mut self, panel: Option<Panel>) {
        self.close();
        self.shown = panel;
    }

    pub fn close(&mut self) {
        if let Some(p) = self.shown.take().filter(|p| p.busy.get() > 0) {
            let _ = p.view.set_visible(false);
            self.hidden.push(p);
        }
        self.hidden.retain(|p| p.busy.get() > 0);
    }

    pub fn shown(&self) -> Option<&WebView> {
        self.shown.as_ref().map(|p| &p.view)
    }
}

/// Downloads go into the Library folder (its watcher adds them); WebView2 picks a free name.
/// It is the profile's setting, so it stays until the Library folder changes.
fn download_into(webview: &WebView, dir: &Path) {
    unsafe {
        let Ok(profile) = webview.webview().cast::<ICoreWebView2_13>().and_then(|w| w.Profile()) else { return };
        let _ = profile.SetDefaultDownloadFolderPath(&HSTRING::from(dir.as_os_str()));
    }
}

pub fn build<W: wry::raw_window_handle::HasWindowHandle>(
    window: &W,
    context: &mut WebContext,
    url: &str,
    bounds: Rect,
    args: String, // same as the other WebViews: one WebView2 environment
    db: PathBuf,  // library.db, for the Library folder
    site: &WebView, // the film's page: paused, and told how the download goes
    close: impl Fn() + 'static,
) -> wry::Result<Panel> {
    let webview = WebViewBuilder::new_with_web_context(context)
        .with_url(url)
        .with_bounds(bounds)
        .with_focused(true)
        .with_background_color((22, 20, 18, 255))
        .with_additional_browser_args(args)
        .with_initialization_script_for_main_only(concat!(include_str!("dlfmt.js"), include_str!("download.js")), true) // never inside Cloudflare's frame
        .with_ipc_handler(move |req| if req.body() == "dl:close" { close() })
        // Any web host: the file itself comes from the site's file server, whose name and scheme are not fixed.
        .with_navigation_handler(|url| url.starts_with("https://") || url.starts_with("http://") || url.starts_with("about:"))
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .build_as_child(window)?;
    let busy = Rc::new(Cell::new(0));
    let _ = show_progress(&webview, site.webview(), busy.clone()); // without it the file still downloads, just with no bar
    let _ = site.evaluate_script("window.hdxPause&&hdxPause()"); // no film sound behind the panel
    if let Some(dir) = crate::library::folder(&db).filter(|d| d.is_dir()) {
        download_into(&webview, &dir);
    }
    Ok(Panel { view: webview, busy })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speed_is_smoothed() {
        assert_eq!(smooth(0.0, 1000, 0.5), 2000.0);
        assert_eq!(smooth(2000.0, 0, 0.5), 1400.0);
    }

    #[test]
    fn only_the_download_page_opens_the_panel() {
        assert!(page("https://hdfilmcehennemi.download/download/3weupqv7k0ni"));
        assert!(page("https://cehennempass.pw/download/3weupqv7k0ni"));
        for ad in ["https://ads.example.com/?r=cehennempass.pw", "https://cehennempass.pw@evil.com/", "https://evilcehennempass.pw/", "http://cehennempass.pw/", "about:blank"] {
            assert!(!page(ad), "{ad}");
        }
    }
}
