//! Remembers the video stream the player is loading (.m3u8 or .mp4) and the page that loaded it, and hands
//! both to the external StreamDownloader when the title bar's button is pressed. Neither comes from page scripts.
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use webview2_com::{
    ContentLoadingEventHandler, Microsoft::Web::WebView2::Win32::{ICoreWebView2, ICoreWebView2_2, ICoreWebView2HttpRequestHeaders},
    WebResourceResponseReceivedEventHandler, WebResourceResponseViewGetContentCompletedHandler, take_pwstr,
};
use windows::{
    Win32::System::Com::IStream,
    core::{HSTRING, Interface, PWSTR},
};
use wry::{WebView, WebViewExtWindows};

/// StreamDownloader (downloader/, compiled by build.rs), carried inside the app's exe.
const TOOL: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/StreamDownloader.exe"));

/// Unpacks StreamDownloader into %LOCALAPPDATA%\hdfilm and returns where it is.
fn unpack() -> Option<PathBuf> {
    let dir = Path::new(&std::env::var_os("LOCALAPPDATA")?).join("hdfilm");
    let path = dir.join("StreamDownloader.exe");
    if std::fs::read(&path).ok().as_deref() != Some(TOOL) {
        // A copy that is still open can't be replaced: that one is started again.
        let _ = std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&path, TOOL));
    }
    path.exists().then_some(path)
}

/// How good an address is: a master playlist lists every quality and sound track, so it beats the rest.
const MP4: u8 = 1;
const PLAYLIST: u8 = 2;
const MASTER: u8 = 3;

/// The best stream of the page now showing: (rank, address, page of the frame that loaded it).
static FOUND: Mutex<Option<(u8, String, String)>> = Mutex::new(None);

/// MP4 or PLAYLIST for a media address, None for everything else.
fn kind(url: &str, content_type: &str) -> Option<u8> {
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.starts_with("http://hdx.localhost/") {
        return None;
    }
    let path = url.split(['?', '#']).next().unwrap_or_default().to_ascii_lowercase();
    if path.ends_with(".m3u8") || content_type.to_ascii_lowercase().contains("mpegurl") {
        Some(PLAYLIST)
    } else {
        path.ends_with(".mp4").then_some(MP4)
    }
}

/// A newer address wins over an equal one, except between plain playlists: after the first, the player
/// only loads more parts of the same video.
fn replaces(new: u8, held: Option<u8>) -> bool {
    held.is_none_or(|h| new > h || (new == h && new != PLAYLIST))
}

/// The page of the frame that asked for a stream: the Referer it sent, else its Origin, else empty.
fn page_of(referer: String, origin: String) -> String {
    let web = |s: &str| s.starts_with("https://") || s.starts_with("http://");
    if web(&referer) {
        referer
    } else if web(&origin) {
        format!("{origin}/")
    } else {
        String::new()
    }
}

/// A request header's value, empty when it was not sent.
fn header(headers: &ICoreWebView2HttpRequestHeaders, name: &str) -> String {
    let mut value = PWSTR::null();
    match unsafe { headers.GetHeader(&HSTRING::from(name), &mut value) } {
        Ok(()) => take_pwstr(value),
        Err(_) => String::new(),
    }
}

fn show_button(bar: &ICoreWebView2, on: bool) {
    let _ = unsafe { bar.ExecuteScript(&HSTRING::from(format!("window.setGrab&&setGrab({on})")), None) };
}

fn keep(rank: u8, url: String, page: String, bar: &ICoreWebView2) {
    let Ok(mut found) = FOUND.lock() else { return };
    if replaces(rank, found.as_ref().map(|f| f.0)) {
        *found = Some((rank, url, page));
        show_button(bar, true);
    }
}

/// The start of a response body, enough to tell a master playlist from a plain one.
fn head(stream: &IStream) -> Vec<u8> {
    let mut buf = vec![0u8; 64 * 1024];
    let mut len = 0usize;
    while len < buf.len() {
        let mut n = 0u32;
        let ok = unsafe { stream.Read(buf[len..].as_mut_ptr().cast(), (buf.len() - len) as u32, Some(&mut n)) };
        if ok.is_err() || n == 0 {
            break;
        }
        len += n as usize;
    }
    buf.truncate(len);
    buf
}

