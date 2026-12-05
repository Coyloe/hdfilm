//! The app's icon while WebView2 starts (~2 s of nothing otherwise).
use tao::{
    dpi::{PhysicalPosition, PhysicalSize},
    event_loop::EventLoopWindowTarget,
    platform::windows::{WindowBuilderExtWindows, WindowExtWindows},
    window::{RGBA, Window, WindowBuilder},
};

/// A small window owned by `owner` (so above its WebView, no taskbar button, no focus) carrying the icon exactly where
/// the page's splash draws the same one (112 CSS px, centre -20): it is closed once the page has painted its splash.
pub fn open<T>(owner: &Window, target: &EventLoopWindowTarget<T>, bg: RGBA) -> Window {
    let k = owner.scale_factor();
    let size = (112.0 * k).round() as i32;
    let (p, s) = (owner.inner_position().unwrap_or_default(), owner.inner_size());
    let window = WindowBuilder::new()
        .with_decorations(false)
        .with_undecorated_shadow(false)
        .with_resizable(false)
        .with_skip_taskbar(true)
        .with_focused(false)
        .with_owner_window(owner.hwnd() as _)
        .with_background_color(bg)
        .with_inner_size(PhysicalSize::new(size, size))
        .with_position(PhysicalPosition::new(
            p.x + s.width as i32 / 2 - size / 2,
            p.y + s.height as i32 / 2 - (76.0 * k).round() as i32,
        ))
        .build(target)
        .expect("splash window");
    paint(&window);
    window
}

/// Draws the icon (resource 2) filling the splash window.
pub fn paint(window: &Window) {
    use windows::{
        Win32::{
            Foundation::HWND,
            Graphics::Gdi::{GetDC, ReleaseDC, UpdateWindow},
            System::LibraryLoader::GetModuleHandleW,
            UI::WindowsAndMessaging::{DI_NORMAL, DestroyIcon, DrawIconEx, HICON, IMAGE_ICON, LR_DEFAULTCOLOR, LoadImageW},
        },
        core::PCWSTR,
    };
    let hwnd = HWND(window.hwnd() as _);
    let size = window.inner_size().width as i32;
    unsafe {
        let _ = UpdateWindow(hwnd); // background first, or it is painted over the icon
        let Ok(module) = GetModuleHandleW(PCWSTR::null()) else { return };
        let Ok(icon) = LoadImageW(Some(module.into()), PCWSTR(2 as _), IMAGE_ICON, size, size, LR_DEFAULTCOLOR) else { return };
        let icon = HICON(icon.0);
        let dc = GetDC(Some(hwnd));
        let _ = DrawIconEx(dc, 0, 0, icon, size, size, 0, None, DI_NORMAL);
        ReleaseDC(Some(hwnd), dc);
        let _ = DestroyIcon(icon);
    }
}
