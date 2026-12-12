fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=assets/app.ico");
    println!("cargo:rerun-if-changed=assets/splash.png");
    // Site favicon -> exe icon (resource id 1, also used for the window icon).
    // Site's 192px app icon -> base64, inlined into the splash as a data: URL.
    let png = std::fs::read("assets/splash.png").expect("splash icon");
    let out = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).to_path_buf();
    std::fs::write(out.join("splash.b64"), base64(&png)).expect("splash.b64");
    // ...and as icon resource 2 (an .ico may hold a PNG as is): the window draws it before WebView2 can.
    let mut ico = vec![0, 0, 1, 0, 1, 0, 192, 192, 0, 0, 1, 0, 32, 0];
    ico.extend_from_slice(&(png.len() as u32).to_le_bytes());
    ico.extend_from_slice(&22u32.to_le_bytes());
    ico.extend_from_slice(&png);
    let splash_ico = out.join("splash.ico");
    std::fs::write(&splash_ico, ico).expect("splash.ico");
    downloader(&out);
    winresource::WindowsResource::new()
        .set_icon("assets/app.ico")
        .set_icon_with_id(splash_ico.to_str().expect("path"), "2")
        .compile()
        .expect("icon resource");
}

/// Builds the bundled StreamDownloader with the C# compiler that ships with Windows.
fn downloader(out: &std::path::Path) {
    println!("cargo:rerun-if-changed=downloader");
    let windows = std::env::var("WINDIR").expect("WINDIR");
    let status = std::process::Command::new(format!(r"{windows}\Microsoft.NET\Framework64\v4.0.30319\csc.exe"))
        .args(["/nologo", "/codepage:65001", "/target:winexe", "/optimize+", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", r"/win32icon:downloader\app.ico"])
        .arg(format!("/out:{}", out.join("StreamDownloader.exe").display()))
        .arg(r"downloader\*.cs")
        .status()
        .expect("csc.exe");
    assert!(status.success(), "StreamDownloader did not compile");
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            s.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    s
}