/// Watches every response of the site (player iframes too). A new page forgets the old stream.
pub fn watch(site: &WebView, bar: &WebView) {
    let (Ok(core), bar) = (site.webview().cast::<ICoreWebView2_2>(), bar.webview()) else { return };
    let mut token = 0i64;
    let on_page = bar.clone();
    let page = ContentLoadingEventHandler::create(Box::new(move |_, _| {
        if let Ok(mut found) = FOUND.lock() {
            *found = None;
        }
        show_button(&on_page, false);
        Ok(())
    }));
    let response = WebResourceResponseReceivedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        unsafe {
            let (request, response) = (args.Request()?, args.Response()?);
            let mut status = 0;
            response.StatusCode(&mut status)?;
            if status != 200 && status != 206 {
                return Ok(());
            }
            let mut uri = PWSTR::null();
            request.Uri(&mut uri)?;
            let url = take_pwstr(uri);
            let mut value = PWSTR::null();
            let content_type = match response.Headers()?.GetHeader(&HSTRING::from("Content-Type"), &mut value) {
                Ok(()) => take_pwstr(value),
                Err(_) => String::new(),
            };
            let sent = request.Headers()?;
            let frame = page_of(header(&sent, "Referer"), header(&sent, "Origin"));
            match kind(&url, &content_type) {
                Some(PLAYLIST) => {
                    let bar = bar.clone();
                    response.GetContent(&WebResourceResponseViewGetContentCompletedHandler::create(Box::new(move |_, body| {
                        let text = body.as_ref().map(head).unwrap_or_default();
                        let master = String::from_utf8_lossy(&text).contains("#EXT-X-STREAM-INF");
                        keep(if master { MASTER } else { PLAYLIST }, url, frame, &bar);
                        Ok(())
                    })))?;
                }
                Some(rank) => keep(rank, url, frame, &bar),
                None => {}
            }
        }
        Ok(())
    }));
    unsafe {
        let _ = core.add_ContentLoading(&page, &mut token);
        let _ = core.add_WebResourceResponseReceived(&response, &mut token);
    }
}

/// Starts StreamDownloader with the stream address and, when known, its frame's page as arguments.
pub fn launch() {
    let Some((_, url, page)) = FOUND.lock().ok().and_then(|f| f.clone()) else { return };
    let started = unpack().and_then(|tool| std::process::Command::new(tool).arg(url).args((!page.is_empty()).then_some(page)).spawn().ok());
    if started.is_none() {
        std::thread::spawn(|| {
            rfd::MessageDialog::new().set_title("HDFilm").set_description("İndirme programı açılamadı.").show()
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_media_addresses_count() {
        assert_eq!(kind("https://cdn.example/a/master.M3U8?t=1", ""), Some(PLAYLIST));
        assert_eq!(kind("https://cdn.example/a/master.txt", "application/vnd.apple.mpegurl"), Some(PLAYLIST));
        assert_eq!(kind("http://cdn.example/film.mp4#t=5", "video/mp4"), Some(MP4));
        assert_eq!(kind("https://cdn.example/seg-1.ts", "video/mp2t"), None);
        assert_eq!(kind("https://cdn.example/page?file=a.m3u8", "text/html"), None, "only in the query");
        assert_eq!(kind("http://hdx.localhost/v/1.mp4", "video/mp4"), None, "the local library");
        assert_eq!(kind("blob:https://cdn.example/x.mp4", ""), None);
    }

    #[test]
    fn the_frame_page_comes_from_referer_then_origin() {
        let page = |r: &str, o: &str| page_of(r.into(), o.into());
        assert_eq!(page("https://player.example/embed/1", "https://player.example"), "https://player.example/embed/1");
        assert_eq!(page("", "https://player.example"), "https://player.example/");
        assert_eq!(page("", "null"), "", "a sandboxed frame");
        assert_eq!(page("", ""), "");
    }

    #[test]
    fn the_master_playlist_is_kept() {
        assert!(replaces(MP4, None));
        assert!(replaces(PLAYLIST, Some(MP4)));
        assert!(replaces(MASTER, Some(PLAYLIST)));
        assert!(replaces(MASTER, Some(MASTER)), "another source was picked");
        assert!(!replaces(PLAYLIST, Some(MASTER)), "a quality of the same video");
        assert!(!replaces(PLAYLIST, Some(PLAYLIST)), "the audio playlist after the video one");
        assert!(!replaces(MP4, Some(PLAYLIST)), "a piece of the stream");
    }
}
