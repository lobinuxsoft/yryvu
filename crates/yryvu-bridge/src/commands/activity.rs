// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri command for the activity timeline (#23).

use std::path::PathBuf;

use crate::repo::activity::{list_activity, ActivityPage};

/// Most entries one call returns, whatever the caller asks for.
const MAX_LIMIT: usize = 20_000;

#[tauri::command]
pub async fn get_activity(
    repo_path: String,
    since: i64,
    until: i64,
    limit: usize,
) -> Result<ActivityPage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        list_activity(
            &PathBuf::from(repo_path),
            since,
            until,
            limit.min(MAX_LIMIT),
        )
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
