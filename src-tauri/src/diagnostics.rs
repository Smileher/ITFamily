use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs::{self, File, OpenOptions}, io::{self, Read, Write}, path::{Path, PathBuf}, sync::{Mutex, OnceLock}};

const FILE_LIMIT: u64 = 1024 * 1024;
const FILE_COUNT: usize = 5;
static LOGS: OnceLock<Mutex<LogFiles>> = OnceLock::new();

struct LogFiles {
    directory: PathBuf,
    limit: u64,
}

impl LogFiles {
    fn path(&self, index: usize) -> PathBuf {
        self.directory.join(if index == 0 { "diagnostic.jsonl".into() } else { format!("diagnostic.{index}.jsonl") })
    }

    fn append(&self, value: &Value) -> io::Result<()> {
        let mut bytes = serde_json::to_vec(value)?;
        bytes.push(b'\n');
        if bytes.len() as u64 > self.limit { return Err(io::Error::other("Diagnostic event exceeds file limit")); }
        fs::create_dir_all(&self.directory)?;
        let size = match fs::metadata(self.path(0)) { Ok(value) => value.len(), Err(error) if error.kind() == io::ErrorKind::NotFound => 0, Err(error) => return Err(error) };
        if size + bytes.len() as u64 > self.limit {
            self.remove(FILE_COUNT - 1)?;
            for index in (0..FILE_COUNT - 1).rev() {
                if self.path(index).exists() { fs::rename(self.path(index), self.path(index + 1))?; }
            }
        }
        OpenOptions::new().create(true).append(true).open(self.path(0))?.write_all(&bytes)
    }

    fn remove(&self, index: usize) -> io::Result<()> {
        match fs::remove_file(self.path(index)) { Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()), result => result }
    }

    fn clear(&self) -> io::Result<()> {
        for index in 0..FILE_COUNT { self.remove(index)?; }
        Ok(())
    }

    fn export(&self, destination: &Path) -> io::Result<()> {
        // Export only our fixed log filenames. Never walk the application data directory.
        let mut files = Vec::new();
        for index in 0..FILE_COUNT {
            let path = self.path(index);
            if destination == path { return Err(io::Error::other("Cannot overwrite a diagnostic log")); }
            match fs::symlink_metadata(&path) {
                Ok(meta) if meta.file_type().is_file() => {
                    let mut bytes = Vec::new();
                    File::open(&path)?.take(self.limit).read_to_end(&mut bytes)?;
                    files.push((path.file_name().unwrap().to_string_lossy().into_owned(), bytes));
                }
                Ok(_) => {},
                Err(error) if error.kind() == io::ErrorKind::NotFound => {},
                Err(error) => return Err(error),
            }
        }
        let mut archive = zip::ZipWriter::new(File::create(destination)?);
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        archive.start_file("system.json", options)?;
        archive.write_all(&serde_json::to_vec_pretty(&system_info())?)?;
        archive.start_file("README.txt", options)?;
        archive.write_all("ITFamily 诊断包：仅含平台信息和本地诊断事件，不含账号、Cookie、会话、设置、正文、草稿或数据库。日志只保留最近 5 个文件，每个最多 1 MiB；不会自动上传。\n".as_bytes())?;
        for (name, bytes) in files { archive.start_file(name, options)?; archive.write_all(&bytes)?; }
        archive.finish()?;
        Ok(())
    }
}

pub fn channel() -> &'static str {
    if option_env!("ITHOME_STORE_BUILD") == Some("1") { "store" }
    else if cfg!(target_os = "macos") { "macos" }
    else if cfg!(target_os = "linux") { "linux" }
    else if crate::updater::mode() == "installed" { "installed" }
    else { "standalone" }
}

fn system_info() -> Value {
    let session = match std::env::var("XDG_SESSION_TYPE").as_deref() { Ok("wayland") => "wayland", Ok("x11") => "x11", _ => "unknown" };
    json!({"product":"ITFamily", "version":env!("CARGO_PKG_VERSION"), "channel":channel(), "os":std::env::consts::OS,
        "arch":std::env::consts::ARCH, "webview":tauri::webview_version().unwrap_or_else(|_| "unknown".into()),
        "displaySession":session, "maxLogBytes":FILE_LIMIT * FILE_COUNT as u64, "automaticUpload":false})
}

pub fn init(directory: PathBuf) -> io::Result<()> {
    fs::create_dir_all(&directory)?;
    LOGS.set(Mutex::new(LogFiles { directory, limit: FILE_LIMIT })).map_err(|_| io::Error::other("Diagnostics already initialized"))?;
    record("startup", system_info());
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        record("panic", json!({"location":panic.location().map(|value| source(value.file(), value.line()))}));
        previous(panic);
    }));
    Ok(())
}

pub fn record(event: &'static str, details: Value) {
    if let Some(logs) = LOGS.get().and_then(|logs| logs.lock().ok()) {
        // Diagnostic I/O must never replace the original operation or its error.
        let _ = logs.append(&json!({"time":chrono::Utc::now().to_rfc3339(), "event":event, "details":details}));
    }
}

fn source(file: &str, line: u32) -> String {
    format!("{}:{line}", file.rsplit(['/', '\\']).next().unwrap_or("unknown"))
}

