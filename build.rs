fn main() {
    // Site favicon -> exe icon (resource id 1, also used for the window icon).
    winresource::WindowsResource::new()
        .set_icon("assets/app.ico")
        .compile()
        .expect("icon resource");
}
