use crate::error::{AppError, Result};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, Window};
use windows::Win32::{
    Foundation::RECT,
    UI::WindowsAndMessaging::{GetWindowPlacement, SetWindowPlacement, WINDOWPLACEMENT, SW_SHOWMAXIMIZED, SW_SHOWNORMAL},
};

#[derive(Default)]
pub struct WindowMemory {
    maximized: AtomicBool,
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
struct SavedPlacement {
    normal_position: [i32; 4],
    maximized: bool,
}

impl SavedPlacement {
    fn capture(value: &WINDOWPLACEMENT, minimized: bool, was_maximized: bool) -> Self {
        let rect = value.rcNormalPosition;
        Self {
            normal_position: [rect.left, rect.top, rect.right, rect.bottom],
            // A minimized window must reopen in its preceding normal/maximized state.
            maximized: if minimized { was_maximized } else { value.showCmd == SW_SHOWMAXIMIZED.0 as u32 },
        }
    }

    fn placement(&self) -> Result<WINDOWPLACEMENT> {
        let [left, top, right, bottom] = self.normal_position;
        let width = i64::from(right) - i64::from(left);
        let height = i64::from(bottom) - i64::from(top);
        if !(1..=i64::from(i32::MAX)).contains(&width) || !(1..=i64::from(i32::MAX)).contains(&height) {
            return Err(AppError::new("window_state", "保存的窗口尺寸无效"));
        }
        Ok(WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            showCmd: if self.maximized { SW_SHOWMAXIMIZED.0 as u32 } else { SW_SHOWNORMAL.0 as u32 },
            rcNormalPosition: RECT { left, top, right, bottom },
            ..Default::default()
        })
    }
}

pub fn resized(window: &Window) {
    if window.label() != "main" || window.is_minimized().unwrap_or(true) { return; }
    if let Ok(maximized) = window.is_maximized() {
        window.state::<WindowMemory>().maximized.store(maximized, Ordering::Relaxed);
    }
}

pub fn save(window: &Window) -> Result<()> {
    let mut placement = WINDOWPLACEMENT {
        length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    unsafe { GetWindowPlacement(window.hwnd().map_err(AppError::storage)?, &mut placement) }.map_err(AppError::storage)?;
    let saved = SavedPlacement::capture(&placement, window.is_minimized().map_err(AppError::storage)?,
        window.state::<WindowMemory>().maximized.load(Ordering::Relaxed));
    saved.placement()?;
    let path = window.app_handle().path().app_local_data_dir().map_err(AppError::storage)?.join("window-state.json");
    crate::store::atomic_write(&path, &serde_json::to_vec_pretty(&saved).map_err(AppError::storage)?)
        .map_err(AppError::storage)
}

pub fn restore(window: &Window) -> Result<()> {
    let path = window.app_handle().path().app_local_data_dir().map_err(AppError::storage)?.join("window-state.json");
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(AppError::storage(error)),
    };
    let saved: SavedPlacement = serde_json::from_slice(&bytes).map_err(|_| AppError::new("window_state", "窗口记忆文件无法解析"))?;
    let placement = saved.placement()?;
    window.state::<WindowMemory>().maximized.store(saved.maximized, Ordering::Relaxed);
    // Native placement retains the normal rectangle when maximized and brings
    // completely off-screen windows back onto a currently connected display.
    unsafe { SetWindowPlacement(window.hwnd().map_err(AppError::storage)?, &placement) }.map_err(AppError::storage)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normal_and_maximized_placement_keep_the_restore_rectangle() {
        for maximized in [false, true] {
            let expected = SavedPlacement { normal_position: [-1400, 80, -200, 880], maximized };
            let native = expected.placement().unwrap();
            assert_eq!(native.length, std::mem::size_of::<WINDOWPLACEMENT>() as u32);
            assert_eq!(native.showCmd, if maximized { 3 } else { 1 });
            let saved = SavedPlacement::capture(&native, false, !maximized);
            assert_eq!(saved, expected);
            assert_eq!(serde_json::from_slice::<SavedPlacement>(&serde_json::to_vec(&saved).unwrap()).unwrap(), expected);
        }
    }

    #[test]
    fn minimizing_preserves_the_preceding_show_state() {
        let mut native = SavedPlacement { normal_position: [120, 80, 1400, 940], maximized: false }.placement().unwrap();
        native.showCmd = 2;
        for was_maximized in [false, true] {
            let saved = SavedPlacement::capture(&native, true, was_maximized);
            assert_eq!(saved.maximized, was_maximized);
            assert_eq!(saved.normal_position, [120, 80, 1400, 940]);
            assert_eq!(saved.placement().unwrap().showCmd, if was_maximized { 3 } else { 1 });
        }
    }

    #[test]
    fn invalid_saved_rectangles_are_rejected() {
        for normal_position in [[0, 0, 0, 860], [0, 0, 1280, -1], [20, 0, 10, 860], [i32::MIN, 0, i32::MAX, 860]] {
            let error = SavedPlacement { normal_position, maximized: false }.placement().unwrap_err();
            assert_eq!(error.code, "window_state");
        }
        assert!(serde_json::from_str::<SavedPlacement>("{broken").is_err());
    }
}
