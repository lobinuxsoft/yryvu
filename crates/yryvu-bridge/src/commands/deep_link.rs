// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::PathBuf;

use serde::Serialize;

use crate::repo::deep_link::{self, LinkTarget, RepoLink};
use crate::repo::link_resolve;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedLink {
    pub link: RepoLink,
    /// Hold the repo: root commit plus a remote with the link's URL.
    pub matches: Vec<String>,
    /// Hold the root commit but lack the link's remote (#520).
    pub missing_remote: Vec<String>,
    /// Candidate paths that no longer exist, for the caller to prune.
    pub gone: Vec<String>,
}

fn strings(paths: Vec<PathBuf>) -> Vec<String> {
    paths
        .into_iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[tauri::command]
pub async fn build_repo_link(repo_path: String, target: LinkTarget) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        deep_link::build_link(&PathBuf::from(repo_path), target).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Parse `url` and list which of `candidates` hold that repo.
#[tauri::command]
pub async fn resolve_repo_link(
    url: String,
    candidates: Vec<String>,
) -> Result<ResolvedLink, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let link = deep_link::parse_link(&url)?;
        let paths: Vec<PathBuf> = candidates.into_iter().map(PathBuf::from).collect();
        let res = link_resolve::resolve(&paths, &link);
        Ok(ResolvedLink {
            link,
            matches: strings(res.matches),
            missing_remote: strings(res.missing_remote),
            gone: strings(res.gone),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Commit the link's target points at in `repo_path`, or `null` when it
/// isn't there yet (#520 — the caller offers a fetch).
#[tauri::command]
pub async fn link_target_sha(
    repo_path: String,
    target: LinkTarget,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        link_resolve::target_sha(&PathBuf::from(repo_path), &target).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A free remote name to offer when adding the link's remote (#520).
#[tauri::command]
pub async fn suggest_remote_name(repo_path: String, url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        link_resolve::suggest_remote_name(&PathBuf::from(repo_path), &url)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
