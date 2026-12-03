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
    // set_theme is queued by the runtime. Refresh the frame afterwards on the UI thread.
    let target = window.clone();
    if let Err(error) = window.run_on_main_thread(move || {
        if let Ok(resolved) = target.theme() { sync_background(&target, resolved); }
    }) { eprintln!("刷新窗口主题失败：{error}"); }
}

pub fn apply_saved(window: &Window) {
    match window.state::<crate::AppState>().api.store.settings() {
        Ok(settings) => apply_window(window, &settings.theme),
        Err(error) => eprintln!("读取窗口主题失败：{}", error.message),
    }
}

pub fn sync_background(_window: &Window, _theme: Theme) {
    #[cfg(windows)]
    if let Ok(hwnd) = _window.hwnd() {
        use windows::Win32::{
            Graphics::{Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR}, Gdi::{RedrawWindow, RDW_FRAME, RDW_INVALIDATE, RDW_UPDATENOW}},
            UI::WindowsAndMessaging::{SetWindowPos, SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_NOACTIVATE},
        };
        let (background, text): (u32, u32) = if _theme == Theme::Dark { (0x00191716, 0x00f7f5f4) } else { (0x00f7f5f4, 0x00191716) };
        unsafe {
            // Windows 11 supports explicit caption colors; Windows 10 keeps Tauri's native theme.
            let _ = DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR, &background as *const _ as _, 4);
            let _ = DwmSetWindowAttribute(hwnd, DWMWA_TEXT_COLOR, &text as *const _ as _, 4);
            let _ = SetWindowPos(hwnd, None, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
            let _ = RedrawWindow(Some(hwnd), None, None, RDW_FRAME | RDW_INVALIDATE | RDW_UPDATENOW);
        }
    }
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
