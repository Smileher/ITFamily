use crate::{api::Api, error::{AppError, Result}};
use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;

const REPO: &str = "https://github.com/Smileher/ITFamily";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheck {
    pub mode: &'static str,
    pub available: bool,
    pub version: String,
    pub url: String,
    pub can_install: bool,
}

pub fn mode() -> &'static str {
    if option_env!("ITHOME_STORE_BUILD") == Some("1") { return "store"; }
    if cfg!(debug_assertions) { return "development"; }
    #[cfg(windows)]
    if installed_here() { return "installed"; }
    "portable"
}

#[cfg(windows)]
fn installed_here() -> bool {
    use windows::{core::w, Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6464KEY}};
    let mut buffer = [0u16; 32768];
    let mut bytes = (buffer.len() * 2) as u32;
    let result = unsafe { RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ITFamily"), w!("InstallLocation"), RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY, None, Some(buffer.as_mut_ptr().cast()), Some(&mut bytes)) };
    if result.is_err() { return false; }
    let end = buffer.iter().position(|value| *value == 0).unwrap_or(buffer.len());
    let location = String::from_utf16_lossy(&buffer[..end]);
    std::env::current_exe().is_ok_and(|exe| matches_install(&exe, &location))
}

#[cfg(any(windows, test))]
fn matches_install(executable: &std::path::Path, location: &str) -> bool {
    let installed = std::path::Path::new(location.trim_matches('"'));
    // Check this executable's actual install directory; a copied portable EXE stays portable.
    installed.join("uninstall.exe").is_file() && executable.parent().and_then(|p| p.canonicalize().ok()).zip(installed.canonicalize().ok()).is_some_and(|(current, installed)| current == installed)
}

fn version_numbers(raw: &str) -> Option<[u64; 3]> {
    let mut parts = raw.strip_prefix('v').unwrap_or(raw).split('.');
    let parse = |part: &str| if !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()) { part.parse().ok() } else { None };
    let values = [parse(parts.next()?)?, parse(parts.next()?)?, parse(parts.next()?)?];
    if parts.next().is_some() { None } else { Some(values) }
}

async fn latest(api: &Api) -> Result<Value> {
    // Include this project's Preview releases; GitHub /latest excludes prereleases.
    let response = api.get("https://api.github.com/repos/Smileher/ITFamily/releases?per_page=100").await?;
    let value: Value = response.json().await.map_err(crate::api::network)?;
    value.as_array().ok_or_else(|| AppError::new("protocol", "版本服务响应格式已变化"))?.iter()
        .filter(|release| release.get("draft") == Some(&Value::Bool(false)))
        .filter(|release| release["assets"].as_array().is_some_and(|assets| assets.iter().any(|asset| asset["name"].as_str().is_some_and(|name| name.starts_with("ITFamily_") && (name.ends_with("_portable.zip") || name.ends_with("_setup.exe") || name.ends_with("_mac_arm64.dmg") || name.ends_with("_linux_x64.deb"))))))
        .filter_map(|release| version_numbers(release["tag_name"].as_str()?).map(|version| (version, release)))
        .max_by_key(|(version, _)| *version).map(|(_, release)| release.clone())
        .ok_or_else(|| AppError::new("update", "尚未找到已发布的桌面版本"))
}

pub async fn check(app: &AppHandle, api: &Api) -> Result<UpdateCheck> {
    let mode = mode();
    let current = app.package_info().version.to_string();
    if mode == "store" {
        use tauri_plugin_opener::OpenerExt;
        app.opener().open_url("ms-windows-store://pdp/?productid=9PL7J9WNJTJC", None::<&str>).map_err(AppError::storage)?;
        return Ok(UpdateCheck { mode, available: false, version: current, url: String::new(), can_install: false });
    }
    let release = latest(api).await?;
    let tag = release["tag_name"].as_str().unwrap();
    let version = tag.trim_start_matches('v').to_string();
    let available = version_numbers(&version) > version_numbers(&current);
    let suffix = if cfg!(target_arch = "aarch64") { "_arm64_setup.exe" } else { "_x64_setup.exe" };
    let can_install = mode == "installed" && release["assets"].as_array().is_some_and(|assets| {
        assets.iter().any(|asset| asset["name"] == "latest.json") && assets.iter().any(|asset| asset["name"].as_str().is_some_and(|name| name.ends_with(suffix)))
    });
    Ok(UpdateCheck { mode, available, version, url: format!("{REPO}/releases/tag/{tag}"), can_install })
}

pub async fn install(app: &AppHandle, api: &Api, expected: &str) -> Result<()> {
    if mode() != "installed" { return Err(AppError::new("update", "仅安装版可静默更新；商店版由 Microsoft Store 管理，便携版请手动下载")); }
    let checked = check(app, api).await?;
    if !checked.available || !checked.can_install || checked.version != expected { return Err(AppError::new("update", "可用版本已变化，请重新检查更新")); }
    #[cfg(windows)]
    {
        use tauri_plugin_updater::UpdaterExt;
        let endpoint = format!("{REPO}/releases/download/v{expected}/latest.json").parse().map_err(|_| AppError::new("update", "更新地址无效"))?;
        let updater = app.updater_builder().endpoints(vec![endpoint]).map_err(update_error)?.build().map_err(update_error)?;
        let update = updater.check().await.map_err(update_error)?.ok_or_else(|| AppError::new("update", "当前已是最新版本"))?;
        if update.version != expected { return Err(AppError::new("update", "更新清单版本不匹配，请稍后重试")); }
        update.download_and_install(|_, _| {}, || {}).await.map_err(update_error)?;
    }
    Ok(())
}

#[cfg(windows)]
fn update_error(error: impl std::fmt::Display) -> AppError { AppError::new("update", format!("更新未完成：{error}")) }

#[cfg(test)]
mod tests {
    #[test]
    fn update_versions_compare_numerically_and_reject_invalid_tags() {
        assert!(super::version_numbers("v0.1.12") > super::version_numbers("0.1.9"));
        assert_eq!(super::version_numbers("v0.1.11"), super::version_numbers("0.1.11"));
        for invalid in ["1.2", "1.2.3.4", "1.2.bad", "1.2.3/evil", "1.2.3-preview", "+1.2.3", "1.+2.3", "1.2.+3", "1..3"] { assert_eq!(super::version_numbers(invalid), None); }
    }
    #[test]
    fn copied_portable_executable_does_not_update_an_installed_copy() {
        let root = std::env::temp_dir().join(format!("itfamily-update-mode-{}", std::process::id()));
        std::fs::create_dir_all(root.join("installed")).unwrap();
        std::fs::create_dir_all(root.join("portable")).unwrap();
        let installed = root.join("installed");
        let path = installed.to_string_lossy().into_owned();
        assert!(!super::matches_install(&installed.join("ITFamily.exe"), &path));
        std::fs::write(installed.join("uninstall.exe"), b"fixture").unwrap();
        assert!(super::matches_install(&installed.join("ITFamily.exe"), &format!("\"{path}\"")));
        assert!(!super::matches_install(&root.join("portable/ITFamily.exe"), &path));
        std::fs::remove_dir_all(root).unwrap();
    }
}
