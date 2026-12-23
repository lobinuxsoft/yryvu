// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri command surface, grouped by Git-operation domain. Each submodule
//! owns its `#[tauri::command]` wrappers; this barrel re-exports them so the
//! `invoke_handler` registration in `src-tauri/src/lib.rs` and any other
//! caller continues to reach them as `yryvu_bridge::commands::foo`.

mod activity;
mod auth;
mod branches;
mod cli_import;
mod clone;
mod commits;
mod conflict_check;
mod conflicts;
mod deep_link;
mod file_bytes;
mod file_content;
mod file_history;
mod git_global;
mod gitflow;
mod hooks;
mod init;
mod integration_routing;
mod integrations;
mod issue_tracker;
mod lfs;
mod merge;
mod pr_detail;
mod pr_review;
mod preferences;
mod profiles;
mod rebase;
mod release_notes;
mod remote;
mod repo_management;
mod repo_watch;
mod search;
mod smart_branches;
mod sparse_checkout;
mod ssh;
mod staging;
mod stashes;
mod submodules;
mod tags;
mod templates;
mod terminal;
mod text_encoding;
mod themes;
mod tools;
mod undo;
mod validate;
mod worktree;
mod worktrees;

pub use activity::*;
pub use auth::*;
pub use branches::*;

/// Finish a command whose operation libgit2 checked files out for: in an
/// LFS repository, put the real content in place of the pointer files
/// (`download` also fetches what's missing). Errors pass through as is.
pub(crate) fn with_lfs_content<T>(
    repo_path: &str,
    download: bool,
    result: Result<T, crate::backend::BackendError>,
) -> Result<T, String> {
    if result.is_ok() {
        let path = std::path::Path::new(repo_path);
        if download {
            crate::repo::lfs::after_checkout(path);
        } else {
            crate::repo::lfs::after_write(path, &[]);
        }
    }
    result.map_err(|e| e.to_string())
}
pub use cli_import::*;
pub use clone::*;
pub use commits::*;
pub use conflict_check::*;
pub use conflicts::*;
pub use deep_link::*;
pub use file_bytes::*;
pub use file_content::*;
pub use file_history::*;
pub use git_global::*;
pub use gitflow::*;
pub use hooks::*;
pub use init::*;
pub use integrations::*;
pub use issue_tracker::*;
pub use lfs::*;
pub use merge::*;
pub use pr_detail::*;
pub use pr_review::*;
pub use preferences::*;
pub use profiles::*;
pub use rebase::*;
pub use release_notes::*;
pub use remote::*;
pub use repo_management::*;
pub use repo_watch::*;
pub use search::*;
pub use smart_branches::*;
pub use sparse_checkout::*;
pub use ssh::*;
pub use staging::*;
pub use stashes::*;
pub use submodules::*;
pub use tags::*;
pub use templates::*;
pub use terminal::*;
pub use text_encoding::*;
pub use themes::*;
pub use tools::*;
pub use undo::*;
pub use validate::*;
pub use worktree::*;
pub use worktrees::*;
