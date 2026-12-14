// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri command for conflict detection (status bar warning).

use std::path::PathBuf;

use crate::repo::conflict_check::{check_branch_conflicts as check_impl, ConflictCheck};

/// Would merging the checked-out branch into its target conflict?
#[tauri::command]
pub async fn check_branch_conflicts(
    repo_path: String,
    targets: Vec<String>,
    excluded: Vec<String>,
) -> Result<Option<ConflictCheck>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        check_impl(&PathBuf::from(repo_path), &targets, &excluded)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
