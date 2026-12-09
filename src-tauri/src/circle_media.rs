use crate::{api::Api, error::{AppError, Result}, store::atomic_write};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, path::PathBuf};
use url::Url;

const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CircleImage {
    pub id: String,
    pub mime: String,
    #[serde(default)]
    pub caption: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CircleCompose {
    pub images: Vec<CircleImage>,
    pub elements: Vec<Value>,
    pub big_image: bool,
    pub account: u64,
}

fn image_format(bytes: &[u8]) -> Result<(&'static str, &'static str)> {
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err(AppError::new("validation", "图片为空或超过客户端单张 20 MB 上限"));
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") { Ok(("png", "image/png")) }
    else if bytes.starts_with(b"\xff\xd8\xff") { Ok(("jpg", "image/jpeg")) }
    else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") { Ok(("gif", "image/gif")) }
    else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { Ok(("webp", "image/webp")) }
    else { Err(AppError::new("validation", "请选择 PNG、JPEG、GIF 或 WebP 图片")) }
}

impl Api {
    pub(crate) fn circle_image_path(&self, account: u64, id: &str) -> Result<PathBuf> {
        let (key, extension) = id.split_once('.').ok_or_else(|| AppError::new("validation", "图片标识无效"))?;
        if key.len() != 64 || !key.bytes().all(|ch| ch.is_ascii_hexdigit()) || !["png", "jpg", "gif", "webp"].contains(&extension) {
            return Err(AppError::new("validation", "图片标识无效"));
        }
        Ok(self.store.root.join("circle-attachments").join(account.to_string()).join(id))
    }

    pub(crate) fn import_circle_image(&self, bytes: &[u8], account: u64) -> Result<CircleImage> {
        if self.auth.profile()?.id != account || account == 0 {
            return Err(AppError::new("session_changed", "账号已变化，请重新打开编辑器"));
        }
        let (extension, mime) = image_format(bytes)?;
        let id = format!("{:x}.{extension}", Sha256::digest(bytes));
        let path = self.circle_image_path(account, &id)?;
        fs::create_dir_all(path.parent().unwrap()).map_err(AppError::storage)?;
        // Draft attachments live outside the evictable image cache.
        atomic_write(&path, bytes).map_err(AppError::storage)?;
        Ok(CircleImage { id, mime: mime.into(), caption: String::new() })
    }

    pub(crate) fn read_circle_image(&self, account: u64, id: &str) -> Result<Vec<u8>> {
        if self.auth.profile()?.id != account || account == 0 {
            return Err(AppError::new("session_changed", "账号已变化，无法读取其他账号的草稿图片"));
        }
        let path = self.circle_image_path(account, id)?;
        if fs::metadata(&path).map_err(AppError::storage)?.len() > MAX_IMAGE_BYTES as u64 {
            return Err(AppError::new("validation", "图片超过客户端单张 20 MB 上限"));
        }
        let bytes = fs::read(path).map_err(AppError::storage)?;
        image_format(&bytes)?;
        Ok(bytes)
    }

    pub(crate) async fn upload_circle_image(&self, account: u64, id: &str) -> Result<Value> {
        let _write = self.writes.lock().await;
        if self.store.settings()?.read_only {
            return Err(AppError::new("readonly", "只读模式已开启，请在设置中关闭后操作"));
        }
        let bytes = self.read_circle_image(account, id)?;
        let scope = format!("user:{account}");
        if let Some(value) = self.store.item(&scope, "circle-upload", id)? {
            return serde_json::from_str(&value).map_err(AppError::storage);
        }
        let (generation, token, hash) = self.credential().await?;
        let url = Url::parse("https://qapi.ithome.com/api/image/uploadimage?appver=799&platform=ithome_uwp").unwrap();
        let boundary = format!("ITHomeDesktop{:x}", Sha256::digest(&bytes));
        // The observed upload contract uses a multipart file1 part. Send once;
        // a user-triggered retry can reuse a previously confirmed upload.
        let mut body = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file1\"; filename=\"{id}\"\r\nContent-Type: application/json\r\n\r\n").into_bytes();
        body.extend_from_slice(&bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        drop(bytes);
        let mut request = self.account_headers(self.client.post(url.clone()), &url, &token)?;
        if !hash.is_empty() {
            request = request.header("userhash", url::form_urlencoded::byte_serialize(hash.as_bytes()).collect::<String>());
        }
        let response = request.header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
            .body(body).send().await.map_err(|_| AppError::new("network", "图片上传未确认，草稿已保留，可手动重试"))?;
        self.auth.ensure_generation(generation)?;
        if response.status().as_u16() == 401 { return Err(AppError::new("login", "上传授权已失效，请重新登录")); }
        if !response.status().is_success() { return Err(AppError::new("server_message", "官方服务拒绝图片上传，请稍后重试")); }
        let response: Value = response.json().await.map_err(|_| AppError::new("protocol", "图片上传响应无法解析"))?;
        self.auth.ensure_generation(generation)?;
        let image = uploaded_image(&response)?;
        self.store.put_item(&scope, "circle-upload", id, &image)?;
        Ok(image)
    }

    pub(crate) fn circle_compose_contents(&self, compose: &CircleCompose) -> Result<Value> {
        if self.auth.profile()?.id != compose.account || compose.account == 0 {
            return Err(AppError::new("session_changed", "账号已变化，请重新打开编辑器"));
        }
        if compose.images.len() > 100 || compose.elements.len() > 1000 || compose.elements.iter().map(|element| element["content"].as_str().unwrap_or_default().len()).sum::<usize>() > 100_000 {
            return Err(AppError::new("validation", "帖子内容过多"));
        }
        let mut contents = Vec::new();
        for element in &compose.elements {
            let content = element["content"].as_str().unwrap_or_default();
            if content.len() > 100_000 { return Err(AppError::new("validation", "帖子内容过长")); }
            contents.push(match element["type"].as_u64() {
                Some(0) => json!({"type":0,"content":content}),
                Some(2) => {
                    let link = element["link"].as_str().unwrap_or_default();
                    let url = Url::parse(link).map_err(|_| AppError::new("url", "链接地址无效"))?;
                    if !["http", "https"].contains(&url.scheme()) || !url.username().is_empty() || url.password().is_some() {
                        return Err(AppError::new("url", "只支持 HTTP/HTTPS 链接"));
                    }
                    json!({"type":2,"content":content,"link":link})
                }
                Some(3) if element["topicId"].as_u64().is_some_and(|id| id > 0 && id <= 999999999) =>
                    json!({"type":3,"content":content,"topicId":element["topicId"]}),
                _ => return Err(AppError::new("validation", "帖子内容类型无效")),
            });
        }
        for image in &compose.images {
            self.circle_image_path(compose.account, &image.id)?;
            if image.caption.len() > 5000 { return Err(AppError::new("validation", "图片说明过长")); }
            let value = self.store.item(&format!("user:{}", compose.account), "circle-upload", &image.id)?
                .ok_or_else(|| AppError::new("validation", "有图片尚未上传成功，请重试后发布"))?;
            let image_value: Value = serde_json::from_str(&value).map_err(AppError::storage)?;
            contents.push(json!({"type":1,"content":image.caption,"src":image_value["url"],"originSrc":image_value["url"],"width":image_value["width"],"height":image_value["height"]}));
        }
        Ok(Value::Array(contents))
    }
}

fn uploaded_image(response: &Value) -> Result<Value> {
    if response["success"] != true {
        return Err(AppError::new("server_message", response["errorMessage"].as_str().unwrap_or("图片上传失败")));
    }
    let data = &response["data"];
    let url = data["url"].as_str().and_then(|value| Url::parse(value).ok())
        .filter(|url| url.scheme() == "https" && url.host_str().is_some_and(|host| host == "ithome.com" || host.ends_with(".ithome.com")) && url.username().is_empty() && url.password().is_none())
        .ok_or_else(|| AppError::new("protocol", "上传响应缺少有效的官方图片地址"))?;
    Ok(json!({"url":url.as_str(),"width":data["width"].as_u64().unwrap_or(0),"height":data["height"].as_u64().unwrap_or(0)}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{auth::{Auth, Session}, models::Profile, store::Store};
    use std::sync::Arc;

    fn fixture() -> Api {
        let root = std::env::temp_dir().join(format!("ithome-circle-media-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let store = Arc::new(Store::open(root.clone()).unwrap());
        let auth = Arc::new(Auth::empty());
        auth.replace(&root, Session { profile: Profile { id: 7, nick: "fixture".into() }, cookies: vec![] }, false).unwrap();
        Api::new(store, auth).unwrap()
    }

    #[test]
    fn attachments_survive_cache_clear_and_reject_other_accounts() {
        let api = fixture();
        let bytes = include_bytes!("../icons/32x32.png");
        let image = api.import_circle_image(bytes, 7).unwrap();
        api.store.trim_cache(0, true).unwrap();
        assert_eq!(api.read_circle_image(7, &image.id).unwrap(), bytes);
        assert_eq!(api.read_circle_image(8, &image.id).unwrap_err().code, "session_changed");
        assert_eq!(api.import_circle_image(bytes, 8).unwrap_err().code, "session_changed");
        assert_eq!(api.circle_image_path(7, "../outside.png").unwrap_err().code, "validation");
        assert_eq!(api.import_circle_image(b"not an image", 7).unwrap_err().code, "validation");
        let oversized = vec![0u8; MAX_IMAGE_BYTES + 1];
        assert_eq!(api.import_circle_image(&oversized, 7).unwrap_err().code, "validation");
        let root = api.store.root.clone(); drop(api); fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rich_contents_keep_caption_topic_link_and_require_confirmed_upload() {
        let api = fixture();
        let image = api.import_circle_image(include_bytes!("../icons/32x32.png"), 7).unwrap();
        let mut compose = CircleCompose { account: 7, big_image: true,
            images: vec![CircleImage { caption: "界面说明".into(), ..image.clone() }],
            elements: vec![json!({"type":0,"content":"正文"}), json!({"type":3,"content":"#闲聊#","topicId":4030}), json!({"type":2,"content":"商店","link":"https://apps.microsoft.com/"})] };
        assert_eq!(api.circle_compose_contents(&compose).unwrap_err().code, "validation");
        api.store.put_item("user:7", "circle-upload", &image.id, &json!({"url":"https://qimg.ithome.com/newfiles/fixture.png","width":32,"height":32})).unwrap();
        assert_eq!(api.circle_compose_contents(&compose).unwrap(), json!([
            {"type":0,"content":"正文"}, {"type":3,"content":"#闲聊#","topicId":4030}, {"type":2,"content":"商店","link":"https://apps.microsoft.com/"},
            {"type":1,"content":"界面说明","src":"https://qimg.ithome.com/newfiles/fixture.png","originSrc":"https://qimg.ithome.com/newfiles/fixture.png","width":32,"height":32}
        ]));
        compose.elements = vec![json!({"type":2,"content":"unsafe","link":"javascript:alert(1)"})];
        assert_eq!(api.circle_compose_contents(&compose).unwrap_err().code, "url");
        compose.elements = vec![json!({"type":3,"content":"#无效#","topicId":0})];
        assert_eq!(api.circle_compose_contents(&compose).unwrap_err().code, "validation");
        compose.elements = vec![json!({"type":1,"src":"https://unverified.example/image.png"})];
        assert_eq!(api.circle_compose_contents(&compose).unwrap_err().code, "validation");
        compose.account = 8;
        assert_eq!(api.circle_compose_contents(&compose).unwrap_err().code, "session_changed");
        let root = api.store.root.clone(); drop(api); fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn upload_response_requires_success_and_official_image_url() {
        assert_eq!(uploaded_image(&json!({"success":true,"data":{"url":"https://qimg.ithome.com/newfiles/fixture.png","width":123,"height":456}})).unwrap(), json!({"url":"https://qimg.ithome.com/newfiles/fixture.png","width":123,"height":456}));
        for url in ["https://ithome.com.evil.test/a.png", "file:///C:/a.png", "https://user@qimg.ithome.com/a.png"] {
            assert_eq!(uploaded_image(&json!({"success":true,"data":{"url":url}})).unwrap_err().code, "protocol");
        }
        assert_eq!(uploaded_image(&json!({"success":true})).unwrap_err().code, "protocol");
        assert_eq!(uploaded_image(&json!({"success":false,"errorMessage":"图片太大"})).unwrap_err().message, "图片太大");
    }

    #[test]
    fn image_upload_obeys_readonly_before_network() {
        tauri::async_runtime::block_on(async {
            let api = fixture();
            let image = api.import_circle_image(include_bytes!("../icons/32x32.png"), 7).unwrap();
            let mut settings = api.store.settings().unwrap(); settings.read_only = true; api.store.save_settings(&settings).unwrap();
            assert_eq!(api.upload_circle_image(7, &image.id).await.unwrap_err().code, "readonly");
            let root = api.store.root.clone(); drop(api); fs::remove_dir_all(root).unwrap();
        });
    }
}
