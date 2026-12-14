// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::PathBuf;

use crate::backend::{GitBackend, RepoStateInfo};
use crate::repo::GixBackend;

#[tauri::command]
pub async fn is_working_tree_dirty(repo_path: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .is_working_tree_dirty(&PathBuf::from(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn checkout_branch(repo_path: String, name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = GixBackend.checkout_branch(&PathBuf::from(&repo_path), &name);
        super::with_lfs_content(&repo_path, true, result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn checkout_remote_tracking(
    repo_path: String,
    full_remote_name: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result =
            GixBackend.checkout_remote_tracking(&PathBuf::from(&repo_path), &full_remote_name);
        super::with_lfs_content(&repo_path, true, result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stash_push(
    repo_path: String,
    message: Option<String>,
    include_untracked: Option<bool>,
    include_ignored: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .stash_push(
                &PathBuf::from(&repo_path),
                message.as_deref(),
                include_untracked.unwrap_or(true),
                include_ignored.unwrap_or(false),
            )
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stash_pop(repo_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = GixBackend.stash_pop(&PathBuf::from(&repo_path));
        super::with_lfs_content(&repo_path, false, result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stash_pop_at(repo_path: String, index: usize) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = GixBackend.stash_pop_at(&PathBuf::from(&repo_path), index);
        super::with_lfs_content(&repo_path, false, result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stash_apply(repo_path: String, index: usize) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = GixBackend.stash_apply(&PathBuf::from(&repo_path), index);
        super::with_lfs_content(&repo_path, false, result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stash_drop(repo_path: String, index: usize) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .stash_drop(&PathBuf::from(&repo_path), index)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn stash_count(repo_path: String) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .stash_count(&PathBuf::from(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn abort_merge(repo_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .abort_merge(&PathBuf::from(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn repo_state(repo_path: String) -> Result<RepoStateInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        GixBackend
            .repo_state(&PathBuf::from(&repo_path))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
