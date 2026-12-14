// SPDX-License-Identifier: AGPL-3.0-or-later

//! Git LFS (Preferences > Git LFS), through the `git-lfs` binary the way
//! GitKraken does it. Neither libgit2 nor gix runs the LFS filter, so:
//!
//! - Staging an LFS-tracked file goes through `git add`, which runs the
//!   clean filter and stores a pointer. libgit2 would store the whole
//!   binary in the repository.
//! - After a pull, a branch or commit checkout, or a discard, `git lfs`
//!   replaces the pointer files libgit2 wrote with the real content.
//! - Push needs nothing here: the pre-push hook `git lfs install` adds
//!   (run since #549) uploads the objects.
//!
//! Every `git` call passes the LFS filter settings with `-c`, so it works
//! even where `git lfs install` was never run globally.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde::{Deserialize, Serialize};

use super::common::{git2_err, open_git2};
use super::hooks::{hide_console_window, resolve_hooks_dir};
use crate::backend::BackendError;

/// What the Git LFS panel shows.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LfsStatus {
    /// `git lfs version` output, `None` when git-lfs isn't installed.
    pub version: Option<String>,
    /// The repository's pre-push hook calls git-lfs, so pushes upload
    /// LFS objects (`git lfs install` sets that up).
    pub initialized: bool,
    /// Patterns tracked in the repository's root `.gitattributes`.
    pub patterns: Vec<String>,
}

const FILTER_CONFIG: &[&str] = &[
    "-c",
    "filter.lfs.clean=git-lfs clean -- %f",
    "-c",
    "filter.lfs.smudge=git-lfs smudge -- %f",
    "-c",
    "filter.lfs.process=git-lfs filter-process",
    "-c",
    "filter.lfs.required=true",
];

pub(super) fn err(msg: impl Into<String>) -> BackendError {
    BackendError::Git(anyhow::anyhow!(msg.into()))
}

pub(super) fn workdir(repo_path: &Path) -> Result<PathBuf, BackendError> {
    let repo = open_git2(repo_path)?;
    repo.workdir()
        .map(Path::to_path_buf)
        .ok_or_else(|| err("Git LFS needs a repository with a working tree"))
}

/// Run `git <args>` in `cwd` with the LFS filter configured and no
/// terminal prompts (there is no terminal to answer them).
fn git(cwd: &Path, args: &[&str], progress: bool) -> Result<Output, BackendError> {
    let mut cmd = Command::new("git");
    cmd.args(FILTER_CONFIG)
        .args(args)
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0");
    hide_console_window(&mut cmd);
    let watch = progress.then(super::lfs_progress::watch).flatten();
    if let Some(w) = &watch {
        let (key, value) = w.env();
        cmd.env(key, value);
    }
    let out = cmd
        .output()
        .map_err(|e| err(format!("could not run git: {e}")));
    if let Some(w) = watch {
        w.finish();
    }
    out
}

pub(super) fn git_ok(cwd: &Path, args: &[&str]) -> Result<String, BackendError> {
    run_ok(cwd, args, false)
}

/// [`git_ok`] for a command that moves LFS objects: the UI shows its
/// progress.
pub(super) fn git_ok_transfer(cwd: &Path, args: &[&str]) -> Result<String, BackendError> {
    run_ok(cwd, args, true)
}

fn run_ok(cwd: &Path, args: &[&str], progress: bool) -> Result<String, BackendError> {
    let out = git(cwd, args, progress)?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(err(format!("git {} failed: {stderr}", args.join(" "))))
    }
}

/// `git lfs version`, or `None` when git-lfs isn't installed.
pub fn lfs_version() -> Option<String> {
    let mut cmd = Command::new("git");
    cmd.args(["lfs", "version"]);
    hide_console_window(&mut cmd);
    let out = cmd.output().ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
        .filter(|v| !v.is_empty())
}

pub(super) fn require_lfs() -> Result<(), BackendError> {
    lfs_version().map(|_| ()).ok_or_else(|| {
        err("git-lfs isn't installed. Install Git LFS from git-lfs.com and try again.")
    })
}

