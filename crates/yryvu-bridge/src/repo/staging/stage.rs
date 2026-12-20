// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::Path;

use crate::backend::BackendError;

use super::super::common::{git2_err, open_git2};
use super::super::lfs;
use super::status::working_tree_status;

pub fn stage_files(repo_path: &Path, paths: &[String]) -> Result<(), BackendError> {
    let repo = open_git2(repo_path)?;
    let workdir = repo.workdir().map(|p| p.to_path_buf());
    let mut index = repo.index().map_err(git2_err)?;
    // LFS-tracked files go through `git add` (libgit2 can't run the LFS
    // clean filter and would store the whole file instead of a pointer).
    let mut via_git: Vec<String> = Vec::new();

    for path in paths {
        let rel = Path::new(path);
        let exists_in_workdir = workdir
            .as_ref()
            .map(|w| w.join(rel).exists())
            .unwrap_or(false);

        if exists_in_workdir && lfs::is_lfs_path(&repo, rel) {
            via_git.push(path.clone());
        } else if exists_in_workdir {
            index.add_path(rel).map_err(git2_err)?;
        } else {
            // File deleted in workdir — stage the deletion.
            index.remove_path(rel).map_err(git2_err)?;
        }
    }

    index.write().map_err(git2_err)?;
    if !via_git.is_empty() {
        lfs::stage_with_git(repo_path, &via_git)?;
    }
    Ok(())
}

/// Stage only a file-mode change (issue #60). The pane that triggers
/// this appears exclusively on filemode-only deltas (no content hunks),
/// so re-adding the path updates just the index entry's mode — the blob
/// is unchanged. Kept as a distinct action path from content staging so
/// the UI can surface mode-specific affordances and errors.
pub fn stage_filemode(repo_path: &Path, path: &str) -> Result<(), BackendError> {
    stage_files(repo_path, std::slice::from_ref(&path.to_string()))
}

/// Unstage a file-mode change — resets the index entry back to HEAD,
/// restoring the committed mode. Complement of [`stage_filemode`].
pub fn unstage_filemode(repo_path: &Path, path: &str) -> Result<(), BackendError> {
    unstage_files(repo_path, std::slice::from_ref(&path.to_string()))
}

/// The old name of every staged rename whose new name is in `paths`.
/// Unstaging only the new name would leave the old one staged as a
/// deletion; the user asked to unstage the rename as a whole.
fn staged_rename_sources(
    repo: &git2::Repository,
    paths: &[String],
) -> Result<Vec<String>, BackendError> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false).renames_head_to_index(true);
    let statuses = repo.statuses(Some(&mut opts)).map_err(git2_err)?;
    let mut sources = Vec::new();
    for entry in statuses.iter() {
        if !entry.status().contains(git2::Status::INDEX_RENAMED) {
            continue;
        }
        let Some(delta) = entry.head_to_index() else {
            continue;
        };
        let (Some(old), Some(new)) = (delta.old_file().path(), delta.new_file().path()) else {
            continue;
        };
        let new = new.to_string_lossy();
        if paths.iter().any(|p| p.as_str() == new) {
            sources.push(old.to_string_lossy().into_owned());
        }
    }
    Ok(sources)
}

pub fn unstage_files(repo_path: &Path, paths: &[String]) -> Result<(), BackendError> {
    let repo = open_git2(repo_path)?;
    let mut paths = paths.to_vec();
    for old in staged_rename_sources(&repo, &paths)? {
        if !paths.contains(&old) {
            paths.push(old);
        }
    }

    let head_obj = repo
        .head()
        .ok()
        .and_then(|h| h.peel(git2::ObjectType::Any).ok());

    if let Some(head_obj) = head_obj {
        let specs: Vec<&str> = paths.iter().map(String::as_str).collect();
        repo.reset_default(Some(&head_obj), specs.iter())
            .map_err(git2_err)?;
    } else {
        // Unborn branch (no HEAD commit yet) — clear the matching index entries.
        let mut index = repo.index().map_err(git2_err)?;
        for path in &paths {
            let _ = index.remove_path(Path::new(path));
        }
        index.write().map_err(git2_err)?;
    }
    Ok(())
}

