// SPDX-License-Identifier: AGPL-3.0-or-later

//! Conflict detection (Preferences > Conflict detection): would merging
//! the checked-out branch into its target branch conflict?
//!
//! The merge happens in memory (`merge_trees`), so nothing on disk, in
//! the index or in the refs changes. Only committed work is compared:
//! the branch's tip against the target's tip.
//!
//! The target is the first branch that matches the user's target
//! patterns, remote-tracking branches first (they are what the merge
//! will really meet). With no patterns, it is the remote's default
//! branch (`<remote>/HEAD`), then `main`, then `master`.

use std::path::Path;

use serde::Serialize;

use super::common::{git2_err, open_git2};
use crate::backend::BackendError;

/// Result of one check.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictCheck {
    /// The checked-out branch.
    pub branch: String,
    /// The branch it was compared with, as shown to the user
    /// (`origin/main` or `main`).
    pub target: String,
    /// Files that would conflict. Empty when the merge is clean.
    pub paths: Vec<String>,
}

/// A branch pattern: `*` and `?` wildcards, otherwise an exact name.
fn matches(pattern: &str, name: &str) -> bool {
    let pattern = pattern.trim();
    if pattern.is_empty() {
        return false;
    }
    glob::Pattern::new(pattern)
        .map(|p| p.matches(name))
        .unwrap_or_else(|_| pattern == name)
}

/// The remote the current branch tracks, else `origin`.
fn upstream_remote(repo: &git2::Repository, branch: &str) -> String {
    repo.branch_upstream_remote(&format!("refs/heads/{branch}"))
        .ok()
        .and_then(|b| b.as_str().map(str::to_string))
        .unwrap_or_else(|| "origin".to_string())
}

/// Short names of local branches and of `remote`'s tracking branches
/// (without the `remote/` prefix), sorted.
fn branch_names(repo: &git2::Repository, remote: &str) -> (Vec<String>, Vec<String>) {
    let mut local = Vec::new();
    let mut remote_names = Vec::new();
    let prefix = format!("{remote}/");
    if let Ok(branches) = repo.branches(None) {
        for (b, kind) in branches.flatten() {
            let Ok(Some(name)) = b.name() else { continue };
            match kind {
                git2::BranchType::Local => local.push(name.to_string()),
                git2::BranchType::Remote => {
                    if let Some(short) = name.strip_prefix(&prefix) {
                        if short != "HEAD" {
                            remote_names.push(short.to_string());
                        }
                    }
                }
            }
        }
    }
    local.sort();
    remote_names.sort();
    (local, remote_names)
}

/// `(display name, commit)` of the target branch, or `None`.
fn find_target(
    repo: &git2::Repository,
    current: &str,
    targets: &[String],
) -> Option<(String, git2::Oid)> {
    let remote = upstream_remote(repo, current);
    let (local, remote_names) = branch_names(repo, &remote);

    let resolve = |refname: &str| repo.refname_to_id(refname).ok();
    let pick_remote = |name: &str| {
        resolve(&format!("refs/remotes/{remote}/{name}")).map(|id| (format!("{remote}/{name}"), id))
    };
    let pick_local =
        |name: &str| resolve(&format!("refs/heads/{name}")).map(|id| (name.to_string(), id));
    // The branch itself, local or on the remote, is never its own target.
    let usable = |name: &str| name != current;

    let patterns: Vec<&str> = targets
        .iter()
        .map(|t| t.trim())
        .filter(|t| !t.is_empty())
        .collect();
    if patterns.is_empty() {
        let default = repo
            .find_reference(&format!("refs/remotes/{remote}/HEAD"))
            .ok()
            .and_then(|r| r.symbolic_target().map(str::to_string))
            .and_then(|t| {
                t.strip_prefix(&format!("refs/remotes/{remote}/"))
                    .map(str::to_string)
            });
        let fallbacks = default
            .into_iter()
            .chain(["main".to_string(), "master".to_string()]);
        for name in fallbacks {
            if !usable(&name) {
                continue;
            }
            if let Some(found) = pick_remote(&name).or_else(|| pick_local(&name)) {
                return Some(found);
            }
        }
        return None;
    }

    for pattern in patterns {
        if let Some(name) = remote_names
            .iter()
            .find(|n| usable(n) && matches(pattern, n))
        {
            return pick_remote(name);
        }
        if let Some(name) = local.iter().find(|n| usable(n) && matches(pattern, n)) {
            return pick_local(name);
        }
    }
    None
}

/// Check the checked-out branch against its target. `None` when there
/// is nothing to check: detached HEAD, an excluded branch, no target
/// found, or no commits yet.
pub fn check_branch_conflicts(
    repo_path: &Path,
    targets: &[String],
    excluded: &[String],
) -> Result<Option<ConflictCheck>, BackendError> {
    let repo = open_git2(repo_path)?;
    let Ok(head) = repo.head() else {
        return Ok(None);
    };
    if !head.is_branch() {
        return Ok(None);
    }
    let Some(branch) = head.shorthand().map(str::to_string) else {
        return Ok(None);
    };
    if excluded.iter().any(|p| matches(p, &branch)) {
        return Ok(None);
    }
    let Some(ours) = head.target() else {
        return Ok(None);
    };
    let Some((target, theirs)) = find_target(&repo, &branch, targets) else {
        return Ok(None);
    };

    let clean = ConflictCheck {
        branch: branch.clone(),
        target: target.clone(),
        paths: Vec::new(),
    };
    let Ok(base) = repo.merge_base(ours, theirs) else {
        // Unrelated histories: Git refuses that merge anyway.
        return Ok(Some(clean));
    };
    if base == ours || base == theirs {
        // One side contains the other: a fast-forward or nothing to do.
        return Ok(Some(clean));
    }

    let tree = |id: git2::Oid| repo.find_commit(id).and_then(|c| c.tree());
    let index = repo
        .merge_trees(
            &tree(base).map_err(git2_err)?,
            &tree(ours).map_err(git2_err)?,
            &tree(theirs).map_err(git2_err)?,
            None,
        )
        .map_err(git2_err)?;

    let mut paths: Vec<String> = Vec::new();
    if index.has_conflicts() {
        for conflict in index.conflicts().map_err(git2_err)?.flatten() {
            let entry = conflict.our.or(conflict.their).or(conflict.ancestor);
            if let Some(e) = entry {
                paths.push(String::from_utf8_lossy(&e.path).into_owned());
            }
        }
    }
    paths.sort();
    paths.dedup();
    Ok(Some(ConflictCheck { paths, ..clean }))
}