/// Patterns with `filter=lfs` in the root `.gitattributes`.
fn tracked_patterns(workdir: &Path) -> Vec<String> {
    let Ok(text) = std::fs::read_to_string(workdir.join(".gitattributes")) else {
        return Vec::new();
    };
    text.lines()
        .map(str::trim)
        .filter(|l| !l.starts_with('#'))
        .filter_map(|l| {
            let mut parts = l.split_whitespace();
            let pattern = parts.next()?;
            parts
                .any(|attr| attr == "filter=lfs")
                .then(|| pattern.to_string())
        })
        .collect()
}

/// Whether the repository tracks anything with LFS.
fn uses_lfs(workdir: &Path) -> bool {
    !tracked_patterns(workdir).is_empty()
}

fn hooks_installed(repo_path: &Path) -> bool {
    resolve_hooks_dir(repo_path)
        .ok()
        .and_then(|dir| std::fs::read_to_string(dir.join("pre-push")).ok())
        .is_some_and(|hook| hook.contains("git lfs") || hook.contains("git-lfs"))
}

pub fn lfs_status(repo_path: &Path) -> Result<LfsStatus, BackendError> {
    let workdir = workdir(repo_path)?;
    Ok(LfsStatus {
        version: lfs_version(),
        initialized: hooks_installed(repo_path),
        patterns: tracked_patterns(&workdir),
    })
}

/// `git lfs install --local`: the LFS filter in the repository's config
/// and its hooks (pre-push uploads objects).
pub fn lfs_install(repo_path: &Path) -> Result<(), BackendError> {
    require_lfs()?;
    git_ok(&workdir(repo_path)?, &["lfs", "install", "--local"]).map(|_| ())
}

fn check_pattern(pattern: &str) -> Result<&str, BackendError> {
    let p = pattern.trim();
    if p.is_empty() || p.starts_with('-') || p.contains(['\n', '\r']) {
        return Err(err(format!("not a file pattern: '{pattern}'")));
    }
    Ok(p)
}

/// `git lfs track <pattern>`: adds the pattern to `.gitattributes`.
pub fn lfs_track(repo_path: &Path, pattern: &str) -> Result<(), BackendError> {
    require_lfs()?;
    let p = check_pattern(pattern)?;
    git_ok(&workdir(repo_path)?, &["lfs", "track", p]).map(|_| ())
}

/// `git lfs untrack <pattern>`: removes it from `.gitattributes`. Files
/// already committed stay in LFS.
pub fn lfs_untrack(repo_path: &Path, pattern: &str) -> Result<(), BackendError> {
    require_lfs()?;
    let p = check_pattern(pattern)?;
    git_ok(&workdir(repo_path)?, &["lfs", "untrack", p]).map(|_| ())
}

/// `git lfs pull`: download the current checkout's LFS files and put
/// them in the working tree.
pub fn lfs_pull(repo_path: &Path) -> Result<(), BackendError> {
    require_lfs()?;
    git_ok_transfer(&workdir(repo_path)?, &["lfs", "pull"]).map(|_| ())
}

/// The toolbar's LFS commands, over every LFS file (GitKraken's LFS
/// button has the same five).
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LfsAction {
    /// Download the current checkout's objects into the LFS cache.
    Fetch,
    /// Replace pointer files with content from the LFS cache.
    Checkout,
    /// Fetch, then checkout.
    Pull,
    /// Upload every local object the remote doesn't have.
    Push,
    /// Delete old objects from the local LFS cache.
    Prune,
}

