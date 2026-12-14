// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri commands for Git hooks (issue #192).

use std::path::PathBuf;

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

use crate::repo::hooks::{
    hook_script_path, hooks_overview as hooks_overview_impl,
    install_hook_template as install_hook_template_impl, list_hooks as list_hooks_impl,
    make_hook_executable as make_hook_executable_impl, set_hook_enabled as set_hook_enabled_impl,
    set_hooks_path as set_hooks_path_impl, HookEntry, HooksError, HooksOverview,
};

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, HooksError> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_hooks(repo_path: String) -> Result<Vec<HookEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || list_hooks_impl(&PathBuf::from(repo_path)))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_hook_enabled(
    repo_path: String,
    name: String,
    enabled: bool,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        set_hook_enabled_impl(&PathBuf::from(repo_path), &name, enabled)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

/// Resolve the on-disk script path for `name` (active or disabled) and
/// hand it to the OS default opener. The user's preferred editor for
/// shell scripts handles the rest — yryvu doesn't ship its own editor.
#[tauri::command]
pub async fn open_hook_script(
    app: AppHandle,
    repo_path: String,
    name: String,
) -> Result<(), String> {
    let path: PathBuf = tauri::async_runtime::spawn_blocking(move || {
        hook_script_path(&PathBuf::from(repo_path), &name)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

/// Every hook Git knows about with its state, plus extra scripts, the
/// hooks folder and the hook manager in use (if any).
#[tauri::command]
pub async fn hooks_overview(repo_path: String) -> Result<HooksOverview, String> {
    blocking(move || hooks_overview_impl(&PathBuf::from(repo_path))).await
}

/// Write Yryvu's starter script for `name` into the hooks folder and
/// open it in the OS editor so the user can adapt it.
#[tauri::command]
pub async fn install_hook_template(
    app: AppHandle,
    repo_path: String,
    name: String,
) -> Result<(), String> {
    let path =
        blocking(move || install_hook_template_impl(&PathBuf::from(repo_path), &name)).await?;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn make_hook_executable(repo_path: String, name: String) -> Result<(), String> {
    blocking(move || make_hook_executable_impl(&PathBuf::from(repo_path), &name)).await
}

/// Set (`Some`) or clear (`None`) this repo's `core.hooksPath`.
#[tauri::command]
pub async fn set_hooks_path(repo_path: String, dir: Option<String>) -> Result<(), String> {
    blocking(move || {
        set_hooks_path_impl(
            &PathBuf::from(repo_path),
            dir.as_deref().map(std::path::Path::new),
        )
    })
    .await
}