pub fn error(code: &str, location: &std::panic::Location<'_>) {
    let code = match code {
        "background" | "channel" | "device" | "encryption" | "forbidden" | "http" | "image" | "login" | "network" | "not_found" |
        "notification" | "page" | "permission" | "protocol" | "rate_limit" | "readonly" | "server" | "server_message" | "session" |
        "session_changed" | "share" | "storage" | "uncertain" | "url" | "validation" | "window" => code,
        _ => "other",
    };
    record("native_error", json!({"code":code, "location":source(location.file(), location.line())}));
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum FrontendEvent { RuntimeError, UnhandledRejection, InvokeFailed }

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Operation { Startup, News, Article, Comments, Account, Circle, Settings, Storage, Notification, Window, Other }

pub fn frontend(event: FrontendEvent, operation: Operation) {
    record("frontend", json!({"kind":event, "operation":operation}));
}

pub fn directory() -> io::Result<PathBuf> {
    Ok(LOGS.get().ok_or_else(|| io::Error::other("Diagnostics unavailable"))?.lock().map_err(|_| io::Error::other("Diagnostics lock unavailable"))?.directory.clone())
}

pub fn export(destination: &Path) -> io::Result<()> {
    LOGS.get().ok_or_else(|| io::Error::other("Diagnostics unavailable"))?.lock().map_err(|_| io::Error::other("Diagnostics lock unavailable"))?.export(destination)
}

pub fn clear() -> io::Result<()> {
    LOGS.get().ok_or_else(|| io::Error::other("Diagnostics unavailable"))?.lock().map_err(|_| io::Error::other("Diagnostics lock unavailable"))?.clear()?;
    record("logs_cleared", json!({}));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn temporary() -> LogFiles {
        let directory = std::env::temp_dir().join(format!("itfamily-diagnostics-{}-{}", std::process::id(), chrono::Utc::now().timestamp_nanos_opt().unwrap()));
        fs::create_dir_all(&directory).unwrap();
        LogFiles { directory, limit: 128 }
    }
    #[test]
    fn diagnostics_rotation_bounds() {
        let logs = temporary();
        let event = json!({"event":"sample"});
        let size = serde_json::to_vec(&event).unwrap().len() as u64 + 1;
        let logs = LogFiles { limit: size * 2, ..logs };
        logs.append(&event).unwrap(); logs.append(&event).unwrap();
        assert!(!logs.path(1).exists(), "exact boundary must not rotate");
        logs.append(&event).unwrap();
        assert_eq!(fs::metadata(logs.path(1)).unwrap().len(), size * 2);
        for _ in 0..30 { logs.append(&event).unwrap(); }
        let files: Vec<_> = fs::read_dir(&logs.directory).unwrap().collect();
        assert_eq!(files.len(), FILE_COUNT);
        for file in files { assert!(file.unwrap().metadata().unwrap().len() <= logs.limit); }
        fs::remove_dir_all(logs.directory).unwrap();
    }
    #[test]
    fn diagnostics_export_allowlist_and_privacy() {
        let logs = temporary();
        logs.append(&json!({"event":"startup"})).unwrap();
        fs::write(logs.directory.join("session.enc"), "secret-cookie").unwrap();
        fs::write(logs.directory.join("settings.json"), "private-setting").unwrap();
        let destination = logs.directory.join("export.zip");
        logs.export(&destination).unwrap();
        let mut archive = zip::ZipArchive::new(File::open(destination).unwrap()).unwrap();
        assert_eq!(archive.len(), 3);
        let names: Vec<_> = archive.file_names().map(str::to_owned).collect();
        assert!(names.contains(&"system.json".into()) && names.contains(&"diagnostic.jsonl".into()) && names.contains(&"README.txt".into()));
        let mut system = String::new(); archive.by_name("system.json").unwrap().read_to_string(&mut system).unwrap();
        let system: Value = serde_json::from_str(&system).unwrap();
        assert_eq!(system["automaticUpload"], false);
        assert!(system.get("account").is_none() && system.get("path").is_none());
        let mut log = String::new(); archive.by_name("diagnostic.jsonl").unwrap().read_to_string(&mut log).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&log).unwrap()["event"], "startup");
        drop(archive); fs::remove_dir_all(logs.directory).unwrap();
    }
    #[test]
    fn diagnostics_clear_preserves_unrelated_files_and_export_empty() {
        let logs = temporary(); logs.append(&json!({"event":"sample"})).unwrap();
        fs::write(logs.directory.join("settings.json"), "keep").unwrap();
        logs.clear().unwrap(); logs.clear().unwrap();
        assert_eq!(fs::read_to_string(logs.directory.join("settings.json")).unwrap(), "keep");
        let destination = logs.directory.join("empty.zip"); logs.export(&destination).unwrap();
        assert_eq!(zip::ZipArchive::new(File::open(destination).unwrap()).unwrap().len(), 2);
        fs::remove_dir_all(logs.directory).unwrap();
    }
    #[test]
    fn diagnostics_io_failure_and_oversized_event() {
        let logs = temporary();
        assert!(logs.append(&json!({"event":"x".repeat(200)})).is_err());
        fs::write(logs.path(0), "retain").unwrap();
        assert!(logs.export(&logs.path(0)).is_err());
        assert_eq!(fs::read_to_string(logs.path(0)).unwrap(), "retain");
        assert!(logs.export(&logs.directory.join("missing/export.zip")).is_err());
        fs::remove_dir_all(logs.directory).unwrap();
    }
    #[test]
    fn diagnostics_frontend_rejects_arbitrary_content() {
        assert!(serde_json::from_str::<FrontendEvent>("\"secret-cookie\"").is_err());
        assert!(serde_json::from_str::<Operation>("\"https://example.com/?token=private\"").is_err());
        assert_eq!(source("C:\\Users\\private\\src\\auth.rs", 42), "auth.rs:42");
    }
}
