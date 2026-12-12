//! The app's own title bar: a small second WebView above the site (never injected into the site's pages), and the
//! Library view, which is the same WebView grown to the whole window.
use crate::library::Op;
use std::path::PathBuf;
use wry::{
    Rect, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows,
    dpi::{LogicalPosition, LogicalSize},
};

/// Bar height in logical px (Windows 11's caption).
pub const HEIGHT: f64 = 32.0;

/// What the bar asks for. Only these: its IPC is matched against fixed words.
#[derive(Debug, PartialEq)]
pub enum Cmd { Min, Max, Close, Drag, ResizeTop, Library(bool), Lib(Op), Fullscreen(bool), Grab }

/// `item:<op>:<id>[:<arg>]` from a Library card.
fn item(rest: &str) -> Option<Cmd> {
    let mut it = rest.splitn(3, ':');
    let (op, id, arg) = (it.next()?, it.next()?.parse::<i64>().ok()?, it.next());
    Some(Cmd::Lib(match (op, arg) {
        ("play", None) => Op::Play(id),
        ("reveal", None) => Op::Reveal(id),
        ("poster", None) => Op::Poster(id),
        ("watched", Some(on @ ("0" | "1"))) => Op::Watched(id, on == "1"),
        ("pos", Some(a)) => {
            let (p, d) = a.split_once(':')?;
            let (p, d) = (p.parse::<f64>().ok()?, d.parse::<f64>().ok()?);
            let ok = |x: f64| x.is_finite() && (0.0..=1e6).contains(&x);
            (ok(p) && ok(d)).then_some(())?;
            Op::Pos(id, p, d)
        }
        ("title", Some(t)) => {
            let t = t.trim();
            (!t.is_empty() && t.chars().count() <= 200 && !t.chars().any(char::is_control)).then_some(())?;
            Op::Title(id, t.to_string())
        }
        _ => return None,
    }))
}

pub fn parse(body: &str) -> Option<Cmd> {
    if let Some(rest) = body.strip_prefix("item:") {
        return item(rest);
    }
    if let Some((v, m)) = body.strip_prefix("vol:").and_then(|r| r.split_once(':')) {
        let v = v.parse::<f64>().ok().filter(|v| (0.0..=1.0).contains(v))?;
        return matches!(m, "0" | "1").then(|| Cmd::Lib(Op::Volume(v, m == "1")));
    }
    Some(match body {
        "min" => Cmd::Min,
        "max" => Cmd::Max,
        "close" => Cmd::Close,
        "drag" => Cmd::Drag,
        "grab" => Cmd::Grab,
        "resize" => Cmd::ResizeTop,
        "lib:1" => Cmd::Library(true),
        "lib:0" => Cmd::Library(false),
        "pfs:1" => Cmd::Fullscreen(true),
        "pfs:0" => Cmd::Fullscreen(false),
        "lib:pick" => Cmd::Lib(Op::Pick),
        "lib:scan" => Cmd::Lib(Op::Scan),
        _ => return None,
    })
}

/// (bar height, site top) for a client area `h` logical px high. No bar in fullscreen and the mini player.
pub fn split(h: f64, bar: bool, library: bool) -> (f64, f64) {
    let top = if bar { HEIGHT } else { 0.0 };
    (if library { h } else { top }, top)
}

fn rect(y: f64, w: f64, h: f64) -> Rect {
    Rect { position: LogicalPosition::new(0.0, y).into(), size: LogicalSize::new(w, h.max(0.0)).into() }
}

/// Bounds of (bar, site) in a client area of `size` logical px.
pub fn bounds(size: LogicalSize<f64>, bar: bool, library: bool) -> (Rect, Rect) {
    let (bar_h, top) = split(size.height, bar, library);
    (rect(0.0, size.width, bar_h), rect(top, size.width, size.height - top))
}

