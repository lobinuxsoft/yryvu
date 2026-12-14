// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::PathBuf;

use crate::backend::{
    FetchReport, GitBackend, MergeResult, MergeStrategy, PushOptions, RemoteInfo,
};
use crate::repo::GixBackend;

#[tauri::command]
pub async fn delete_remote_branch(
    repo_path: String,
    remote: String,
    name: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .delete_remote_branch(&PathBuf::from(&repo_path), &remote, &name)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Fetch one remote, or all of them. `prune` (default true) follows
/// Preferences > General > Prune on fetch; `background` (auto-fetch)
/// keeps SSH prompts from popping up on their own.
#[tauri::command]
pub async fn fetch_prune(
    repo_path: String,
    remote: Option<String>,
    prune: Option<bool>,
    background: Option<bool>,
) -> Result<FetchReport, String> {
    let mode = crate::repo::remote::FetchMode {
        prune: prune.unwrap_or(true),
        background: background.unwrap_or(false),
    };
    tauri::async_runtime::spawn_blocking(move || {
        crate::repo::remote::fetch(&PathBuf::from(&repo_path), remote.as_deref(), mode)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_remote_url(repo_path: String, remote_name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .get_remote_url(&PathBuf::from(&repo_path), &remote_name)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn add_remote(repo_path: String, name: String, url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .add_remote(&PathBuf::from(&repo_path), &name, &url)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn remove_remote(repo_path: String, name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .remove_remote(&PathBuf::from(&repo_path), &name)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_remote_url(repo_path: String, name: String, url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .set_remote_url(&PathBuf::from(&repo_path), &name, &url)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_remotes_detailed(repo_path: String) -> Result<Vec<RemoteInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .list_remotes_detailed(&PathBuf::from(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Returns the refspecs libgit2 left pointing at the old name because
/// they had been customised by hand. Empty in the common case; the UI
/// warns when it isn't.
#[tauri::command]
pub async fn rename_remote(
    repo_path: String,
    old_name: String,
    new_name: String,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .rename_remote(&PathBuf::from(&repo_path), &old_name, &new_name)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// `url: None` clears `remote.<name>.pushurl` so pushes follow the fetch
/// URL again.
#[tauri::command]
pub async fn set_remote_push_url(
    repo_path: String,
    name: String,
    url: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .set_remote_push_url(&PathBuf::from(&repo_path), &name, url.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn push(repo_path: String, options: Option<PushOptions>) -> Result<(), String> {
    let opts = options.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .push(&PathBuf::from(&repo_path), opts)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pull(
    repo_path: String,
    remote: Option<String>,
    strategy: MergeStrategy,
) -> Result<MergeResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = GixBackend.pull(&PathBuf::from(&repo_path), remote.as_deref(), strategy);
        super::with_lfs_content(&repo_path, true, result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn force_pull(repo_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = GixBackend.force_pull(&PathBuf::from(&repo_path));
        super::with_lfs_content(&repo_path, true, result)
    })
    .await
    .map_err(|e| e.to_string())?
}
