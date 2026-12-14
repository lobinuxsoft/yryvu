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
mod conflicts;
mod deep_link;
mod file_bytes;
mod file_content;
mod file_history;
mod gitflow;
mod hooks;
mod init;
mod integration_routing;
mod integrations;
mod issue_tracker;
mod merge;
mod pr_detail;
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
mod themes;
mod tools;
mod undo;
mod validate;
mod worktree;
mod worktrees;

pub use activity::*;
pub use auth::*;
pub use branches::*;
pub use cli_import::*;
pub use clone::*;
pub use commits::*;
pub use conflicts::*;
pub use deep_link::*;
pub use file_bytes::*;
pub use file_content::*;
pub use file_history::*;
pub use gitflow::*;
pub use hooks::*;
pub use init::*;
pub use integrations::*;
pub use issue_tracker::*;
pub use merge::*;
pub use pr_detail::*;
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
pub use themes::*;
pub use tools::*;
pub use undo::*;
pub use validate::*;
pub use worktree::*;
pub use worktrees::*;