/// Stage every unstaged change in the working tree (equivalent to
/// `git add -A`): modifications, deletions, and untracked files — all go
/// into the index in one shot. Returns the list of paths staged so the
/// frontend can update local state without re-reading `working_tree_status`.
///
/// BACKEND: git2 (transitively via `stage_files`) — same blocker as
/// `create_commit`: gix-index has no index-write helpers at 0.37.
pub fn stage_all(repo_path: &Path) -> Result<Vec<String>, BackendError> {
    let status = working_tree_status(repo_path)?;
    let paths: Vec<String> = status.unstaged.into_iter().map(|c| c.path).collect();
    if paths.is_empty() {
        return Ok(paths);
    }
    stage_files(repo_path, &paths)?;
    Ok(paths)
}

/// Reset every staged entry back to HEAD (`git reset HEAD`). On an unborn
/// branch this clears the index entirely. Returns the list of paths that
/// were unstaged.
///
/// BACKEND: git2 (transitively via `unstage_files`) — `reset_default` has
/// no gix equivalent yet (reset operations against the index are still
/// incubating).
pub fn unstage_all(repo_path: &Path) -> Result<Vec<String>, BackendError> {
    let status = working_tree_status(repo_path)?;
    let paths: Vec<String> = status.staged.into_iter().map(|c| c.path).collect();
    if paths.is_empty() {
        return Ok(paths);
    }
    unstage_files(repo_path, &paths)?;
    Ok(paths)
}

/// Destructively discard unstaged changes for the given paths
/// (`git checkout -- <paths>` + `rm` on untracked). Never touches the
/// index — a partially-staged file keeps its staged hunks, only the
/// workdir is reverted to match.
///
/// BACKEND: git2 — needs path-scoped force-checkout from the index.
/// gix-worktree-state 0.15 has whole-tree checkout but no
/// `CheckoutBuilder::path()` equivalent. Migrate once gix exposes
/// per-path checkout.
///
/// Split per-path by status:
///
/// * tracked + modified/deleted → force-checkout from the index (workdir
///   snaps back to the staged version, which for a file with nothing
///   staged is the committed one).
/// * untracked (WT_NEW) → physically remove from disk.
///
/// Caller MUST confirm destructive intent beforehand; once this returns,
/// uncommitted changes to those paths are gone.
pub fn discard_paths(repo_path: &Path, paths: &[String]) -> Result<(), BackendError> {
    if paths.is_empty() {
        return Ok(());
    }

    let repo = open_git2(repo_path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| BackendError::Git(anyhow::anyhow!("bare repo: no working tree")))?
        .to_path_buf();

    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts)).map_err(git2_err)?;

    let mut tracked_to_checkout: Vec<String> = Vec::new();
    let mut untracked_to_remove: Vec<String> = Vec::new();

    let requested: std::collections::HashSet<&str> = paths.iter().map(String::as_str).collect();

    for entry in statuses.iter() {
        let path = match entry.path() {
            Some(p) => p.to_string(),
            None => continue,
        };
        if !requested.contains(path.as_str()) {
            continue;
        }
        let st = entry.status();
        if st.contains(git2::Status::WT_NEW) {
            untracked_to_remove.push(path);
        } else if st.intersects(
            git2::Status::WT_MODIFIED
                | git2::Status::WT_DELETED
                | git2::Status::WT_RENAMED
                | git2::Status::WT_TYPECHANGE,
        ) {
            tracked_to_checkout.push(path);
        }
    }

    if !tracked_to_checkout.is_empty() {
        let mut checkout = git2::build::CheckoutBuilder::new();
        checkout.force().remove_untracked(false);
        for p in &tracked_to_checkout {
            checkout.path(p);
        }
        // Check out the INDEX, not HEAD — `git checkout -- <path>` restores
        // the staged version, so a partially-staged file keeps its staged
        // hunks and only the later edits are dropped. `checkout_head` is
        // `checkout_tree(HEAD)`, which reverts past the staged work and
        // (having no DONT_UPDATE_INDEX) rewrites the index to HEAD as well —
        // destroying staged hunks the user never asked to discard.
        repo.checkout_index(None, Some(&mut checkout))
            .map_err(git2_err)?;
        // libgit2 wrote LFS files back as pointers; put the content back.
        let lfs_paths: Vec<String> = tracked_to_checkout
            .iter()
            .filter(|p| lfs::is_lfs_path(&repo, Path::new(p)))
            .cloned()
            .collect();
        if !lfs_paths.is_empty() {
            lfs::after_write(repo_path, &lfs_paths);
        }
    }

    for rel in untracked_to_remove {
        let absolute = workdir.join(&rel);
        // `rel` came from git status so it refers to a file (or an
        // untracked symlink); `remove_file` handles both. Swallow NotFound
        // defensively — concurrent fs edits shouldn't fail the whole op.
        match std::fs::remove_file(&absolute) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                return Err(BackendError::Git(anyhow::anyhow!(
                    "remove untracked '{rel}': {e}"
                )));
            }
        }
    }

    Ok(())
}

