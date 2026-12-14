// SPDX-License-Identifier: AGPL-3.0-or-later

//! gix + git2 hybrid Git backend. The individual submodules hold the actual
//! logic, grouped by domain:
//!
//! - [`commits`] — history walk + per-commit diff.
//! - [`branches`] — local / remote branch listing + CRUD + tracking counters.
//! - [`worktree`] — dirty detection, checkout, stash, abort-merge, repo state.
//! - [`merge`] — three-strategy merge.
//! - [`remote`] — push-delete + fetch-with-prune (shares credential resolution).
//! - [`common`] — tiny helpers used across modules: repo open, error mapping,
//!   ref-name validation, short-sha formatting.
//!
//! [`GixBackend`] implements [`GitBackend`] in `backend_impl.rs` (a separate
//! file so this index stays focused on module wiring).

pub(crate) mod activity;
mod backend_impl;
pub(crate) mod blame;
mod branches;
pub(crate) mod checkout_file;
pub(crate) mod clone;
pub(crate) mod commits;
pub(crate) mod common;
pub(crate) mod config_custom;
pub(crate) mod conflict_check;
#[cfg(test)]
mod conflict_check_tests;
pub(crate) mod conflicts;
pub(crate) mod deep_link;
pub(crate) mod file_bytes;
pub(crate) mod file_content;
pub(crate) mod file_history;
pub(crate) mod gitflow;
pub(crate) mod global_git_config;
pub(crate) mod hooks;
pub(crate) mod hosting;
pub(crate) mod init;
pub(crate) mod lfs;
pub(crate) mod lfs_object;
#[cfg(test)]
mod lfs_object_tests;
pub(crate) mod lfs_progress;
#[cfg(test)]
mod lfs_tests;
pub(crate) mod link_resolve;
mod merge;
mod patches;
#[cfg(feature = "fuzzing")]
pub(crate) use patches::fuzz_mbox;
pub(crate) mod rebase;
pub(crate) mod reflog;
pub(crate) mod remote;
pub(crate) mod search;
pub(crate) mod smart_branches;
pub(crate) mod sparse_checkout;
pub(crate) mod staging;
mod stashes;
pub(crate) mod submodules;
mod tag_signing;
mod tags;
pub(crate) mod text_encoding;
#[cfg(test)]
mod text_encoding_tests;
pub(crate) mod undo;
pub(crate) mod watcher;
mod worktree;
mod worktrees;

#[derive(Debug, Default, Clone, Copy)]
pub struct GixBackend;
