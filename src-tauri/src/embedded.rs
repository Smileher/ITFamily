use crate::{auth, error::{AppError, Result}, AppState};
use serde::Deserialize;
use tauri::{AppHandle, Manager, State, Webview, WebviewBuilder, WebviewUrl};
use url::Url;

static GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Deserialize)]
pub struct Bounds { x: f64, y: f64, width: f64, height: f64 }

fn page_url(kind: &str) -> Result<Url> {
    let raw = match kind {
        "mall" => "https://mall.ithome.com/",
        "assets" => "https://m.ithome.com/fund/my?hidemenu=1&night=0&amoled=0",
        "tasks" => "https://img.ithome.com/app/newmy/apppage/user/signin.html?hidemenu=1",
        "contributions" => "https://img.ithome.com/app/commonlist/index.html?page=home&title=%E6%88%91%E7%9A%84%E6%8A%95%E7%A8%BF&hidemenu=1",
        "feedback" => "https://img.ithome.com/app/errorfeedback/index.html?hidemenu=1",
        _ => return Err(AppError::new("validation", "内置页面无效")),
    };
    Url::parse(raw).map_err(AppError::storage)
}

pub fn close(app: &AppHandle) -> Result<()> {
    if let Some(view) = app.get_webview("official-content") { view.close().map_err(AppError::storage)?; }
    Ok(())
}

#[tauri::command]
pub async fn embedded_official(window: Webview, app: AppHandle, state: State<'_, AppState>, action: String, kind: String, bounds: Option<Bounds>) -> Result<()> {
    crate::local(&window)?;
    let _gate = GATE.lock().await;
    if action == "close" { return close(&app); }
    if action == "reload" {
        return app.get_webview("official-content").ok_or_else(|| AppError::new("page", "页面已关闭"))?.reload().map_err(AppError::storage);
    }
    if !["open", "resize"].contains(&action.as_str()) { return Err(AppError::new("validation", "页面操作无效")); }
    let bounds = bounds.ok_or_else(|| AppError::new("validation", "页面区域缺失"))?;
    let parent = window.window();
    let size = parent.inner_size().map_err(AppError::storage)?.to_logical::<f64>(parent.scale_factor().map_err(AppError::storage)?);
    if ![bounds.x, bounds.y, bounds.width, bounds.height].iter().all(|v| v.is_finite()) || bounds.x < 0.0 || bounds.y < 0.0 || bounds.width < 1.0 || bounds.height < 1.0 || bounds.x + bounds.width > size.width + 2.0 || bounds.y + bounds.height > size.height + 2.0 {
        return Err(AppError::new("validation", "页面区域超出窗口"));
    }
    let position = tauri::LogicalPosition::new(bounds.x, bounds.y);
    let size = tauri::LogicalSize::new(bounds.width, bounds.height);
    if action == "resize" {
        if let Some(view) = app.get_webview("official-content") {
            view.set_bounds(tauri::Rect { position: position.into(), size: size.into() }).map_err(AppError::storage)?;
        }
        return Ok(());
    }
    let url = page_url(&kind)?;
    if !["mall", "feedback"].contains(&kind.as_str()) && state.api.auth.profile()?.id == 0 { return Err(AppError::new("login", "请先登录账号")); }
    close(&app)?;
    let view = parent.add_child(WebviewBuilder::new("official-content", WebviewUrl::External(url))
        .incognito(true).devtools(false)
        .initialization_script(include_str!("window-shortcuts.js"))
        .on_navigation(|url| url.scheme() == "https" && url.host_str().is_some_and(auth::official_host))
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny), position, size).map_err(AppError::storage)?;
    crate::restrict_webview(&view).map_err(AppError::storage)?;
    // Cookies go only to the official browser context; local IPC remains denied.
    for cookie in state.api.auth.session()?.cookies {
        view.set_cookie(tauri::webview::Cookie::build((cookie.name, cookie.value)).domain(cookie.domain).path(cookie.path).secure(cookie.secure).build()).map_err(AppError::storage)?;
    }
    view.reload().map_err(AppError::storage)
}

#[cfg(test)]
mod tests {
    #[test]
    fn embedded_urls_are_fixed_official_pages() {
        for kind in ["mall", "assets", "tasks", "contributions", "feedback"] { assert!(crate::auth::official_host(super::page_url(kind).unwrap().host_str().unwrap())); }
        assert!(super::page_url("https://other.example/").is_err());
    }
}
