use tauri::{AppHandle, Manager, Theme, Window};

fn native_theme(value: &str) -> Option<Theme> {
    match value {
        "dark" => Some(Theme::Dark),
        "light" => Some(Theme::Light),
        _ => None,
    }
}

pub fn apply(app: &AppHandle, theme: &str) {
    app.set_theme(native_theme(theme));
    for window in app.windows().values() {
        apply_window(window, theme);
    }
}

pub fn apply_window(window: &Window, theme: &str) {
    if let Err(error) = window.set_theme(native_theme(theme)) {
        eprintln!("同步窗口主题失败：{error}");
    }
    #[cfg(target_os = "macos")]
    if let Some(resolved) = native_theme(theme).or_else(|| window.theme().ok()) {
        sync_background(window, resolved);
    }
}

pub fn apply_saved(window: &Window) {
    match window.state::<crate::AppState>().api.store.settings() {
        Ok(settings) => apply_window(window, &settings.theme),
        Err(error) => eprintln!("读取窗口主题失败：{}", error.message),
    }
}

pub fn sync_background(_window: &Window, _theme: Theme) {
    // macOS titlebar material also depends on the native window background.
    #[cfg(target_os = "macos")]
    {
        let color = match _theme {
            Theme::Dark => tauri::window::Color(22, 23, 25, 255),
            _ => tauri::window::Color(244, 245, 247, 255),
        };
        if let Err(error) = _window.set_background_color(Some(color)) {
            eprintln!("同步窗口背景失败：{error}");
        }
    }
}
