use crate::{api::Api, error::Result, models::Settings, store, AppState};
use serde_json::{json, Value};
use std::collections::HashSet;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct NoticeState {
    account: u64,
    previous: Option<Value>,
    updated: u64,
    news: NewsCursor,
}

#[derive(Default)]
struct NewsCursor {
    day: String,
    ids: HashSet<u64>,
    updated: u64,
}

impl NewsCursor {
    fn update(&mut self, date: &str, news: Vec<Value>, now: u64) -> Vec<Value> {
        // First use, date changes and long sleeps establish a baseline without replaying history.
        let baseline = self.day != date || self.updated == 0 || now.saturating_sub(self.updated) > 600;
        if self.day != date { self.ids.clear(); self.day = date.into(); }
        let mut pending = Vec::new();
        for post in news {
            if let Some(id) = post["id"].as_u64() {
                if self.ids.insert(id) && !baseline && pending.len() < 2 { pending.push(post); }
            }
        }
        self.updated = now;
        pending
    }
}

impl NoticeState {
    fn account_baseline(&self, account: u64, now: u64) -> bool {
        self.previous.is_none() || self.account != account || now.saturating_sub(self.updated) > 600
    }
}

struct Notice {
    title: String,
    body: String,
    image: String,
    target: String,
    generation: Option<u64>,
    category: NoticeCategory,
}

enum NoticeCategory { News, Replies, Messages }

impl NoticeCategory {
    fn enabled(&self, settings: &Settings) -> bool {
        settings.notifications_enabled && match self {
            Self::News => settings.notify_news,
            Self::Replies => settings.notify_replies,
            Self::Messages => settings.notify_messages,
        }
    }
}

pub fn empty_status() -> Value {
    json!({"account":0,"badges":{"comments":0,"posts":0,"messages":0},"notificationError":"","checkedAt":0})
}

