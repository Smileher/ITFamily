use crate::error::{AppError, Result};

#[cfg(windows)]
pub fn detected_model() -> Option<String> {
    use std::sync::OnceLock;
    use windows::{core::w, Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ}};
    static MODEL: OnceLock<Option<String>> = OnceLock::new();
    MODEL.get_or_init(|| unsafe {
        let mut buffer = [0u16; 256];
        let mut bytes = (buffer.len() * 2) as u32;
        if RegGetValueW(HKEY_LOCAL_MACHINE, w!("HARDWARE\\DESCRIPTION\\System\\BIOS"), w!("SystemProductName"), RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut bytes)).is_err() { return None; }
        let value = String::from_utf16_lossy(&buffer[..buffer.iter().position(|c| *c == 0).unwrap_or(buffer.len())]).trim().to_owned();
        let lower = value.to_ascii_lowercase();
        if value.is_empty() || ["to be filled", "default string", "system product", "virtual machine", "virtualbox", "vmware", "qemu"].iter().any(|s| lower.contains(s)) { None } else { Some(value) }
    }).clone()
}
#[cfg(not(windows))]
pub fn detected_model() -> Option<String> { None }

pub fn tail_device(mode: &str) -> Result<Option<String>> {
    match mode {
        "official" => Ok(None),
        "windows" => Ok(Some("Windows".into())),
        "detected" => detected_model().map(Some).ok_or_else(|| AppError::new("device", "未能识别有效本机型号，请使用 Windows 客户端尾巴")),
        _ => Err(AppError::new("validation", "机型尾巴选项无效")),
    }
}

fn xml_text(value: &str) -> String {
    value.chars().filter(|c| !c.is_control() || matches!(c, '\n' | '\r' | '\t')).map(|c| match c {
        '&' => "&amp;".into(), '<' => "&lt;".into(), '>' => "&gt;".into(), '"' => "&quot;".into(), '\'' => "&apos;".into(), _ => c.to_string(),
    }).collect()
}
fn toast_xml(title: &str, body: &str, image: Option<&str>, target: &str, logo: &str) -> String {
    let image = image.map(|path| format!("<image placement=\"hero\" src=\"{}\"/>", xml_text(path))).unwrap_or_default();
    format!("<toast launch=\"{}\"><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text><image placement=\"appLogoOverride\" src=\"{}\"/>{image}</binding></visual></toast>", xml_text(target), xml_text(title), xml_text(body), xml_text(logo))
}

#[cfg(windows)]
pub fn show_notice(app: &tauri::AppHandle, title: &str, body: &str, image: Option<&str>, target: &str) -> Result<()> {
    use tauri::Manager;
    use windows::{core::{w, HSTRING, IInspectable}, Data::Xml::Dom::XmlDocument, Foundation::TypedEventHandler,
        UI::Notifications::{NotificationSetting, ToastNotification, ToastNotificationManager},
        Win32::{System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ}, UI::Shell::SetCurrentProcessExplicitAppUserModelID}};
    // Keep the icon outside the disposable image cache so Windows can read it later.
    let directory = app.path().app_local_data_dir().map_err(AppError::storage)?;
    std::fs::create_dir_all(&directory).map_err(AppError::storage)?;
    let logo = directory.join("notification-logo.png");
    let bytes = include_bytes!("../icons/128x128.png");
    if std::fs::read(&logo).ok().as_deref() != Some(bytes.as_slice()) {
        std::fs::write(&logo, bytes).map_err(AppError::storage)?;
    }
    let logo_uri = url::Url::from_file_path(&logo).map_err(|_| AppError::new("notification", "通知图标路径无效"))?;
    let notifier = if option_env!("ITHOME_STORE_BUILD") == Some("1") {
        ToastNotificationManager::CreateToastNotifier()
    } else {
        (|| -> windows::core::Result<_> {
        // Register only our own identity; never borrow IT Home's Store identity.
        let name: Vec<u16> = "ITFamily\0".encode_utf16().collect();
        let icon: Vec<u16> = logo.as_os_str().to_string_lossy().encode_utf16().chain(Some(0)).collect();
        unsafe {
            RegSetKeyValueW(HKEY_CURRENT_USER, w!("Software\\Classes\\AppUserModelId\\com.smileher.ithomedesktop"), w!("DisplayName"), REG_SZ.0, Some(name.as_ptr().cast()), (name.len()*2) as u32).ok()?;
            RegSetKeyValueW(HKEY_CURRENT_USER, w!("Software\\Classes\\AppUserModelId\\com.smileher.ithomedesktop"), w!("IconUri"), REG_SZ.0, Some(icon.as_ptr().cast()), (icon.len()*2) as u32).ok()?;
            SetCurrentProcessExplicitAppUserModelID(w!("com.smileher.ithomedesktop"))?;
        }
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from("com.smileher.ithomedesktop"))
        })()
    }.map_err(|_| AppError::new("notification", "Windows 通知初始化失败，请安装后重试并核对系统通知设置"))?;
    match notifier.Setting() {
        Ok(setting) if setting != NotificationSetting::Enabled => return Err(AppError::new("notification", "Windows 已关闭本应用通知，请在系统通知设置中开启")),
        Ok(_) => {},
        // A newly registered unpackaged identity may have no settings record yet.
        // Show still goes through the Windows notification service and its policy.
        Err(error) if option_env!("ITHOME_STORE_BUILD") != Some("1") && error.code().0 == 0x80070490u32 as i32 => {},
        Err(error) => return Err(AppError::new("notification", format!("读取 Windows 通知权限失败：{error}"))),
    }
    let document = XmlDocument::new().map_err(|e| AppError::new("notification", format!("初始化通知内容失败：{e}")))?;
    document.LoadXml(&HSTRING::from(toast_xml(title, body, image, target, logo_uri.as_str()))).map_err(AppError::storage)?;
    let toast = ToastNotification::CreateToastNotification(&document).map_err(|e| AppError::new("notification", format!("创建通知失败：{e}")))?;
    let handle = app.clone();
    let target = target.to_owned();
    toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, _| {
        crate::background::show_main(&handle, Some(target.clone()));
        Ok(())
    })).map_err(AppError::storage)?;
    notifier.Show(&toast).map_err(|_| AppError::new("notification", "Windows 未能显示通知，请检查通知权限"))?;
    thread_local! { static ACTIVE: std::cell::RefCell<std::collections::VecDeque<ToastNotification>> = const { std::cell::RefCell::new(std::collections::VecDeque::new()) }; }
    ACTIVE.with(|items| { let mut items = items.borrow_mut(); items.push_back(toast); while items.len() > 12 { items.pop_front(); } });
    Ok(())
}
#[cfg(any(target_os = "macos", target_os = "linux"))]
pub fn show_notice(app: &tauri::AppHandle, title: &str, body: &str, _: Option<&str>, target: &str) -> Result<()> {
    use tauri_plugin_notification::NotificationExt;
    // Desktop notification attachments vary by platform; keep these notifications text-only.
    app.notification().builder().title(title).body(body).extra("target", target).show()
        .map_err(|error| AppError::new("notification", format!("系统通知发送失败：{error}")))
}
#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn show_notice(_: &tauri::AppHandle, _: &str, _: &str, _: Option<&str>, _: &str) -> Result<()> {
    Err(AppError::new("notification", "此构建暂不支持系统通知"))
}

