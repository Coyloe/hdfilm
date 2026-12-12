//! The app's one loading screen: its icon and a spinning ring over the site, from launch until the page is ready.
use std::time::Duration;
use tao::{
    dpi::{PhysicalPosition, PhysicalSize},
    event_loop::EventLoopWindowTarget,
    platform::windows::{WindowBuilderExtWindows, WindowExtWindows},
    window::{RGBA, Window, WindowBuilder},
};
use webview2_com::{
    Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_WEB_ERROR_STATUS, COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED,
        ICoreWebView2NavigationCompletedEventArgs2,
    },
    NavigationCompletedEventHandler,
};
use windows::{
    Win32::{
        Foundation::{COLORREF, HWND, RECT},
        Graphics::Gdi::*,
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{DI_NORMAL, DrawIconEx, HICON, IMAGE_ICON, LR_DEFAULTCOLOR, LoadImageW, SetTimer},
    },
    core::{Interface, PCWSTR},
};
use wry::{WebView, WebViewExtWindows};

/// The window colour (main.rs BG).
const BG: [u8; 3] = [22, 20, 18];

/// A window owned by `owner`, so above its WebViews (no taskbar button, no focus). `top`: physical px left
/// uncovered for the title bar. Dropping it closes it.
pub fn open<T>(owner: &Window, target: &EventLoopWindowTarget<T>, bg: RGBA, top: i32) -> Window {
    let window = WindowBuilder::new()
        .with_decorations(false)
        .with_undecorated_shadow(false)
        .with_resizable(false)
        .with_skip_taskbar(true)
        .with_focused(false)
        .with_owner_window(owner.hwnd() as _)
        .with_background_color(bg)
        .build(target)
        .expect("splash window");
    place(&window, owner, top);
    let hwnd = HWND(window.hwnd() as _);
    // A Windows timer, not the event loop: it also fires while WebView2 is still starting.
    unsafe {
        SetTimer(Some(hwnd), 1, 15, Some(tick));
        draw(hwnd, 0);
    }
    window
}

/// Covers the owner's area below the title bar.
pub fn place(splash: &Window, owner: &Window, top: i32) {
    let (p, s) = (owner.inner_position().unwrap_or_default(), owner.inner_size());
    splash.set_outer_position(PhysicalPosition::new(p.x, p.y + top));
    splash.set_inner_size(PhysicalSize::new(s.width, s.height.saturating_sub(top as u32)));
}

/// Calls `done` when the page will never report ready: the network failed, or 15 s passed.
pub fn give_up(webview: &WebView, done: impl Fn() + Clone + Send + 'static) {
    let late = done.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(15));
        late();
    });
    let handler = NavigationCompletedEventHandler::create(Box::new(move |_, args| {
        if let Some(a) = args.and_then(|a| a.cast::<ICoreWebView2NavigationCompletedEventArgs2>().ok()) {
            let (mut http, mut why) = (0, COREWEBVIEW2_WEB_ERROR_STATUS::default());
            unsafe {
                a.HttpStatusCode(&mut http)?;
                a.WebErrorStatus(&mut why)?;
            }
            // No HTTP answer at all (offline, DNS): show the browser's error page.
            if http == 0 && why != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                done();
            }
        }
        Ok(())
    }));
    let mut token = 0i64;
    let _ = unsafe { webview.webview().add_NavigationCompleted(&handler, &mut token) };
}

unsafe extern "system" fn tick(hwnd: HWND, _: u32, _: usize, ms: u32) {
    unsafe { draw(hwnd, ms) }
}

/// Colour of the ring's pixel at (x, y) CSS px from its centre, `k` = screen scale: a 2.5 px wide,
/// round-capped arc of radius 12 starting at `turn` radians, 70% white, anti-aliased.
fn ring(x: f32, y: f32, turn: f32, k: f32) -> [u8; 3] {
    const RADIUS: f32 = 12.0;
    const SWEEP: f32 = 2.0;
    let along = (y.atan2(x) - turn).rem_euclid(std::f32::consts::TAU);
    let off = if along <= SWEEP {
        (x.hypot(y) - RADIUS).abs()
    } else {
        let cap = |a: f32| (x - RADIUS * a.cos()).hypot(y - RADIUS * a.sin());
        cap(turn).min(cap(turn + SWEEP))
    };
    let cover = ((1.25 - off) * k + 0.5).clamp(0.0, 1.0);
    BG.map(|c| c + (cover * 0.7 * f32::from(255 - c)).round() as u8)
}

/// Icon (resource 2, 112 CSS px, centre 20 px above the middle) and the ring below it, composed off screen.
unsafe fn draw(hwnd: HWND, ms: u32) {
    thread_local!(static ICON: std::cell::Cell<isize> = const { std::cell::Cell::new(0) });
    unsafe {
        let mut client = RECT::default();
        if windows::Win32::UI::WindowsAndMessaging::GetClientRect(hwnd, &mut client).is_err() {
            return;
        }
        let k = windows::Win32::UI::HiDpi::GetDpiForWindow(hwnd).max(96) as f32 / 96.0;
        let px = |css: f32| (css * k).round() as i32;
        let (icon, spin) = (px(112.0), px(28.0));
        let (w, h) = (icon, px(176.0));
        let screen = GetDC(Some(hwnd));
        let dc = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(dc, bitmap.into());
        let brush = CreateSolidBrush(COLORREF(u32::from_le_bytes([BG[0], BG[1], BG[2], 0])));
        FillRect(dc, &RECT { left: 0, top: 0, right: w, bottom: h }, brush);

        if ICON.get() == 0 {
            if let Ok(module) = GetModuleHandleW(PCWSTR::null()) {
                if let Ok(i) = LoadImageW(Some(module.into()), PCWSTR(2 as _), IMAGE_ICON, icon, icon, LR_DEFAULTCOLOR) {
                    ICON.set(i.0 as isize);
                }
            }
        }
        let _ = DrawIconEx(dc, 0, 0, HICON(ICON.get() as _), icon, icon, 0, None, DI_NORMAL);

        let turn = (ms % 1600) as f32 / 1600.0 * std::f32::consts::TAU;
        let at = |i: i32| (i as f32 + 0.5) / k - 14.0;
        let pixels: Vec<u32> = (0..spin * spin)
            .map(|i| {
                let [r, g, b] = ring(at(i % spin), at(i / spin), turn, k);
                u32::from_be_bytes([0, r, g, b])
            })
            .collect();
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: spin,
                biHeight: -spin, // top row first
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            },
            ..Default::default()
        };
        SetDIBitsToDevice(dc, (w - spin) / 2, px(148.0), spin as u32, spin as u32, 0, 0, 0, spin as u32, pixels.as_ptr().cast(), &info, DIB_RGB_COLORS);

        let _ = BitBlt(screen, (client.right - w) / 2, client.bottom / 2 - px(76.0), w, h, Some(dc), 0, 0, SRCCOPY);
        SelectObject(dc, old);
        let _ = DeleteObject(brush.into());
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(dc);
        ReleaseDC(Some(hwnd), screen);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_is_an_arc() {
        let on_circle = |a: f32| ring(12.0 * a.cos(), 12.0 * a.sin(), 0.0, 1.0);
        assert_eq!(on_circle(1.0), [185, 185, 184], "on the arc: 70% white");
        assert_eq!(on_circle(4.0), BG, "in the gap");
        assert_eq!(ring(0.0, 0.0, 0.0, 1.0), BG, "hollow");
    }
}
