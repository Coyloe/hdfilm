fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=assets/app.ico");
    println!("cargo:rerun-if-changed=assets/splash.png");
    // Site favicon -> exe icon (resource id 1, also used for the window icon).
    winresource::WindowsResource::new()
        .set_icon("assets/app.ico")
        .compile()
        .expect("icon resource");
    // Site's 192px app icon -> base64, inlined into the splash as a data: URL.
    let png = std::fs::read("assets/splash.png").expect("splash icon");
    let out = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("splash.b64");
    std::fs::write(out, base64(&png)).expect("splash.b64");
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
