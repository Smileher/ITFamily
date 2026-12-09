mod api;
mod account;
mod auth;
mod community;
mod circle_media;
mod background;
mod appearance;
mod diagnostics;
mod desktop;
mod embedded;
mod error;
mod models;
mod notices;
mod news;
mod store;
mod updater;
#[cfg(windows)]
mod window_state;

use api::{canonical_url, Api};
use auth::{Auth, Session};
use error::{AppError, Result};
use models::{Article, Bootstrap, Cached, LocalStats, NewsItem, Profile, Settings};
use serde_json::Value;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use url::Url;
#[cfg(windows)]
use windows_core::Interface;
#[cfg(windows)]
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};

struct AppState {
    api: Arc<Api>,
    warnings: Vec<String>,
    notices: tokio::sync::Mutex<notices::NoticeState>,
    notice_status: std::sync::Mutex<Value>,
    notice_wake: tokio::sync::Notify,
    update_lock: tokio::sync::Mutex<()>,
}

async fn deliver_notice(app: AppHandle, title: String, body: String, image: Option<String>, target: String) -> Result<()> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || { let _ = sender.send(desktop::show_notice(&handle, &title, &body, image.as_deref(), &target)); }).map_err(AppError::storage)?;
    receiver.await.map_err(AppError::storage)?
}
fn local(window: &tauri::Webview) -> Result<()> {
    // WebviewWindow injection rejects the main view once it hosts a child.
    // Keep IPC arguments unchanged and authorize the caller by webview label.
    if window.label() == "main" {
        Ok(())
    } else {
        Err(AppError::new("permission", "仅允许本地应用窗口执行该操作"))
    }
}

#[tauri::command]
async fn share_article(window: tauri::Webview, id: u64, title: String) -> Result<()> {
    local(&window)?;
    api::validate_id(id)?;
    if title.trim().is_empty() || title.chars().count() > 500 { return Err(AppError::new("validation", "分享标题无效")); }
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let current = window.window();
    window.run_on_main_thread(move || { let _ = sender.send(desktop::share_article(&current, title, canonical_url(id))); }).map_err(AppError::storage)?;
    receiver.await.map_err(AppError::storage)?
}

fn restrict_webview(window: &tauri::Webview) -> tauri::Result<()> {
    #[cfg(windows)]
    window.with_webview(|webview| unsafe {
        let configure = || -> std::result::Result<(), _> {
            let settings = webview.controller().CoreWebView2()?.Settings()?;
            settings.SetAreDefaultContextMenusEnabled(false)?;
            settings.SetAreDevToolsEnabled(false)
        };
        if configure().is_err() {
            eprintln!("无法应用 WebView2 菜单设置，继续使用页面快捷键限制");
        }
        // Low asks WebView2 to discard caches more eagerly; it is not a RAM cap.
        // QueryInterface keeps older runtimes compatible. Debug builds allow a
        // normal-policy benchmark using exactly the same executable and UI.
        if let Ok(core) = webview.controller().CoreWebView2() {
            if let Ok(memory) = core.cast::<ICoreWebView2_19>() {
                let target = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW;
                #[cfg(debug_assertions)]
                let target = if std::env::var("ITHOME_MEMORY_POLICY").as_deref() == Ok("normal") {
                    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                } else { target };
                let mut actual = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL;
                if memory.SetMemoryUsageTargetLevel(target).is_ok()
                    && memory.MemoryUsageTargetLevel(&mut actual).is_ok()
                {
                    #[cfg(debug_assertions)]
                    eprintln!("ITHome WebView memory target: {}", actual.0);
                }
            }
        }
    })?;
    Ok(())
}

#[tauri::command]
fn bootstrap(window: tauri::Webview, state: State<'_, AppState>) -> Result<Bootstrap> {
    local(&window)?;
    let mut warnings = state.warnings.clone();
    let settings = state.api.store.settings().unwrap_or_else(|e| {
        warnings.push(e.message);
        Settings::default()
    });
    Ok(Bootstrap {
        settings,
        profile: state.api.auth.profile()?,
        channel: diagnostics::channel().into(),
        version: env!("CARGO_PKG_VERSION").into(),
        warnings,
    })
}
#[tauri::command]
async fn get_news(
    window: tauri::Webview,
    state: State<'_, AppState>,
    channel: String,
    cursor: Option<String>,
    refresh: bool,
) -> Result<Cached<Vec<NewsItem>>> {
    local(&window)?;
    state.api.news(&channel, cursor.as_deref(), refresh).await
}
#[tauri::command]
async fn get_deals(
    window: tauri::Webview,
    state: State<'_, AppState>,
    refresh: bool,
) -> Result<Cached<Vec<NewsItem>>> {
    local(&window)?;
    state.api.deals(refresh).await
}
#[tauri::command]
async fn message_data(window: tauri::Webview, state: State<'_, AppState>, kind: String, id: i32, page: u32, cursor: u64, stamp: String) -> Result<Value> {
    local(&window)?;
    state.api.message_data(&kind, id, page, cursor, &stamp).await
}
#[tauri::command]
async fn circle_action(window: tauri::Webview, state: State<'_, AppState>, kind: String, id: u64, reply: u64, topic: u64, body: String, enabled: bool, compose: Option<circle_media::CircleCompose>) -> Result<Value> {
    local(&window)?;
    if let Some(compose) = compose {
        state.api.circle_action_rich(&kind, id, reply, topic, &body, enabled, Some(&compose)).await
    } else {
        state.api.circle_action(&kind, id, reply, topic, &body, enabled).await
    }
}

