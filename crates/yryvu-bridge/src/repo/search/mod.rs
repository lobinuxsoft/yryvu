// SPDX-License-Identifier: AGPL-3.0-or-later

//! Fuzzy finder backend (issue #14). VS Code-style Cmd/Ctrl-K palette
//! that fans out across five modes: commits / files / branches / tags
//! / stashes. Pure-Rust matcher via `nucleo-matcher` (Helix's), no
//! allocation in the hot scoring path.
//!
//! Architecture: SoA-by-mode index cached per repo. `build_index` is
//! called from the IPC layer on palette open + on refs/working-tree
//! refresh hooks. `search` reads the cache and never touches disk —
//! every name/summary/path/oid lives in the index already.

mod index;
mod query;

#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::backend::BackendError;

pub use index::{build_index, IndexCounts, SearchIndex};
pub use query::{search, SearchHit};

/// Which corpus the palette is searching.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum SearchMode {
    Commits,
    Files,
    Branches,
    Tags,
    Stashes,
}

/// How many repos keep a built index. Each one holds up to
/// `MAX_ENTRIES_PER_MODE` commits and files, so an unbounded map grew by
/// tens of megabytes for every large repo opened in a session and never
/// gave it back. Open tabs beyond this rebuild on their next search.
const MAX_CACHED_REPOS: usize = 4;

/// Global per-process cache of indexed repos, least recently used first.
/// CPU-only coordination, so a Mutex is the right primitive (the rust-DOD
/// rule bans HashMap in hot paths *adjacent to GPU* — this is plain CPU
/// streaming). A handful of entries, so a linear scan beats hashing.
static INDEX_CACHE: Mutex<Vec<(PathBuf, SearchIndex)>> = Mutex::new(Vec::new());

/// Put `index` at the most-recent end, replacing any older copy for the
/// same repo and evicting the least recently used repo past the cap.
fn insert_recent(cache: &mut Vec<(PathBuf, SearchIndex)>, key: PathBuf, index: SearchIndex) {
    cache.retain(|(k, _)| *k != key);
    cache.push((key, index));
    while cache.len() > MAX_CACHED_REPOS {
        cache.remove(0);
    }
}

pub(crate) fn cache_with<F, R>(repo_path: &Path, f: F) -> Result<R, BackendError>
where
    F: FnOnce(&SearchIndex) -> Result<R, BackendError>,
{
    let key = repo_path.to_path_buf();
    let mut guard = INDEX_CACHE
        .lock()
        .map_err(|_| BackendError::Git(anyhow::anyhow!("search cache poisoned")))?;
    match guard.iter().position(|(k, _)| *k == key) {
        Some(pos) => {
            // Mark as most recently used.
            let entry = guard.remove(pos);
            guard.push(entry);
        }
        None => {
            let index = index::build_index_inner(repo_path)?;
            insert_recent(&mut guard, key, index);
        }
    }
    let (_, idx) = guard
        .last()
        .ok_or_else(|| BackendError::Git(anyhow::anyhow!("index missing after insert")))?;
    f(idx)
}

pub(crate) fn cache_insert(repo_path: &Path, index: SearchIndex) {
    if let Ok(mut guard) = INDEX_CACHE.lock() {
        insert_recent(&mut guard, repo_path.to_path_buf(), index);
    }
}

#[cfg(test)]
pub(crate) fn cache_reset() {
    if let Ok(mut guard) = INDEX_CACHE.lock() {
        guard.clear();
    }
}

#[cfg(test)]
mod cache_tests {
    use super::*;

    #[test]
    fn cache_keeps_only_the_most_recent_repos() {
        let mut cache = Vec::new();
        for i in 0..MAX_CACHED_REPOS + 2 {
            insert_recent(
                &mut cache,
                PathBuf::from(format!("/repo{i}")),
                SearchIndex::default(),
            );
        }
        assert_eq!(cache.len(), MAX_CACHED_REPOS);
        assert_eq!(cache[0].0, PathBuf::from("/repo2"), "oldest two evicted");
        let newest = cache.last().map(|(k, _)| k.clone());
        assert_eq!(
            newest,
            Some(PathBuf::from(format!("/repo{}", MAX_CACHED_REPOS + 1)))
        );
    }

    #[test]
    fn reinserting_a_repo_replaces_it_and_moves_it_to_the_end() {
        let mut cache = Vec::new();
        insert_recent(&mut cache, PathBuf::from("/a"), SearchIndex::default());
        insert_recent(&mut cache, PathBuf::from("/b"), SearchIndex::default());
        insert_recent(&mut cache, PathBuf::from("/a"), SearchIndex::default());
        let keys: Vec<_> = cache.iter().map(|(k, _)| k.clone()).collect();
        assert_eq!(keys, vec![PathBuf::from("/b"), PathBuf::from("/a")]);
    }
}
