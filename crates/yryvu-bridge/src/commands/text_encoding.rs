// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri commands for Preferences > Encoding.

use std::path::PathBuf;

use crate::repo::text_encoding::{
    get_repo_encoding as get_impl, set_repo_encoding as set_impl, TextEncodingOption, ENCODINGS,
};

/// The encodings the selector offers, UTF-8 first.
#[tauri::command]
pub fn text_encodings() -> Vec<TextEncodingOption> {
    ENCODINGS.to_vec()
}

/// Canonical name of the encoding the repository's files are shown in.
#[tauri::command]
pub async fn get_repo_encoding(repo_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || get_impl(&PathBuf::from(repo_path)))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Store the repository's display encoding (`gui.encoding`).
#[tauri::command]
pub async fn set_repo_encoding(repo_path: String, name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || set_impl(&PathBuf::from(repo_path), &name))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