#[tauri::command]
fn import_circle_image(window: tauri::Webview, state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> Result<circle_media::CircleImage> {
    local(&window)?;
    let account = request.headers().get("x-ithome-account").and_then(|value| value.to_str().ok()).and_then(|value| value.parse().ok())
        .ok_or_else(|| AppError::new("validation", "图片缺少账号信息"))?;
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => state.api.import_circle_image(bytes, account),
        _ => Err(AppError::new("validation", "图片数据格式无效")),
    }
}

#[tauri::command]
async fn import_circle_file(window: tauri::Webview, state: State<'_, AppState>, path: String, account: u64) -> Result<circle_media::CircleImage> {
    local(&window)?;
    let api = state.api.clone();
    tokio::task::spawn_blocking(move || {
        if std::fs::metadata(&path).map_err(AppError::storage)?.len() > 20 * 1024 * 1024 {
            return Err(AppError::new("validation", "图片超过客户端单张 20 MB 上限"));
        }
        api.import_circle_image(&std::fs::read(path).map_err(AppError::storage)?, account)
    }).await.map_err(AppError::storage)?
}

#[tauri::command]
async fn circle_image_data(window: tauri::Webview, state: State<'_, AppState>, id: String, account: u64) -> Result<tauri::ipc::Response> {
    local(&window)?;
    let api = state.api.clone();
    let bytes = tokio::task::spawn_blocking(move || api.read_circle_image(account, &id)).await.map_err(AppError::storage)??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn upload_circle_image(window: tauri::Webview, state: State<'_, AppState>, id: String, account: u64) -> Result<Value> {
    local(&window)?;
    state.api.upload_circle_image(account, &id).await
}
#[tauri::command]
async fn device_tail(window: tauri::Webview, state: State<'_, AppState>, mode: String) -> Result<Value> {
    local(&window)?;
    state.api.device_tail(&mode).await
}
#[tauri::command]
async fn badge_counts(window: tauri::Webview, state: State<'_, AppState>) -> Result<Value> {
    local(&window)?;
    state.api.badge_counts().await
}
#[tauri::command]
async fn message_read(window: tauri::Webview, state: State<'_, AppState>, kind: String, id: i32) -> Result<()> {
    local(&window)?;
    state.api.message_read(&kind, id).await
}
#[tauri::command]
async fn notice_sync(window: tauri::Webview, app: AppHandle, state: State<'_, AppState>, date: String) -> Result<Value> {
    local(&window)?;
    notices::sync(&app, &state, &date).await
}
#[tauri::command]
fn notice_status(window: tauri::Webview, state: State<'_, AppState>) -> Result<Value> {
    local(&window)?;
    state.notice_wake.notify_one();
    let status = state.notice_status.lock().map_err(AppError::storage)?.clone();
    let account = state.api.auth.profile()?.id;
    if status["account"].as_u64() == Some(account) { Ok(status) }
    else { let mut empty = notices::empty_status(); empty["account"] = account.into(); Ok(empty) }
}
#[tauri::command]
fn take_notification_target(window: tauri::Webview, app: AppHandle) -> Result<Option<String>> {
    local(&window)?;
    background::take_target(&app)
}
#[tauri::command]
async fn close_main(window: tauri::Webview, app: AppHandle) -> Result<()> {
    local(&window)?;
    background::close_main(app).await
}
#[tauri::command]
async fn test_notification(window: tauri::Webview, app: AppHandle, state: State<'_, AppState>, kind: Option<String>, delayed: Option<bool>) -> Result<()> {
    local(&window)?;
    let kind = kind.as_deref().unwrap_or("messages");
    if !["news", "news-replies", "circle-replies", "messages"].contains(&kind) {
        return Err(AppError::new("validation", "通知测试类型无效"));
    }
    let (title, body, image, target) = if kind == "news" {
        let date = chrono::Local::now().format("%Y-%m-%d").to_string();
        let news = state.api.pushed_news(&date).await?;
        let post = news.first().ok_or_else(|| AppError::new("notification", "今日暂无官方推送新闻，可先测试回复或系统消息通知"))?;
        let image = notices::image_uri(&state.api, post["image"].as_str().unwrap_or("")).await;
        (format!("[测试] {}", post["title"].as_str().unwrap_or("官方新闻")), "这是一条通知测试，点击打开这篇真实官方新闻。".into(), image, format!("news:{}", post["id"]))
    } else {
        let (title, tab) = match kind {
            "news-replies" => ("新闻回复通知测试", "news-replies"),
            "circle-replies" => ("圈子回复通知测试", "circle-replies"),
            _ => ("会话与系统消息通知测试", "conversations"),
        };
        (format!("[测试] {title}"), "发送测试本身不会修改账号消息。点击后打开对应消息分类，已读行为遵循消息中心设置。".into(), None, format!("messages:{tab}"))
    };
    if delayed.unwrap_or(false) {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(8)).await;
            let result = deliver_notice(app.clone(), title, body, image, target).await;
            let text = match result { Ok(()) => "测试通知已交给系统，请检查通知中心并点击验证跳转".to_owned(), Err(error) => error.message };
            if let Ok(mut status) = app.state::<AppState>().notice_status.lock() {
                status["testResult"] = text.clone().into();
            }
            let _ = app.emit_to("main", "notification-test-result", text);
        });
        Ok(())
    } else { deliver_notice(app, title, body, image, target).await }
}
#[tauri::command]
async fn user_data(window: tauri::Webview, state: State<'_, AppState>, kind: String, id: u64, page: u32, cursor: u64) -> Result<Value> {
    local(&window)?;
    state.api.user_data(&kind, id, page, cursor).await
}
#[tauri::command]
async fn account_data(window: tauri::Webview, state: State<'_, AppState>, kind: String, page: u32, cursor: u64) -> Result<Value> {
    local(&window)?;
    state.api.account_data(&kind, page, cursor).await
}
#[tauri::command]
async fn account_action(window: tauri::Webview, state: State<'_, AppState>, kind: String, id: u64) -> Result<()> {
    local(&window)?;
    state.api.account_action(&kind, id).await
}
#[tauri::command]
async fn validate_session(window: tauri::Webview, state: State<'_, AppState>) -> Result<Profile> {
    local(&window)?;
    let generation = state.api.auth.generation.load(std::sync::atomic::Ordering::SeqCst);
    let session = state.api.auth.session()?;
    if session.profile.id == 0 { return Ok(session.profile); }
    let news = state.api.news("news", None, false).await?;
    let id = news.data.first().ok_or_else(|| AppError::new("network", "暂时无法验证登录"))?.id;
    let profile = state.api.verify_cookies(&session.cookies, id).await?;
    state.api.auth.ensure_generation(generation)?;
    Ok(profile)
}
#[tauri::command]
async fn get_circle(
    window: tauri::Webview,
    state: State<'_, AppState>,
    kind: String,
    id: u64,
    page: u32,
    menu: u64,
    stamp: String,
    refresh: bool,
) -> Result<Cached<Value>> {
    local(&window)?;
    state.api.circle(&kind, id, page, menu, &stamp, refresh).await
}
#[tauri::command]
async fn get_article(
    window: tauri::Webview,
    state: State<'_, AppState>,
    id: u64,
    refresh: bool,
) -> Result<Cached<Article>> {
    local(&window)?;
    let value = state.api.article(id, refresh).await?;
    state
        .api
        .store
        .put_item("local", "history", &id.to_string(), &value.data.item)?;
    Ok(value)
}
#[tauri::command]
async fn get_comments(
    window: tauri::Webview,
    state: State<'_, AppState>,
    id: u64,
    cursor: u64,
    earliest: bool,
) -> Result<Value> {
    local(&window)?;
    state.api.comments(id, cursor, earliest).await
}
#[tauri::command]
async fn get_children(
    window: tauri::Webview,
    state: State<'_, AppState>,
    id: u64,
    comment: u64,
) -> Result<Value> {
    local(&window)?;
    state.api.children(id, comment).await
}
#[tauri::command]
async fn submit_comment(
    window: tauri::Webview,
    state: State<'_, AppState>,
    id: u64,
    reply: u64,
    body: String,
) -> Result<Value> {
    local(&window)?;
    state.api.submit(id, reply, &body).await
}
#[tauri::command]
async fn vote_comment(
    window: tauri::Webview,
    state: State<'_, AppState>,
    id: u64,
    cancel: bool,
    r#type: Option<u8>,
) -> Result<Value> {
    local(&window)?;
    state.api.vote(id, cancel, r#type.unwrap_or(1)).await
}
#[tauri::command]
async fn search_news(
    window: tauri::Webview,
    state: State<'_, AppState>,
    keyword: String,
) -> Result<Vec<NewsItem>> {
    local(&window)?;
    state.api.search(&keyword).await
}
#[tauri::command]
fn local_items(
    window: tauri::Webview,
    state: State<'_, AppState>,
    kind: String,
) -> Result<Vec<Value>> {
    local(&window)?;
    if !["favorite", "history"].contains(&kind.as_str()) {
        return Err(AppError::new("validation", "记录类型无效"));
    }
    state.api.store.list("local", &kind)
}
#[tauri::command]
fn toggle_favorite(
    window: tauri::Webview,
    state: State<'_, AppState>,
    item: NewsItem,
    enabled: bool,
) -> Result<()> {
    local(&window)?;
    api::validate_id(item.id)?;
    if enabled {
        state
            .api
            .store
            .put_item("local", "favorite", &item.id.to_string(), &item)
    } else {
        state
            .api
            .store
            .delete_item("local", "favorite", &item.id.to_string())
    }
}
#[tauri::command]
fn get_drafts(window: tauri::Webview, state: State<'_, AppState>) -> Result<Vec<Value>> {
    local(&window)?;
    state.api.store.drafts(&state.api.auth.scope()?)
}
#[tauri::command]
fn get_circle_draft(window: tauri::Webview, state: State<'_, AppState>, id: u64, reply: u64, topic: u64) -> Result<String> {
    local(&window)?;
    state.api.store.item(&state.api.auth.scope()?, "circle-draft", &format!("{id}:{reply}:{topic}"))?
        .map(|v| serde_json::from_str(&v).map_err(AppError::storage)).unwrap_or(Ok(String::new()))
}
#[tauri::command]
fn save_circle_draft(window: tauri::Webview, state: State<'_, AppState>, id: u64, reply: u64, topic: u64, body: String, account: u64) -> Result<()> {
    local(&window)?;
    if state.api.auth.profile()?.id != account {
        return Err(AppError::new("session_changed", "账号已变化，草稿未写入其他账号"));
    }
    if body.len() > 100_000 { return Err(AppError::new("validation", "草稿过长")); }
    let scope = format!("user:{account}");
    let key = format!("{id}:{reply}:{topic}");
    if body.is_empty() { state.api.store.delete_item(&scope, "circle-draft", &key) }
    else { state.api.store.put_item(&scope, "circle-draft", &key, &body) }
}
#[tauri::command]
fn get_draft(
    window: tauri::Webview,
    state: State<'_, AppState>,
    id: u64,
    reply: u64,
) -> Result<String> {
    local(&window)?;
    let value =
        state
            .api
            .store
            .item(&state.api.auth.scope()?, "draft", &format!("{id}:{reply}"))?;
    value
        .map(|v| serde_json::from_str(&v).map_err(AppError::storage))
        .unwrap_or(Ok(String::new()))
}
#[tauri::command]
fn save_draft(
    window: tauri::Webview,
    state: State<'_, AppState>,
    id: u64,
    reply: u64,
    body: String,
    account: u64,
) -> Result<()> {
    local(&window)?;
    if state.api.auth.profile()?.id != account {
        return Err(AppError::new(
            "session_changed",
            "账号已变化，草稿未写入其他账号",
        ));
    }
    if body.len() > 100_000 {
        return Err(AppError::new("validation", "草稿过长"));
    }
    let scope = format!("user:{account}");
    let key = format!("{id}:{reply}");
    if body.is_empty() {
        state.api.store.delete_item(&scope, "draft", &key)
    } else {
        state.api.store.put_item(&scope, "draft", &key, &body)
    }
}
#[tauri::command]
async fn save_settings(
    window: tauri::Webview,
    state: State<'_, AppState>,
    settings: Settings,
) -> Result<Settings> {
    local(&window)?;
    let _write = state.api.writes.lock().await;
    settings.validate()?;
    let previous = state.api.store.settings()?;
    state
        .api
        .store
        .trim_cache(settings.cache_limit_mb as u64 * 1024 * 1024, false)?;
    state.api.store.save_settings(&settings)?;
    let session = state.api.auth.session()?;
    if session.profile.id > 0 {
        if let Err(error) =
            state
                .api
                .auth
                .replace(&state.api.store.root, session, settings.remember_login)
        {
            state
                .api
                .store
                .save_settings(&previous)
                .map_err(|rollback| {
                    AppError::new(
                        "storage",
                        format!("{}；配置恢复失败：{}", error.message, rollback.message),
                    )
                })?;
            return Err(error);
        }
    }
    if settings.theme != previous.theme { appearance::apply(window.app_handle(), &settings.theme); }
    state.notice_wake.notify_one();
    Ok(settings)
}
#[tauri::command]
fn reset_settings(window: tauri::Webview, state: State<'_, AppState>) -> Result<Settings> {
    local(&window)?;
    let value = state.api.store.reset_settings()?;
    state
        .api
        .auth
        .replace(&state.api.store.root, state.api.auth.session()?, false)?;
    state.notice_wake.notify_one();
    appearance::apply(window.app_handle(), &value.theme);
    Ok(value)
}
#[tauri::command]
fn get_stats(window: tauri::Webview, state: State<'_, AppState>) -> Result<LocalStats> {
    local(&window)?;
    state.api.store.stats()
}
#[tauri::command]
async fn clear_data(window: tauri::Webview, state: State<'_, AppState>, kind: String) -> Result<()> {
    local(&window)?;
    let store = state.api.store.clone();
    let scope = state.api.auth.scope()?;
    tokio::task::spawn_blocking(move || match kind.as_str() {
        "cache" => store.trim_cache(0, true),
        "history" => store.clear_kind("local", "history"),
        "draft" => {
            store.clear_kind(&scope, "draft")?;
            store.clear_kind(&scope, "circle-draft")?;
            store.clear_kind(&scope, "circle-upload")?;
            if let Some(account) = scope.strip_prefix("user:").filter(|value| value.bytes().all(|ch| ch.is_ascii_digit())) {
                let attachments = store.root.join("circle-attachments").join(account);
                if attachments.is_dir() { std::fs::remove_dir_all(attachments).map_err(AppError::storage)?; }
            }
            Ok(())
        },
        _ => Err(AppError::new("validation", "不支持的数据清理类型")),
    })
    .await
    .map_err(AppError::storage)?
}
#[tauri::command]
async fn cache_image(
    window: tauri::Webview,
    state: State<'_, AppState>,
    url: String,
) -> Result<String> {
    local(&window)?;
    state.api.image(&url).await
}
#[tauri::command]
async fn save_image(
    window: tauri::Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> Result<bool> {
    local(&window)?;
    let path = state.api.image(&url).await?;
    let Some(destination) = app
        .dialog()
        .file()
        .set_title("保存图片")
        .set_file_name("ithome-image.jpg")
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let destination = destination.into_path().map_err(AppError::storage)?;
    std::fs::copy(path, destination).map_err(AppError::storage)?;
    Ok(true)
}
#[tauri::command]
async fn get_news_slides(window: tauri::Webview, state: State<'_, AppState>, refresh: bool) -> Result<Cached<Value>> {
    local(&window)?;
    state.api.news_slides(refresh).await
}

#[tauri::command]
async fn check_for_updates(window: tauri::Webview, app: AppHandle, state: State<'_, AppState>) -> Result<updater::UpdateCheck> {
    local(&window)?;
    let _guard = state.update_lock.try_lock().map_err(|_| AppError::new("update", "正在检查或安装更新，请稍候"))?;
    updater::check(&app, &state.api).await
}

#[tauri::command]
async fn install_update(window: tauri::Webview, app: AppHandle, state: State<'_, AppState>, version: String) -> Result<()> {
    local(&window)?;
    let _guard = state.update_lock.try_lock().map_err(|_| AppError::new("update", "正在检查或安装更新，请稍候"))?;
    updater::install(&app, &state.api, &version).await
}

#[tauri::command]
fn report_diagnostic(window: tauri::Webview, event: diagnostics::FrontendEvent, operation: diagnostics::Operation) -> Result<()> {
    local(&window)?;
    diagnostics::frontend(event, operation);
    Ok(())
}

#[tauri::command]
fn open_diagnostics(window: tauri::Webview, app: AppHandle) -> Result<()> {
    local(&window)?;
    let directory = diagnostics::directory().map_err(AppError::storage)?;
    app.opener().open_path(directory.to_string_lossy(), None::<&str>).map_err(AppError::storage)
}

#[tauri::command]
async fn clear_diagnostics(window: tauri::Webview) -> Result<()> {
    local(&window)?;
    tokio::task::spawn_blocking(diagnostics::clear).await.map_err(AppError::storage)?.map_err(AppError::storage)
}

#[tauri::command]
async fn export_diagnostics(window: tauri::Webview, app: AppHandle) -> Result<bool> {
    local(&window)?;
    // Keep both the native save dialog and disk I/O off the UI thread.
    tokio::task::spawn_blocking(move || {
        let Some(destination) = app.dialog().file().set_title("导出诊断日志包")
            .add_filter("诊断日志包", &["zip"])
            .set_file_name(format!("ITFamily_diagnostics_{}.zip", chrono::Local::now().format("%Y%m%d_%H%M%S")))
            .blocking_save_file() else { return Ok(false); };
        let path = destination.into_path().map_err(AppError::storage)?;
        diagnostics::export(&path).map_err(AppError::storage)?;
        Ok(true)
    }).await.map_err(AppError::storage)?
}

#[tauri::command]
fn open_external(window: tauri::Webview, app: AppHandle, url: String) -> Result<()> {
    local(&window)?;
    let parsed = Url::parse(&url).map_err(AppError::storage)?;
    if !["https", "http"].contains(&parsed.scheme())
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(AppError::new("url", "只允许打开 HTTP/HTTPS 链接"));
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(AppError::storage)
}

fn is_article_video(url: &Url) -> bool {
    match (url.host_str(), url.path()) {
        (Some("player.bilibili.com"), "/player.html") => true,
        (Some("weibo.com"), path) => path.strip_prefix("/tv/show/1034:").is_some_and(|id| {
            !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit())
        }),
        _ => false,
    }
}

#[tauri::command]
async fn open_article_video(window: tauri::Webview, app: AppHandle, url: String) -> Result<()> {
    local(&window)?;
    let video = Url::parse(&url).map_err(AppError::storage)?;
    if !is_article_video(&video) || video.scheme() != "https" || video.port().is_some()
        || !video.username().is_empty() || video.password().is_some()
    {
        return open_external(window, app, url);
    }

    // Serialize clicks so there is only one playback window.
    static PLAYBACK_GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _gate = PLAYBACK_GATE.lock().await;
    if let Some(player) = app.get_webview_window("article-video") {
        if player.url().map_err(AppError::storage)? != video {
            player.navigate(video).map_err(AppError::storage)?;
        }
        player.unminimize().map_err(AppError::storage)?;
        return player.set_focus().map_err(AppError::storage);
    }

    let owner = app.get_webview_window("main")
        .ok_or_else(|| AppError::new("page", "主窗口已关闭"))?;
    let data_directory = app.path().app_local_data_dir().map_err(AppError::storage)?.join("video-webview");
    let player = WebviewWindowBuilder::new(&app, "article-video", WebviewUrl::External(video))
        .title("视频播放 · ITFamily")
        .inner_size(960.0, 600.0)
        .min_inner_size(360.0, 320.0)
        .parent(&owner).map_err(AppError::storage)?
        .center()
        .data_directory(data_directory)
        .incognito(true)
        .devtools(false)
        .initialization_script(include_str!("window-shortcuts.js"))
        .on_navigation(|url| {
            // Anonymous Weibo playback can redirect through both visitor endpoints.
            let visitor = url.path() == "/visitor/visitor"
                && matches!(url.host_str(), Some("passport.weibo.com" | "login.sina.com.cn"));
            url.scheme() == "https" && url.port().is_none()
                && url.username().is_empty() && url.password().is_none()
                && (is_article_video(url) || visitor)
        })
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build().map_err(AppError::storage)?;
    appearance::apply_saved(&player.as_ref().window());
    restrict_webview(player.as_ref()).map_err(AppError::storage)
}

#[tauri::command]
async fn open_official(
    window: tauri::Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    kind: String,
    id: Option<u64>,
    query: Option<String>,
) -> Result<()> {
    local(&window)?;
    let raw = match kind.as_str() {
        "login-wechat" | "login-app" => {
            let mut url = Url::parse("https://my.ruanmei.com/user-login/index.htm").unwrap();
            url.query_pairs_mut().append_pair("forsid", "https://www.ithome.com/")
                .append_pair("cliextra", "ithome").append_pair("tc", "cd6293e")
                .append_pair("desktopMode", if kind == "login-app" { "app" } else { "wechat" });
            url.to_string()
        }
        "login" => {
            "https://www.ithome.com/user-login/index.htm?url=https%3A%2F%2Fwww.ithome.com%2F"
                .to_owned()
        }
        "circle" => "https://quan.ithome.com/".into(),
        "deals" => "https://lapin.ithome.com/".into(),
        "profile" | "messages" => "https://my.ruanmei.com/".into(),
        "mall" => "https://mall.ithome.com/".into(),
        "assets" => "https://m.ithome.com/fund/my?hidemenu=1&night=0&amoled=0".into(),
        "tasks" => "https://img.ithome.com/app/newmy/apppage/user/signin.html?hidemenu=1".into(),
        "contributions" => "https://img.ithome.com/app/commonlist/index.html?page=home&title=%E6%88%91%E7%9A%84%E6%8A%95%E7%A8%BF&hidemenu=1".into(),
        "edit-profile" => "https://img.ithome.com/app/myprofiles/index.html?hidemenu=1".into(),
        "feedback" => "https://img.ithome.com/app/errorfeedback/index.html?hidemenu=1".into(),
        "article" => {
            let id = id.ok_or_else(|| AppError::new("validation", "文章 ID 缺失"))?;
            api::validate_id(id)?;
            canonical_url(id)
        }
        "search" => {
            let query = query.unwrap_or_default();
            if query.trim().is_empty() || query.chars().count() > 100 {
                return Err(AppError::new("validation", "搜索词无效"));
            }
            let mut u = Url::parse("https://www.ithome.com/").unwrap();
            u.path_segments_mut()
                .unwrap()
                .push("search")
                .push(&format!("{}.html", query.trim()));
            u.to_string()
        }
        _ => return Err(AppError::new("validation", "官方入口无效")),
    };
    let url = Url::parse(&raw).map_err(AppError::storage)?;
    if let Some(existing) = app.get_webview_window("official") {
        existing.navigate(url).map_err(AppError::storage)?;
        if kind.starts_with("login-") { existing.set_size(tauri::LogicalSize::new(460.0, 600.0)).map_err(AppError::storage)?; }
        existing.show().map_err(AppError::storage)?;
        existing.set_focus().map_err(AppError::storage)?;
        return Ok(());
    }
    let size=window.window().inner_size().map_err(AppError::storage)?;
    let scale=window.window().scale_factor().map_err(AppError::storage)?;
    let remote = WebviewWindowBuilder::new(&app, "official", WebviewUrl::External(url))
        .title("IT之家官方页面 · 由 ITFamily 打开")
        .inner_size(if kind.starts_with("login-") { 460.0 } else { (size.width as f64/scale).clamp(360.0,1050.0) }, if kind.starts_with("login-") { 600.0 } else { (size.height as f64/scale).clamp(500.0,780.0) })
        .incognito(true)
        .devtools(false)
        .initialization_script(include_str!("window-shortcuts.js"))
        .initialization_script(include_str!("official-login.js"))
        .on_page_load(|window, payload| {
            // Only a completed official redirect wakes the local session verifier.
            if payload.event() == tauri::webview::PageLoadEvent::Finished
                && payload.url().host_str() == Some("www.ithome.com")
                && !payload.url().path().starts_with("/user-login/")
            {
                let _ = window.app_handle().emit_to("main", "official-login-ready", ());
            }
        })
        .on_navigation(|url| {
            url.scheme() == "https" && url.host_str().is_some_and(auth::official_host)
        })
        .build()
        .map_err(AppError::storage)?;
    appearance::apply_saved(&remote.as_ref().window());
    restrict_webview(remote.as_ref()).map_err(AppError::storage)?;
    for cookie in state.api.auth.session()?.cookies {
        let value = tauri::webview::Cookie::build((cookie.name, cookie.value))
            .domain(cookie.domain)
            .path(cookie.path)
            .secure(cookie.secure)
            .build();
        remote.set_cookie(value).map_err(AppError::storage)?;
    }
    Ok(())
}
#[tauri::command]
async fn sync_login(
    window: tauri::Webview,
    app: AppHandle,
    state: State<'_, AppState>,
    remember: bool,
    id: u64,
) -> Result<Profile> {
    local(&window)?;
    let _write = state.api.writes.lock().await;
    let remote = app
        .get_webview_window("official")
        .ok_or_else(|| AppError::new("login", "请先打开官方登录窗口"))?;
    let mut groups = Vec::new();
    for raw in [
        "https://www.ithome.com/",
        "https://cmt.ithome.com/api/webcomment/getnewscomment",
        "https://napi.ithome.com/api/user/getuserinfo",
        "https://my.ruanmei.com/",
        "https://myapi.ruanmei.com/api/user/checkloginstatus",
        "https://lapin.ithome.com/",
        "https://quan.ithome.com/",
        "https://qapi.ithome.com/",
    ] {
        let url = Url::parse(raw).unwrap();
        let cookies = remote
            .cookies_for_url(url.clone())
            .map_err(AppError::storage)?;
        groups.push((url.host_str().unwrap().to_owned(), cookies));
    }
    let cookies = auth::collect_cookies(groups);
    let profile = state.api.verify_cookies(&cookies, id).await?;
    let previous = state.api.store.settings()?;
    let mut settings = previous.clone();
    settings.remember_login = remember;
    state.api.store.save_settings(&settings)?;
    if let Err(error) = state.api.auth.replace(
        &state.api.store.root,
        Session {
            profile: profile.clone(),
            cookies,
        },
        remember,
    ) {
        state
            .api
            .store
            .save_settings(&previous)
            .map_err(|rollback| {
                AppError::new(
                    "storage",
                    format!("{}；配置恢复失败：{}", error.message, rollback.message),
                )
            })?;
        return Err(error);
    }
    remote.close().map_err(AppError::storage)?;
    state.notice_wake.notify_one();
    Ok(profile)
}
#[tauri::command]
async fn logout(window: tauri::Webview, app: AppHandle, state: State<'_, AppState>) -> Result<()> {
    local(&window)?;
    embedded::close(&app)?;
    let _write = state.api.writes.lock().await;
    state
        .api
        .auth
        .replace(&state.api.store.root, Session::default(), false)?;
    if let Some(remote) = app.get_webview_window("official") {
        remote.close().map_err(AppError::storage)?;
    }
    state.notice_wake.notify_one();
    Ok(())
}

pub fn run() {
    let builder = tauri::Builder::default()
        .manage(background::BackgroundState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            background::show_main(app, None);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let builder = builder.plugin(tauri_plugin_notification::init());
    #[cfg(windows)]
    let builder = if option_env!("ITHOME_STORE_BUILD") != Some("1") { builder.plugin(tauri_plugin_updater::Builder::new().build()) } else { builder };
    #[cfg(windows)]
    let builder = builder.manage(window_state::WindowMemory::default());
    builder
        .setup(|app| {
            let diagnostic_error = diagnostics::init(app.path().app_local_data_dir()?.join("diagnostics")).err();
            if let Some(main) = app.get_window("main") {
                main.set_title(&format!("ITFamily · IT之家第三方客户端 · 非官方 · v{}", app.package_info().version))?;
            }
            if let Some(main) = app.get_webview("main") {
                restrict_webview(&main)?;
            }
            let store = Arc::new(
                store::Store::open(app.path().app_local_data_dir()?).map_err(|e| e.message)?,
            );
            let mut warnings = Vec::new();
            if diagnostic_error.is_some() { warnings.push("诊断日志暂不可用，请检查应用数据目录的写入权限".into()); }
            let auth = Arc::new(Auth::load(&store.root).unwrap_or_else(|error| {
                warnings.push(error.message);
                Auth::empty()
            }));
            let api = Arc::new(Api::new(store, auth).map_err(|e| e.message)?);
            appearance::apply(app.handle(), &api.store.settings().unwrap_or_default().theme);
            #[cfg(windows)]
            if let Some(main) = app.get_window("main") {
                if window_state::restore(&main).is_err() {
                    warnings.push("窗口位置无法恢复，已使用默认布局".into());
                }
            }
            #[cfg(target_os = "linux")]
            if background::setup(app.handle()).is_err() {
                diagnostics::record("tray_unavailable", serde_json::json!({}));
                warnings.push("当前桌面环境未提供托盘入口，请保持窗口打开或关闭后台运行".into());
            }
            app.manage(AppState { api, warnings, notices: tokio::sync::Mutex::new(notices::NoticeState::default()), notice_status: std::sync::Mutex::new(notices::empty_status()), notice_wake: tokio::sync::Notify::new(), update_lock: tokio::sync::Mutex::new(()) });
            if let Some(main) = app.get_window("main") {
                // The configured window stays hidden until its theme and saved placement are ready.
                main.show()?;
            }
            #[cfg(not(target_os = "linux"))]
            background::setup(app.handle())?;
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            {
                use tauri_plugin_notification::NotificationExt;
                let handle = app.handle().clone();
                app.notification().on_action(move |event| {
                    if event.action_id() != "dismiss" {
                        let target = event.notification().and_then(|notice| notice.extra().get("target"))
                            .and_then(Value::as_str).map(str::to_owned);
                        background::show_main(&handle, target);
                    }
                })?;
            }
            notices::start(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(windows)]
            if matches!(event, tauri::WindowEvent::Resized(_)) {
                window_state::resized(window);
            }
            if let tauri::WindowEvent::ThemeChanged(theme) = event {
                appearance::sync_background(window, *theme);
            }
        })
        .invoke_handler(tauri::generate_handler![
            embedded::embedded_official,
            share_article,
            message_data,
            circle_action,
            import_circle_image,
            import_circle_file,
            circle_image_data,
            upload_circle_image,
            device_tail,
            badge_counts,
            message_read,
            notice_sync,
            notice_status,
            take_notification_target,
            close_main,
            test_notification,
            user_data,
            account_data,
            account_action,
            validate_session,
            get_circle,
            bootstrap,
            get_news,
            get_news_slides,
            get_deals,
            get_article,
            get_comments,
            get_children,
            submit_comment,
            vote_comment,
            search_news,
            local_items,
            toggle_favorite,
            get_draft,
            get_drafts,
            get_circle_draft,
            save_circle_draft,
            save_draft,
            save_settings,
            reset_settings,
            get_stats,
            clear_data,
            cache_image,
            save_image,
            open_external,
            check_for_updates,
            install_update,
            report_diagnostic,
            open_diagnostics,
            export_diagnostics,
            clear_diagnostics,
            open_article_video,
            open_official,
            sync_login,
            logout
        ])
        .build(tauri::generate_context!())
        .expect("无法启动 ITFamily")
        .run(|app, event| background::on_event(app, &event));
}