/// The remote of the current branch (`branch.<name>.remote`), else
/// `origin`, else the only remote.
pub(super) fn branch_remote(repo_path: &Path) -> Result<String, BackendError> {
    let repo = open_git2(repo_path)?;
    let from_branch = repo
        .head()
        .ok()
        .filter(git2::Reference::is_branch)
        .and_then(|head| head.shorthand().map(str::to_string))
        .and_then(|name| {
            repo.config()
                .ok()?
                .get_string(&format!("branch.{name}.remote"))
                .ok()
        })
        .filter(|r| r != ".");
    let remotes = repo.remotes().map_err(git2_err)?;
    let names: Vec<&str> = remotes.iter().flatten().collect();
    let remote = from_branch
        .or_else(|| names.contains(&"origin").then(|| "origin".to_string()))
        .or_else(|| (names.len() == 1).then(|| names[0].to_string()))
        .ok_or_else(|| err("This repository has no remote to use for Git LFS"))?;
    if remote.starts_with('-') {
        return Err(err(format!("not a remote name: '{remote}'")));
    }
    Ok(remote)
}

/// Run one of the toolbar's LFS commands. Fetch, Pull and Push use the
/// current branch's remote.
pub fn lfs_run(repo_path: &Path, action: LfsAction) -> Result<(), BackendError> {
    require_lfs()?;
    let workdir = workdir(repo_path)?;
    let remote;
    let args: Vec<&str> = match action {
        LfsAction::Checkout => vec!["lfs", "checkout"],
        LfsAction::Prune => vec!["lfs", "prune"],
        LfsAction::Fetch | LfsAction::Pull | LfsAction::Push => {
            remote = branch_remote(repo_path)?;
            match action {
                LfsAction::Fetch => vec!["lfs", "fetch", &remote],
                LfsAction::Pull => vec!["lfs", "pull", &remote],
                _ => vec!["lfs", "push", "--all", &remote],
            }
        }
    };
    git_ok_transfer(&workdir, &args).map(|_| ())
}

/// Whether `rel` is stored with LFS per `.gitattributes`.
pub(crate) fn is_lfs_path(repo: &git2::Repository, rel: &Path) -> bool {
    matches!(
        repo.get_attr(rel, "filter", git2::AttrCheckFlags::FILE_THEN_INDEX),
        Ok(Some("lfs"))
    )
}

/// Stage `paths` with `git add`, so the LFS clean filter stores pointers.
pub(crate) fn stage_with_git(repo_path: &Path, paths: &[String]) -> Result<(), BackendError> {
    if lfs_version().is_none() {
        return Err(err(format!(
            "{} tracked by Git LFS, but git-lfs isn't installed. Install Git LFS from \
             git-lfs.com and stage again.",
            paths.join(", ")
        )));
    }
    let mut args: Vec<&str> = vec!["add", "--"];
    args.extend(paths.iter().map(String::as_str));
    git_ok(&workdir(repo_path)?, &args).map(|_| ())
}

/// Run `git lfs <args>` after an operation that already succeeded, when
/// the repository uses LFS and git-lfs is installed. Best effort: a
/// failure (offline, no remote) is logged, and the files stay pointers
/// until the user downloads them from Preferences > Git LFS.
fn refill(repo_path: &Path, attempts: &[&[&str]]) {
    let Ok(workdir) = workdir(repo_path) else {
        return;
    };
    if !uses_lfs(&workdir) || lfs_version().is_none() {
        return;
    }
    let mut last = None;
    for args in attempts {
        match git_ok_transfer(&workdir, args) {
            Ok(_) => return,
            Err(e) => last = Some(e),
        }
    }
    if let Some(e) = last {
        tracing::warn!("git lfs after checkout: {e}");
    }
}

/// After libgit2 moved HEAD to other content (pull, branch or commit
/// checkout): download what's missing and replace the pointer files it
/// wrote. Offline or without a remote, fill in what the local LFS cache
/// has.
pub fn after_checkout(repo_path: &Path) {
    refill(repo_path, &[&["lfs", "pull"], &["lfs", "checkout"]]);
}

/// After libgit2 rewrote files from local objects (discard, stash, merge,
/// reset): replace pointers from the local LFS cache, no download.
/// `paths` empty means every LFS file.
pub fn after_write(repo_path: &Path, paths: &[String]) {
    let mut args: Vec<&str> = vec!["lfs", "checkout"];
    if !paths.is_empty() {
        args.push("--");
        args.extend(paths.iter().map(String::as_str));
    }
    refill(repo_path, &[&args]);
}
