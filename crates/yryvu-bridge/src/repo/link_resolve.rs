// SPDX-License-Identifier: AGPL-3.0-or-later

//! Resolving a `yryvu://repolink` against local repos when the answer
//! isn't clean (#520): which known paths hold the repo, which hold its
//! history but lack the link's remote, which are gone from disk, and
//! whether the link's target is present.

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::common::{git2_err, open_git2};
use super::deep_link::{normalize_remote, LinkTarget, RepoLink};
use crate::backend::BackendError;

#[derive(Serialize, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Resolution {
    /// Hold the link's root commit and a remote with its URL.
    pub matches: Vec<PathBuf>,
    /// Hold the root commit but no remote with the link's URL.
    pub missing_remote: Vec<PathBuf>,
    /// No longer exist on disk; the caller prunes them from its repo map.
    pub gone: Vec<PathBuf>,
}

/// Sort `candidates` by how they relate to `link`. A path that exists
/// but isn't a repo, or holds another history, lands in no bucket.
pub fn resolve(candidates: &[PathBuf], link: &RepoLink) -> Resolution {
    let mut out = Resolution::default();
    let want = normalize_remote(&link.url);
    let root = git2::Oid::from_str(&link.first_sha).ok();
    for path in candidates {
        if !path.exists() {
            out.gone.push(path.clone());
            continue;
        }
        let Ok(repo) = git2::Repository::open(path) else {
            continue;
        };
        let has_root =
            root.is_some_and(|oid| repo.find_commit(oid).is_ok_and(|c| c.parent_count() == 0));
        if !has_root {
            continue;
        }
        if remote_named_for(&repo, &want).is_some() {
            out.matches.push(path.clone());
        } else {
            out.missing_remote.push(path.clone());
        }
    }
    out
}

/// Name of a remote in `repo` whose URL normalizes to `want`.
fn remote_named_for(repo: &git2::Repository, want: &str) -> Option<String> {
    let names = repo.remotes().ok()?;
    names
        .iter()
        .flatten()
        .filter_map(|n| repo.find_remote(n).ok())
        .find(|r| r.url().is_some_and(|u| normalize_remote(u) == want))
        .and_then(|r| r.name().map(str::to_string))
}

/// Commit the link's `target` points at in `repo_path`, or `None` when
/// it isn't there (yet). A branch matches a local branch first, then a
/// remote-tracking branch of that name on any remote (or by its full
/// `remote/name`). `Remote` has no
/// commit to select and is always `None`.
pub fn target_sha(repo_path: &Path, target: &LinkTarget) -> Result<Option<String>, BackendError> {
    let repo = open_git2(repo_path)?;
    let peel = |r: git2::Reference<'_>| r.peel_to_commit().ok().map(|c| c.id().to_string());
    Ok(match target {
        LinkTarget::Remote => None,
        LinkTarget::Branch(name) => {
            if let Ok(b) = repo.find_branch(name, git2::BranchType::Local) {
                peel(b.into_reference())
            } else {
                let suffix = format!("/{name}");
                repo.branches(Some(git2::BranchType::Remote))
                    .map_err(git2_err)?
                    .flatten()
                    .find(|(b, _)| {
                        b.name()
                            .ok()
                            .flatten()
                            .is_some_and(|n| n.ends_with(&suffix))
                    })
                    .and_then(|(b, _)| peel(b.into_reference()))
            }
        }
        LinkTarget::Tag(name) => repo
            .find_reference(&format!("refs/tags/{name}"))
            .ok()
            .and_then(peel),
        LinkTarget::Commit(sha) => repo
            .revparse_single(sha)
            .ok()
            .and_then(|o| o.peel_to_commit().ok())
            .map(|c| c.id().to_string()),
    })
}

/// A free remote name for `url` in `repo_path`: `origin` when unused,
/// else the URL's owner (`github.com/acme/r` → `acme`), else `upstream`,
/// with a numeric suffix if that is taken too.
pub fn suggest_remote_name(repo_path: &Path, url: &str) -> Result<String, BackendError> {
    let repo = open_git2(repo_path)?;
    let taken: Vec<String> = repo
        .remotes()
        .map_err(git2_err)?
        .iter()
        .flatten()
        .map(str::to_string)
        .collect();
    let free = |n: &str| !taken.iter().any(|t| t == n);
    let owner = normalize_remote(url)
        .split('/')
        .nth(1)
        .filter(|o| !o.is_empty() && git2::Remote::is_valid_name(o))
        .map(str::to_string);
    let base = ["origin".to_string()]
        .into_iter()
        .chain(owner)
        .chain(["upstream".to_string()])
        .find(|n| free(n));
    Ok(base.unwrap_or_else(|| {
        // `taken` is finite, so this always ends.
        let mut i = 2u32;
        loop {
            let name = format!("upstream{i}");
            if free(&name) {
                break name;
            }
            i += 1;
        }
    }))
}

#[cfg(test)]
mod tests;