pub fn build<W: wry::raw_window_handle::HasWindowHandle>(
    window: &W,
    context: &mut WebContext,
    size: LogicalSize<f64>,
    icon_b64: &str,
    args: String, // the site's browser args: WebViews sharing one WebView2 environment must ask for the same
    posters: PathBuf,
    on: impl Fn(Cmd) + 'static,
) -> wry::Result<WebView> {
    WebViewBuilder::new_with_web_context(context)
        .with_html(include_str!("titlebar.html").replace("/*ICON*/", icon_b64).replace("/*LIBVIEW*/", include_str!("libview.js")).replace("/*PLAYER*/", include_str!("player.js")))
        .with_background_color((22, 20, 18, 255))
        .with_bounds(bounds(size, true, false).0)
        .with_additional_browser_args(args)
        // Library posters and videos: http://hdx.localhost/..., read off the UI thread (stream.rs).
        .with_asynchronous_custom_protocol("hdx".into(), move |_, req, respond| {
            let (dir, path) = (posters.clone(), req.uri().path().to_string());
            let range = req.headers().get("range").and_then(|v| v.to_str().ok()).map(str::to_string);
            std::thread::spawn(move || respond.respond(crate::stream::route(&dir, &path, range.as_deref())));
        })
        .with_ipc_handler(move |req| parse(req.body()).into_iter().for_each(&on))
        .with_navigation_handler(|url| url.starts_with("about:") || url.starts_with("data:"))
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .build_as_child(window)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bar_on_top_site_below() {
        assert_eq!(split(800.0, true, false), (HEIGHT, HEIGHT));
    }

    #[test]
    fn fullscreen_or_mini_site_fills_window() {
        assert_eq!(split(800.0, false, false), (0.0, 0.0));
    }

    #[test]
    fn library_covers_window() {
        assert_eq!(split(800.0, true, true).0, 800.0);
    }

    #[test]
    fn only_fixed_commands() {
        assert_eq!(parse("max"), Some(Cmd::Max));
        assert_eq!(parse("lib:1"), Some(Cmd::Library(true)));
        assert_eq!(parse("lib:0"), Some(Cmd::Library(false)));
        assert_eq!(parse("lib:pick"), Some(Cmd::Lib(Op::Pick)));
        assert_eq!(parse("lib:scan"), Some(Cmd::Lib(Op::Scan)));
        assert_eq!(parse("close "), None);
        assert_eq!(parse("h:[]"), None);
    }

    #[test]
    fn item_commands_take_a_number_and_a_known_operation() {
        assert_eq!(parse("item:play:12"), Some(Cmd::Lib(Op::Play(12))));
        assert_eq!(parse("item:reveal:3"), Some(Cmd::Lib(Op::Reveal(3))));
        assert_eq!(parse("item:poster:3"), Some(Cmd::Lib(Op::Poster(3))));
        assert_eq!(parse("item:watched:3:1"), Some(Cmd::Lib(Op::Watched(3, true))));
        assert_eq!(parse("item:watched:3:0"), Some(Cmd::Lib(Op::Watched(3, false))));
        assert_eq!(parse("item:title:3: Dark: Season 1 "), Some(Cmd::Lib(Op::Title(3, "Dark: Season 1".into()))));
        for bad in ["item:play:x", "item:play:1:extra", "item:delete:1", "item:watched:1:2", "item:title:1:", "item:title:1:a\nb", "item:play"] {
            assert_eq!(parse(bad), None, "{bad}");
        }
        assert_eq!(parse(&format!("item:title:1:{}", "a".repeat(201))), None, "too long");
        assert_eq!(parse("item:pos:3:12.5:3000"), Some(Cmd::Lib(Op::Pos(3, 12.5, 3000.0))));
        for bad in ["item:pos:3:NaN:3000", "item:pos:3:-1:3000", "item:pos:3:12", "item:pos:3:inf:3000", "item:pos:3:1:2e9"] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn player_volume() {
        assert_eq!(parse("vol:0.35:1"), Some(Cmd::Lib(Op::Volume(0.35, true))));
        assert_eq!(parse("vol:1:0"), Some(Cmd::Lib(Op::Volume(1.0, false))));
        for bad in ["vol:1.5:0", "vol:-0.1:0", "vol:NaN:0", "vol:0.5", "vol:0.5:2"] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn player_fullscreen() {
        assert_eq!(parse("pfs:1"), Some(Cmd::Fullscreen(true)));
        assert_eq!(parse("pfs:0"), Some(Cmd::Fullscreen(false)));
        assert_eq!(parse("pfs:2"), None);
    }
}
