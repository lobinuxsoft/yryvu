// SPDX-License-Identifier: AGPL-3.0-or-later

//! Single LFS objects (#21): the diff's Download button, showing a
//! committed or staged LFS file's real content once it is in the local
//! LFS cache, and the file list's LFS badge.
//!
//! A blob of an LFS file holds a small pointer (`oid sha256:…`,
//! `size …`); the content lives in `<git dir>/lfs/objects/aa/bb/<oid>`
//! once `git lfs fetch` has downloaded it.

use std::path::{Path, PathBuf};

use super::common::open_git2;
use super::file_content::{raw_source_bytes, FileContentSource};
use super::lfs::{branch_remote, err, git_ok, git_ok_transfer, is_lfs_path, require_lfs, workdir};
use crate::backend::BackendError;

const POINTER_VERSION: &[u8] = b"version https://git-lfs.github.com/spec/v1";

/// Pointers are tiny; anything bigger is ordinary content.
const MAX_POINTER_BYTES: usize = 1024;

/// What an LFS pointer file says about its object.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Pointer {
    pub oid: String,
    pub size: u64,
}

/// Parse an LFS pointer, `None` for ordinary content.
pub(crate) fn parse_pointer(bytes: &[u8]) -> Option<Pointer> {
    if bytes.len() > MAX_POINTER_BYTES || !bytes.starts_with(POINTER_VERSION) {
        return None;
    }
    let text = std::str::from_utf8(bytes).ok()?;
    let mut oid = None;
    let mut size = None;
    for line in text.lines() {
        if let Some(hex) = line.strip_prefix("oid sha256:") {
            let hex = hex.trim();
            if hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                oid = Some(hex.to_ascii_lowercase());
            }
        } else if let Some(n) = line.strip_prefix("size ") {
            size = n.trim().parse().ok();
        }
    }
    Some(Pointer {
        oid: oid?,
        size: size?,
    })
}

/// The LFS storage directory: `lfs.storage` when set (relative to the
/// git directory), else `<common git dir>/lfs`.
fn storage_dir(repo: &git2::Repository) -> PathBuf {
    // A linked worktree's git directory names the shared one in
    // `commondir`; git2 0.19 doesn't expose it.
    let git_dir = repo.path();
    let common = std::fs::read_to_string(git_dir.join("commondir"))
        .map(|c| git_dir.join(c.trim()))
        .unwrap_or_else(|_| git_dir.to_path_buf());
    match repo
        .config()
        .ok()
        .and_then(|c| c.get_path("lfs.storage").ok())
    {
        Some(p) if p.is_absolute() => p,
        Some(p) => common.join(p),
        None => common.join("lfs"),
    }
}

/// Path of the object in the local LFS cache, when it's there whole.
pub(crate) fn local_object(repo: &git2::Repository, pointer: &Pointer) -> Option<PathBuf> {
    let oid = &pointer.oid;
    let path = storage_dir(repo)
        .join("objects")
        .join(&oid[0..2])
        .join(&oid[2..4])
        .join(oid);
    let len = std::fs::metadata(&path).ok()?.len();
    (len == pointer.size).then_some(path)
}

/// The commit `git lfs fetch` should read the pointer from.
fn source_ref(repo: &git2::Repository, source: &FileContentSource) -> Result<String, BackendError> {
    let commit = |sha: &str| {
        git2::Oid::from_str(sha)
            .ok()
            .and_then(|oid| repo.find_commit(oid).ok())
            .ok_or_else(|| err(format!("unknown commit '{sha}'")))
    };
    Ok(match source {
        FileContentSource::WorkingTree | FileContentSource::Index | FileContentSource::Head => {
            "HEAD".to_string()
        }
        FileContentSource::Commit { sha } => commit(sha)?.id().to_string(),
        FileContentSource::CommitParent { sha } => commit(sha)?
            .parent_id(0)
            .map_err(|_| err("this commit has no parent"))?
            .to_string(),
    })
}

/// `--include` takes comma-separated glob patterns; a path that would be
/// read as more than itself downloads the whole commit's LFS files.
fn include_arg(path: &str) -> Option<String> {
    (!path.contains([',', '*', '?', '[', '\\'])).then(|| format!("--include={path}"))
}

/// Download one LFS file (the diff's Download button). For the working
/// tree the pointer file is then replaced with the content; committed and
/// staged versions show their content from the local LFS cache.
pub fn lfs_download(
    repo_path: &Path,
    path: &str,
    source: &FileContentSource,
) -> Result<(), BackendError> {
    require_lfs()?;
    let raw = raw_source_bytes(repo_path, path, source)?
        .ok_or_else(|| err(format!("{path} isn't in this version")))?;
    let pointer =
        parse_pointer(&raw).ok_or_else(|| err(format!("{path} isn't a Git LFS pointer")))?;
    let repo = open_git2(repo_path)?;
    let workdir = workdir(repo_path)?;
    if local_object(&repo, &pointer).is_none() {
        let remote = branch_remote(repo_path)?;
        let reference = source_ref(&repo, source)?;
        let mut args = vec!["lfs".to_string(), "fetch".to_string()];
        args.extend(include_arg(path));
        args.extend([remote.clone(), reference]);
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        git_ok_transfer(&workdir, &args)?;
        if local_object(&repo, &pointer).is_none() {
            return Err(err(format!(
                "Git LFS couldn't download {path} from {remote}. The server may not have it."
            )));
        }
    }
    if matches!(source, FileContentSource::WorkingTree) {
        git_ok(&workdir, &["lfs", "checkout", "--", path])?;
    }
    Ok(())
}

/// The LFS object's bytes for a pointer whose object is in the local
/// cache and no bigger than `limit`; `None` otherwise.
pub(crate) fn cached_content(repo: &git2::Repository, bytes: &[u8], limit: u64) -> Option<Vec<u8>> {
    let pointer = parse_pointer(bytes)?;
    if pointer.size > limit {
        return None;
    }
    std::fs::read(local_object(repo, &pointer)?).ok()
}

/// Which of `paths` `.gitattributes` stores with LFS (the file list's
/// LFS badge). Needs no git-lfs.
pub fn lfs_tracked_paths(repo_path: &Path, paths: &[String]) -> Result<Vec<String>, BackendError> {
    let repo = open_git2(repo_path)?;
    Ok(paths
        .iter()
        .filter(|p| is_lfs_path(&repo, Path::new(p.as_str())))
        .cloned()
        .collect())
}
