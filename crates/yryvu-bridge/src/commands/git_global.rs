// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri commands for the global Git settings in Preferences > General.

use crate::repo::global_git_config::{
    open_global, read_settings, write_setting, GlobalGitSettings,
};

#[tauri::command]
pub async fn global_git_settings() -> Result<GlobalGitSettings, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut config = open_global().map_err(|e| e.to_string())?;
        let snapshot = config.snapshot().map_err(|e| e.to_string())?;
        Ok(read_settings(&snapshot))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Set (`Some`) or remove (`None`) `core.autocrlf` or `core.longpaths`
/// in the user's global `.gitconfig`. Any other key is refused.
#[tauri::command]
pub async fn set_global_git_setting(key: String, value: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut config = open_global().map_err(|e| e.to_string())?;
        write_setting(&mut config, &key, value.as_deref()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