pub async fn sync(app: &AppHandle, state: &AppState, date: &str) -> Result<Value> {
    let mut notices = state.notices.lock().await;
    let settings = state.api.store.settings()?;
    let now = store::now();
    let generation = state.api.auth.generation.load(std::sync::atomic::Ordering::SeqCst);
    let account = state.api.auth.profile()?.id;
    let mut errors = Vec::new();
    // A private-message/session failure must not stop the independent public news feed.
    let badges = match state.api.badge_counts().await {
        Ok(value) => Some(value),
        Err(error) => { errors.push(error.message); None }
    };
    let mut pending = Vec::new();
    if settings.notifications_enabled {
        if settings.notify_news {
            match state.api.pushed_news(date).await {
                Ok(news) => for post in notices.news.update(date, news, now) {
                    pending.push(Notice {
                        title: post["title"].as_str().unwrap_or("IT之家推送").into(),
                        body: post["summary"].as_str().unwrap_or("").chars().take(200).collect(),
                        image: post["image"].as_str().unwrap_or("").into(),
                        target: format!("news:{}", post["id"]), generation: None, category: NoticeCategory::News,
                    });
                },
                Err(error) => errors.push(error.message),
            }
        } else { notices.news = NewsCursor::default(); }
        if let Some(badges) = &badges {
            if !notices.account_baseline(account, now) {
                if settings.notify_replies {
                    for (key, kind, title) in [("comments", "news-replies", "新闻评论有新回复"), ("posts", "circle-replies", "圈子帖子有新回复")] {
                        if badges[key].as_u64().unwrap_or(0) > notices.previous.as_ref().and_then(|v| v[key].as_u64()).unwrap_or(0) {
                            let mut body = "打开查看家友回复".to_string();
                            if let Ok(data) = state.api.message_data(kind, 0, 1, 0, "").await {
                                let row = data.as_array().and_then(|a| a.first()).or_else(|| data["list"].as_array().and_then(|a| a.first()));
                                let elements = row.and_then(|v| if kind == "news-replies" { v["comment"]["elements"].as_array() } else { v["contents"].as_array() });
                                if let Some(elements) = elements {
                                    body = elements.iter().filter_map(|v| v["content"].as_str()).collect::<String>().chars().take(200).collect();
                                }
                            }
                            pending.push(Notice { title: title.into(), body, image: String::new(), target: format!("messages:{kind}"), generation: Some(generation), category: NoticeCategory::Replies });
                        }
                    }
                }
                if settings.notify_messages && badges["messages"].as_u64().unwrap_or(0) > notices.previous.as_ref().and_then(|v| v["messages"].as_u64()).unwrap_or(0) {
                    pending.push(Notice { title: "IT之家有新的会话或系统消息".into(), body: "打开消息中心查看".into(), image: String::new(), target: "messages:conversations".into(), generation: Some(generation), category: NoticeCategory::Messages });
                }
            }
        }
    } else {
        *notices = NoticeState::default();
    }
    for notice in pending {
        if let Some(generation) = notice.generation {
            if state.api.auth.ensure_generation(generation).is_err() { continue; }
        }
        if !notice.category.enabled(&state.api.store.settings()?) { continue; }
        let image = if notice.image.is_empty() { None } else { image_uri(&state.api, &notice.image).await };
        if let Some(generation) = notice.generation {
            if state.api.auth.ensure_generation(generation).is_err() { continue; }
        }
        // Honor a category disabled while its network/image request was in flight.
        if !notice.category.enabled(&state.api.store.settings()?) { continue; }
        if let Err(error) = crate::deliver_notice(app.clone(), notice.title, notice.body, image, notice.target).await {
            errors.push(error.message);
            break;
        }
    }
    let current_account = state.api.auth.profile()?.id;
    let current = if state.api.auth.ensure_generation(generation).is_ok() { badges } else { None };
    if settings.notifications_enabled {
        if let Some(badges) = &current {
            notices.previous = Some(badges.clone()); notices.updated = now; notices.account = account;
        }
    }
    let badges = current.filter(|_| current_account == account)
        .or_else(|| (notices.account == current_account).then(|| notices.previous.clone()).flatten())
        .unwrap_or_else(|| json!({"comments":0,"posts":0,"messages":0}));
    Ok(json!({"account":current_account,"badges":badges,"notificationError":errors.join("；"),"checkedAt":now}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "Reads live public news and caches its image in an isolated temporary directory"]
    fn live_notification_news_image_uses_cached_official_image() {
        use std::sync::Arc;
        let root = std::env::temp_dir().join(format!("ithome-notice-image-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let api = Api::new(Arc::new(crate::store::Store::open(root.clone()).unwrap()), Arc::new(crate::auth::Auth::empty())).unwrap();
        tauri::async_runtime::block_on(async {
            let date = chrono::Local::now().format("%Y-%m-%d").to_string();
            let news = api.pushed_news(&date).await.unwrap();
            let post = news.iter().find(|post| post["image"].as_str().is_some_and(|image| !image.is_empty())).expect("Official news should provide an image");
            let uri = image_uri(&api, post["image"].as_str().unwrap()).await.expect("Official news image should be cached");
            let path = url::Url::parse(&uri).unwrap().to_file_path().unwrap();
            assert!(path.starts_with(root.join("cache/images")));
            let bytes = std::fs::read(&path).unwrap();
            assert!(bytes.len() > 128);
            assert_ne!(bytes.as_slice(), include_bytes!("../icons/128x128.png").as_slice());
            assert_eq!(image_uri(&api, post["image"].as_str().unwrap()).await.as_deref(), Some(uri.as_str()));
            assert_eq!(image_uri(&api, "").await, None);
            assert_eq!(image_uri(&api, "file:///C:/logo.png").await, None);
        });
        drop(api);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn notification_categories_obey_master_and_independent_switches() {
        let mut settings = Settings::default();
        assert!(NoticeCategory::News.enabled(&settings));
        assert!(NoticeCategory::Replies.enabled(&settings));
        assert!(NoticeCategory::Messages.enabled(&settings));
        settings.notify_news = false;
        settings.notify_replies = false;
        assert!(!NoticeCategory::News.enabled(&settings));
        assert!(!NoticeCategory::Replies.enabled(&settings));
        assert!(NoticeCategory::Messages.enabled(&settings));
        settings.notify_news = true;
        settings.notify_replies = true;
        settings.notify_messages = false;
        assert!(NoticeCategory::News.enabled(&settings));
        assert!(NoticeCategory::Replies.enabled(&settings));
        assert!(!NoticeCategory::Messages.enabled(&settings));
        settings.notify_messages = true;
        settings.notifications_enabled = false;
        assert!(!NoticeCategory::News.enabled(&settings));
        assert!(!NoticeCategory::Replies.enabled(&settings));
        assert!(!NoticeCategory::Messages.enabled(&settings));
    }

    #[test]
    fn news_baseline_deduplicates_and_delivers_only_new_ids() {
        let mut cursor = NewsCursor::default();
        assert!(cursor.update("2026-12-02", vec![json!({"id":1})], 1000).is_empty());
        let new = cursor.update("2026-12-02", vec![json!({"id":2}), json!({"id":1}), json!({"id":2})], 1120);
        assert_eq!(new, vec![json!({"id":2})]);
        assert!(cursor.update("2026-12-02", vec![json!({"id":1}), json!({"id":2})], 1240).is_empty());
    }

    #[test]
    fn news_daily_rollover_and_long_sleep_rebaseline_without_replay() {
        let mut cursor = NewsCursor::default();
        cursor.update("2026-12-02", vec![json!({"id":1})], 1000);
        assert!(cursor.update("2026-12-03", vec![json!({"id":2})], 1120).is_empty());
        assert_eq!(cursor.ids, HashSet::from([2]));
        assert_eq!(cursor.update("2026-12-03", vec![json!({"id":3})], 1720), vec![json!({"id":3})]);
        assert!(cursor.update("2026-12-03", vec![json!({"id":4})], 2321).is_empty());
        assert_eq!(cursor.update("2026-12-03", vec![json!({"id":5})], 2441), vec![json!({"id":5})]);
    }

    #[test]
    fn news_empty_baseline_and_two_notice_limit_match_existing_policy() {
        let mut cursor = NewsCursor::default();
        assert!(cursor.update("2026-12-02", vec![], 1000).is_empty());
        let news = vec![json!({"id":3}), json!({"id":2}), json!({"id":1})];
        assert_eq!(cursor.update("2026-12-02", news.clone(), 1120), news[..2]);
        assert!(cursor.update("2026-12-02", news, 1240).is_empty());
    }

    #[test]
    fn private_notice_baseline_resets_for_new_account_and_expired_interval() {
        let mut state = NoticeState::default();
        assert!(state.account_baseline(7, 1000));
        state.account = 7;
        state.updated = 1000;
        state.previous = Some(json!({"comments":3,"posts":1,"messages":2}));
        assert!(!state.account_baseline(7, 1600));
        assert!(state.account_baseline(7, 1601));
        assert!(state.account_baseline(8, 1120));
        assert!(state.account_baseline(0, 1120));
    }
}

pub(crate) async fn image_uri(api: &Api, image: &str) -> Option<String> {
    if image.is_empty() { return None; }
    api.image(image).await.ok().and_then(|path| url::Url::from_file_path(path).ok()).map(|url| url.to_string())
}

pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let state = app.state::<AppState>();
            let date = chrono::Local::now().format("%Y-%m-%d").to_string();
            let status = match sync(&app, &state, &date).await {
                Ok(value) => value,
                Err(error) => {
                    let mut value = empty_status();
                    value["account"] = state.api.auth.profile().map(|profile| profile.id).unwrap_or(0).into();
                    value["notificationError"] = Value::String(error.message);
                    value
                }
            };
            let mut status = status;
            if let Ok(mut snapshot) = state.notice_status.lock() {
                if let Some(result) = snapshot.get("testResult") { status["testResult"] = result.clone(); }
                *snapshot = status.clone();
            }
            let _ = app.emit_to("main", "notice-update", &status);
            // One Rust loop owns all polling; Notify coalesces settings/login/focus changes.
            let _ = tokio::time::timeout(std::time::Duration::from_secs(120), state.notice_wake.notified()).await;
        }
    });
}
