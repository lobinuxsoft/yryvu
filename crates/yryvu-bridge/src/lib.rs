// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri command surface for yryvu — bridges the frontend to `gix` via `graph-core`.

// Input from outside the app must come back as an error, never a crash
// (#525). Tests may still unwrap; see clippy.toml.
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

pub mod backend;
pub mod commands;
#[cfg(feature = "fuzzing")]
pub mod fuzzing;
pub mod integrations;
pub mod preferences;
pub mod profiles;
pub mod repo;
pub mod templates;
pub mod terminal;
pub mod themes;
pub mod undo_log;

pub use backend::{GitBackend, GixBackend};

/// Register the Tauri `AppHandle` used to raise SSH Trust-On-First-Use
/// prompts (#508). Call once from the app's `setup` hook; without it,
/// an unknown SSH host is refused rather than prompted.
pub use repo::lfs_progress::init_app_handle as init_lfs_progress;
pub use repo::remote::tofu::init_app_handle as init_ssh_host_verification;
/// Stop the active-repo file watcher, for app shutdown.
pub use repo::watcher::unwatch as stop_repo_watcher;