#[cfg(windows)]
pub fn share_article(window: &tauri::Window, title: String, url: String) -> Result<()> {
    use windows::{ApplicationModel::DataTransfer::{DataRequestedEventArgs, DataTransferManager}, Foundation::{TypedEventHandler, Uri}, Win32::UI::Shell::IDataTransferManagerInterop, core::HSTRING};
    thread_local! { static SHARE: std::cell::RefCell<Option<(DataTransferManager, i64)>> = const { std::cell::RefCell::new(None) }; }
    let result = (|| -> windows::core::Result<()> {
        let interop = windows::core::factory::<DataTransferManager, IDataTransferManagerInterop>()?;
        let hwnd = window.hwnd().map_err(|_| windows::core::Error::from_hresult(windows::core::HRESULT(0x80004005u32 as i32)))?;
        let manager: DataTransferManager = unsafe { interop.GetForWindow(hwnd)? };
        SHARE.with(|state| { if let Some((previous, token)) = state.borrow_mut().take() { let _ = previous.RemoveDataRequested(token); } });
        let token = manager.DataRequested(&TypedEventHandler::<DataTransferManager, DataRequestedEventArgs>::new(move |_, args| {
            if let Some(args) = args.as_ref() {
                let data = args.Request()?.Data()?;
                data.Properties()?.SetTitle(&HSTRING::from(&title))?;
                data.SetWebLink(&Uri::CreateUri(&HSTRING::from(&url))?)?;
            }
            Ok(())
        }))?;
        SHARE.with(|state| *state.borrow_mut() = Some((manager, token)));
        unsafe { interop.ShowShareUIForWindow(hwnd) }
    })();
    result.map_err(|error| AppError::new("share", format!("无法打开 Windows 分享：{error}")))
}
#[cfg(not(windows))]
pub fn share_article(_: &tauri::Window, _: String, _: String) -> Result<()> {
    Err(AppError::new("share", "此平台暂不支持系统分享"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn news_image_is_hero_and_logo_stays_in_app_icon_slot() {
        let value = super::toast_xml("新闻", "摘要", Some("file:///C:/news.jpg"), "news:123", "file:///C:/logo.png");
        assert!(value.contains("<image placement=\"hero\" src=\"file:///C:/news.jpg\"/>"));
        assert!(value.contains("<image placement=\"appLogoOverride\" src=\"file:///C:/logo.png\"/>"));
        assert_eq!(value.matches("<image ").count(), 2);
    }
    #[test]
    fn notification_without_content_image_has_only_app_logo() {
        let value = super::toast_xml("回复", "摘要", None, "messages:news-replies", "file:///C:/logo.png");
        assert!(!value.contains("placement=\"hero\""));
        assert!(value.contains("<image placement=\"appLogoOverride\" src=\"file:///C:/logo.png\"/>"));
        assert_eq!(value.matches("<image ").count(), 1);
    }
    #[test]
    fn toast_content_cannot_inject_markup_or_activation() {
        let value = super::toast_xml("A&B<标题>", "<script>bad</script>", Some("file:///C:/a&b.png"), "news:1\"bad", "file:///C:/logo&app.png");
        assert!(value.contains("A&amp;B&lt;标题&gt;"));
        assert!(!value.contains("<script>"));
        assert!(value.contains("news:1&quot;bad"));
        assert!(value.contains("placement=\"hero\""));
        assert!(value.contains("placement=\"appLogoOverride\" src=\"file:///C:/logo&amp;app.png\""));
    }
}