/// Discard ALL local changes — staged and unstaged — resetting the repo to
/// HEAD. Equivalent to `git reset --hard HEAD && git clean -fd` (untracked
/// files only, ignored files are left alone).
///
/// Steps:
///   1. `repo.reset(HEAD, Hard)` — atomically resets index + working tree for
///      every tracked file. This is what git itself does internally; per-path
///      `checkout_head` can silently skip files with filters or open handles.
///   2. Scan for remaining `WT_NEW` entries (untracked files not removed by
///      the hard reset) and delete them from disk.
///
/// Unborn branch: clears the index (no HEAD to reset to) and removes all
/// WT_NEW files.
///
/// BACKEND: git2 — `reset` with `ResetType::Hard` has no gix equivalent yet.
pub fn discard_all(repo_path: &Path) -> Result<(), BackendError> {
    let repo = open_git2(repo_path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| BackendError::Git(anyhow::anyhow!("bare repo: no working tree")))?
        .to_path_buf();

    match repo.head() {
        Ok(head) => {
            let head_obj = head.peel(git2::ObjectType::Any).map_err(git2_err)?;
            repo.reset(&head_obj, git2::ResetType::Hard, None)
                .map_err(git2_err)?;
        }
        Err(e) if e.code() == git2::ErrorCode::UnbornBranch => {
            let mut index = repo.index().map_err(git2_err)?;
            index.clear().map_err(git2_err)?;
            index.write().map_err(git2_err)?;
        }
        Err(e) => return Err(git2_err(e)),
    }

    // `reset --hard` only touches tracked files; untracked ones remain.
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts)).map_err(git2_err)?;

    for entry in statuses.iter() {
        if !entry.status().contains(git2::Status::WT_NEW) {
            continue;
        }
        let Some(rel) = entry.path() else { continue };
        let abs = workdir.join(rel);
        let result = if abs.is_dir() {
            std::fs::remove_dir_all(&abs)
        } else {
            std::fs::remove_file(&abs)
        };
        match result {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                return Err(BackendError::Git(anyhow::anyhow!(
                    "remove untracked '{rel}': {e}"
                )))
            }
        }
    }

    Ok(())
}
// Filemode staging needs a real executable bit, which only exists on unix
// filesystems with core.filemode tracking — gate the tests accordingly.
#[cfg(test)]
#[cfg(unix)]
#[path = "stage_tests.rs"]
mod tests;
