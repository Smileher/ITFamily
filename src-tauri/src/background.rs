use crate::{error::{AppError, Result}, AppState};
use std::sync::{atomic::{AtomicBool, Ordering}, Mutex};
use tauri::{menu::{Menu, MenuItem}, tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent}, AppHandle, Emitter, Manager, RunEvent, WebviewWindowBuilder};

#[derive(Default)]
pub struct BackgroundState {
    windows: Mutex<WindowState>,
    quitting: AtomicBool,
    exit_authorized: AtomicBool,
}

#[derive(Default)]
struct WindowState {
    destroying: bool,
    opening: bool,
    reopen: bool,
    target: Option<String>,
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "打开 ITFamily", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "notifications", "通知设置", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出客户端（停止通知）", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &settings, &quit])?;
    let icon = app.default_window_icon().cloned()
        .ok_or_else(|| tauri::Error::AssetNotFound("应用托盘图标".into()))?;
    TrayIconBuilder::with_id("background")
        .icon(icon)
        .tooltip("ITFamily · 后台通知")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "linux"))
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app, None),
            "notifications" => show_main(app, Some("settings:notifications".into())),
            "quit" => request_exit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(event, TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }) {
                show_main(tray.app_handle(), None);
            }
        })
        .build(app)?;
    Ok(())
}

// Notification targets stay in Rust until the rebuilt page has registered its listener.
pub fn show_main(app: &AppHandle, target: Option<String>) {
    {
        let state = app.state::<BackgroundState>();
        let mut windows = match state.windows.lock() {
            Ok(windows) => windows,
            Err(error) => { eprintln!("无法保存通知跳转：{error}"); return; }
        };
        if let Some(target) = target { windows.target = Some(target); }
        if windows.destroying { windows.reopen = true; return; }
        if windows.opening { return; }
        windows.opening = true;
    }
    let handle = app.clone();
    // WebView2 creation waits for the UI event loop; never block that loop while rebuilding.
    // Serialize notification, tray and single-instance requests before scheduling the worker.
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = ensure_main(&handle) { eprintln!("无法打开客户端：{}", error.message); }
        if let Ok(mut windows) = handle.state::<BackgroundState>().windows.lock() { windows.opening = false; }
    });
}

fn ensure_main(app: &AppHandle) -> Result<()> {
    crate::diagnostics::record("window_open", serde_json::json!({}));
    {
        let state = app.state::<BackgroundState>();
        let mut windows = state.windows.lock().map_err(AppError::storage)?;
        if windows.destroying {
            windows.reopen = true;
            return Ok(());
        }
    }
    let main = match app.get_window("main") {
        Some(main) => main,
        None => {
            let config = app.config().app.windows.iter().find(|window| window.label == "main")
                .ok_or_else(|| AppError::new("window", "主窗口配置缺失"))?;
            let window = WebviewWindowBuilder::from_config(app, config).map_err(AppError::storage)?
                .title(format!("ITFamily · IT之家第三方客户端 · 非官方 · v{}", app.package_info().version))
                .build().map_err(AppError::storage)?;
            let webview: &tauri::Webview = window.as_ref();
            crate::restrict_webview(webview).map_err(AppError::storage)?;
            crate::appearance::apply_saved(&webview.window());
            #[cfg(windows)]
            if crate::window_state::restore(&webview.window()).is_err() {
                eprintln!("窗口位置无法恢复，已使用默认布局");
            }
            webview.window().clone()
        }
    };
    main.unminimize().map_err(AppError::storage)?;
    main.show().map_err(AppError::storage)?;
    main.set_focus().map_err(AppError::storage)?;
    app.emit_to("main", "notification-open", ()).map_err(AppError::storage)
}

pub fn take_target(app: &AppHandle) -> Result<Option<String>> {
    app.state::<BackgroundState>().windows.lock().map_err(AppError::storage)
        .map(|mut windows| windows.target.take())
}

pub async fn close_main(app: AppHandle) -> Result<()> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || { let _ = sender.send(close_on_main_thread(&handle)); })
        .map_err(AppError::storage)?;
    receiver.await.map_err(AppError::storage)?
}

fn close_on_main_thread(app: &AppHandle) -> Result<()> {
    let state = app.state::<BackgroundState>();
    let settings = app.state::<AppState>().api.store.settings()?;
    let stay = settings.notifications_enabled && settings.background_notifications && !state.quitting.load(Ordering::SeqCst);
    crate::diagnostics::record("window_close", serde_json::json!({"background":stay}));
    if stay && app.tray_by_id("background").is_none() {
        return Err(AppError::new("background", "后台入口不可用，请在通知设置中关闭后台运行后重试"));
    }
    #[cfg(windows)]
    if let Some(main) = app.get_window("main") {
        crate::window_state::save(&main)?;
    }
    crate::embedded::close(app)?;
    for (label, window) in app.webview_windows() {
        if label != "main" { window.destroy().map_err(AppError::storage)?; }
    }
    if stay {
        if let Some(main) = app.get_window("main") {
            state.windows.lock().map_err(AppError::storage)?.destroying = true;
            if let Err(error) = main.destroy() {
                state.windows.lock().map_err(AppError::storage)?.destroying = false;
                return Err(AppError::storage(error));
            }
        }
    } else {
        state.exit_authorized.store(true, Ordering::SeqCst);
        app.exit(0);
    }
    Ok(())
}

fn request_exit(app: &AppHandle) {
    app.state::<BackgroundState>().quitting.store(true, Ordering::SeqCst);
    if let Some(main) = app.get_window("main") {
        // Closing the live page first preserves its existing draft/settings flush.
        if let Err(error) = main.close() { eprintln!("无法关闭客户端：{error}"); }
    } else {
        app.state::<BackgroundState>().exit_authorized.store(true, Ordering::SeqCst);
        app.exit(0);
    }
}

pub fn on_event(app: &AppHandle, event: &RunEvent) {
    match event {
        RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == "main" => {
            let reopen = match app.state::<BackgroundState>().windows.lock() {
                Ok(mut windows) => { windows.destroying = false; std::mem::take(&mut windows.reopen) }
                Err(error) => { eprintln!("窗口状态清理失败：{error}"); false }
            };
            if reopen { show_main(app, None); }
        }
        RunEvent::ExitRequested { code, api, .. } => {
            let state = app.state::<BackgroundState>();
            if state.exit_authorized.load(Ordering::SeqCst) { return; }
            if code.is_some() {
                api.prevent_exit();
                request_exit(app);
            } else if app.state::<AppState>().api.store.settings()
                .is_ok_and(|settings| settings.notifications_enabled && settings.background_notifications)
                && app.tray_by_id("background").is_some()
            {
                api.prevent_exit();
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_main(app, None),
        _ => {}
    }
}
