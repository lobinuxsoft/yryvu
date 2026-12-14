// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri commands for Preferences > Git LFS.

use std::path::PathBuf;

use crate::backend::BackendError;
use crate::repo::lfs::{self, LfsAction, LfsStatus};

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, BackendError> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn lfs_status(repo_path: String) -> Result<LfsStatus, String> {
    blocking(move || lfs::lfs_status(&PathBuf::from(repo_path))).await
}

/// `git lfs install --local` in the repository.
#[tauri::command]
pub async fn lfs_install(repo_path: String) -> Result<(), String> {
    blocking(move || lfs::lfs_install(&PathBuf::from(repo_path))).await
}

#[tauri::command]
pub async fn lfs_track(repo_path: String, pattern: String) -> Result<(), String> {
    blocking(move || lfs::lfs_track(&PathBuf::from(repo_path), &pattern)).await
}

#[tauri::command]
pub async fn lfs_untrack(repo_path: String, pattern: String) -> Result<(), String> {
    blocking(move || lfs::lfs_untrack(&PathBuf::from(repo_path), &pattern)).await
}

/// `git lfs pull`: download the current checkout's LFS files.
#[tauri::command]
pub async fn lfs_pull(repo_path: String) -> Result<(), String> {
    blocking(move || lfs::lfs_pull(&PathBuf::from(repo_path))).await
}

/// The toolbar's LFS commands: fetch, checkout, pull, push, prune.
#[tauri::command]
pub async fn lfs_run(repo_path: String, action: LfsAction) -> Result<(), String> {
    blocking(move || lfs::lfs_run(&PathBuf::from(repo_path), action)).await
}

/// The diff's Download button: fetch one LFS file's object (and, for the
/// working tree, replace its pointer file).
#[tauri::command]
pub async fn lfs_download(
    repo_path: String,
    path: String,
    source: crate::backend::FileContentSource,
) -> Result<(), String> {
    blocking(move || {
        crate::repo::lfs_object::lfs_download(&PathBuf::from(repo_path), &path, &source)
    })
    .await
}

/// Which of `paths` are stored with LFS (the file list's LFS badge).
#[tauri::command]
pub async fn lfs_tracked_paths(
    repo_path: String,
    paths: Vec<String>,
) -> Result<Vec<String>, String> {
    blocking(move || crate::repo::lfs_object::lfs_tracked_paths(&PathBuf::from(repo_path), &paths))
        .await
}
