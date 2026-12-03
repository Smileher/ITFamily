use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
}
pub type Result<T> = std::result::Result<T, AppError>;

impl AppError {
    #[track_caller]
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        crate::diagnostics::error(code, std::panic::Location::caller());
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
    #[track_caller]
    pub fn storage(error: impl std::fmt::Display) -> Self {
        Self::new("storage", format!("本地数据操作失败：{error}"))
    }
}
