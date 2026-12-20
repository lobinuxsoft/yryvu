// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::Path;

use anyhow::anyhow;
use git2::{IndexEntry, Repository};

use crate::backend::BackendError;

use super::super::common::{git2_err, open_git2};
use super::super::{lfs, staging};
use super::{ConflictDiff3, ConflictSide, ConflictSource};

/// Shown in place of a side's content when the conflicted file is binary.
/// The real bytes never travel through a `String`: decoding them lossily
/// and writing the text back is what used to corrupt images on "Use Ours".
pub const BINARY_PLACEHOLDER: &str = "(binary file — use Ours, Base or Theirs to resolve)";

/// Read the three stages plus the worktree content of a conflicted
/// file. Missing stages stay `None` (delete/modify or add/add cases).
/// Binary files report `binary = true` and carry a placeholder instead
/// of their content, so the dialog never offers to edit them as text.
pub fn read_diff3(repo_path: &Path, path: &str) -> Result<ConflictDiff3, BackendError> {
    let repo = open_git2(repo_path)?;
    let idx = repo.index().map_err(git2_err)?;
    let blobs = [
        stage_blob(&repo, &idx, path, 1)?,
        stage_blob(&repo, &idx, path, 2)?,
        stage_blob(&repo, &idx, path, 3)?,
    ];
    let binary = blobs.iter().flatten().any(|b| b.is_binary());
    let [base, ours, theirs] = blobs.map(|b| {
        b.map(|b| {
            if binary {
                BINARY_PLACEHOLDER.to_string()
            } else {
                String::from_utf8_lossy(b.content()).into_owned()
            }
        })
    });
    let working = if binary {
        String::new()
    } else {
        std::fs::read_to_string(repo_path.join(path)).unwrap_or_default()
    };
    Ok(ConflictDiff3 {
        base,
        ours,
        theirs,
        working,
        binary,
    })
}

fn stage_entry(idx: &git2::Index, path: &str, stage: i32) -> Option<IndexEntry> {
    idx.get_path(Path::new(path), stage)
}

fn stage_blob<'r>(
    repo: &'r Repository,
    idx: &git2::Index,
    path: &str,
    stage: i32,
) -> Result<Option<git2::Blob<'r>>, BackendError> {
    let Some(entry) = stage_entry(idx, path, stage) else {
        return Ok(None);
    };
    repo.find_blob(entry.id).map(Some).map_err(git2_err)
}

/// Mask of the two stage bits in `IndexEntry::flags` (`GIT_INDEX_ENTRY_STAGEMASK`).
const INDEX_STAGE_MASK: u16 = 0x3000;

/// Resolve the path to one of the original sides, byte for byte.
///
/// The chosen stage's index entry (blob id AND file mode) becomes the
/// stage-0 entry, then the path is checked out from the index. Going
/// through checkout instead of `fs::write` keeps binary content intact,
/// preserves the executable bit and symlinks, and applies the repo's
/// checkout filters (line endings). A side with no entry was deleted
/// there, so accepting it resolves the conflict as a deletion.
pub fn accept_side(repo_path: &Path, path: &str, side: ConflictSide) -> Result<(), BackendError> {
    let repo = open_git2(repo_path)?;
    let mut idx = repo.index().map_err(git2_err)?;
    let stage = match side {
        ConflictSide::Base => 1,
        ConflictSide::Ours => 2,
        ConflictSide::Theirs => 3,
    };
    let has_conflict = (1..=3).any(|s| stage_entry(&idx, path, s).is_some());
    if !has_conflict {
        return Err(BackendError::Git(anyhow!("{path} is not conflicted")));
    }
    let chosen = stage_entry(&idx, path, stage);
    // Drops every stage (1/2/3) of the path in one go.
    idx.remove_path(Path::new(path)).map_err(git2_err)?;

    let Some(mut entry) = chosen else {
        idx.write().map_err(git2_err)?;
        let absolute = repo_path.join(path);
        match std::fs::remove_file(&absolute) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(BackendError::Git(anyhow!("remove '{path}': {e}"))),
        }
        return Ok(());
    };

    entry.flags &= !INDEX_STAGE_MASK;
    idx.add(&entry).map_err(git2_err)?;
    idx.write().map_err(git2_err)?;

    let mut checkout = git2::build::CheckoutBuilder::new();
    checkout.force().path(path);
    repo.checkout_index(Some(&mut idx), Some(&mut checkout))
        .map_err(git2_err)?;
    // libgit2 writes LFS files back as pointers; put the content back.
    if lfs::is_lfs_path(&repo, Path::new(path)) {
        lfs::after_write(repo_path, &[path.to_string()]);
    }
    Ok(())
}

/// Write `content` to the worktree and stage it, which drops stages
/// 1/2/3 (this is how the path is marked as resolved). Refuses binary
/// files: their content can't round-trip through the text editor.
pub fn resolve_with_content(
    repo_path: &Path,
    path: &str,
    content: &str,
) -> Result<(), BackendError> {
    {
        let repo = open_git2(repo_path)?;
        let idx = repo.index().map_err(git2_err)?;
        for stage in 1..=3 {
            if let Some(blob) = stage_blob(&repo, &idx, path, stage)? {
                if blob.is_binary() {
                    return Err(BackendError::Git(anyhow!(
                        "{path} is a binary file; resolve it with Use Ours, Base or Theirs"
                    )));
                }
            }
        }
    }
    let absolute = repo_path.join(path);
    if let Some(parent) = absolute.parent() {
        std::fs::create_dir_all(parent).map_err(|e| BackendError::Git(anyhow!(e)))?;
    }
    std::fs::write(&absolute, content).map_err(|e| BackendError::Git(anyhow!(e)))?;
    stage_resolved(repo_path, path)
}

/// Resolve from the current worktree content. Refuses if conflict
/// markers remain in a text file. A file the user deleted resolves as a
/// deletion; a binary file is staged as it is on disk.
pub fn mark_resolved(repo_path: &Path, path: &str) -> Result<(), BackendError> {
    let absolute = repo_path.join(path);
    match std::fs::read(&absolute) {
        Ok(bytes) => {
            if let Ok(text) = std::str::from_utf8(&bytes) {
                if detect_conflict_markers(text) {
                    return Err(BackendError::Git(anyhow!(
                        "conflict markers still present in {path}; resolve them before marking as resolved"
                    )));
                }
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(BackendError::Git(anyhow!(e))),
    }
    stage_resolved(repo_path, path)
}

/// `true` when the content still has a conflict marker line as git
/// writes them: `<<<<<<<`, `|||||||` or `>>>>>>>`, exactly seven
/// characters followed by a space or the end of the line. Used as the
/// guard before mark-as-resolved.
///
/// A bare `=======` line is deliberately not enough on its own: it is
/// also a Markdown / reStructuredText heading underline, and treating it
/// as a marker made README files impossible to mark resolved. Every real
/// conflict hunk has an opening and a closing marker anyway.
pub fn detect_conflict_markers(content: &str) -> bool {
    fn is_marker(line: &str, marker: &str) -> bool {
        let line = line.strip_suffix('\r').unwrap_or(line);
        match line.strip_prefix(marker) {
            Some(rest) => rest.is_empty() || rest.starts_with(' '),
            None => false,
        }
    }
    content.lines().any(|line| {
        is_marker(line, "<<<<<<<") || is_marker(line, "|||||||") || is_marker(line, ">>>>>>>")
    })
}

/// Stage the path's worktree state as resolved, exactly like the
/// staging panel does: `add_path` keeps the on-disk file mode and runs
/// the clean filters, LFS paths go through `git add`, and a missing
/// file stages the deletion. Each of these drops the conflict stages.
fn stage_resolved(repo_path: &Path, path: &str) -> Result<(), BackendError> {
    staging::stage_files(repo_path, &[path.to_string()])
}

/// Wrap up the in-progress op (merge / cherry-pick / revert / native
/// rebase) once every path has been resolved. For yryvu's interactive
/// rebase this is a no-op — the caller should invoke
/// `repo::rebase::interactive::continue_rebase` instead so the
/// orchestrator advances the plan.
pub fn finish_in_progress(repo_path: &Path) -> Result<ConflictSource, BackendError> {
    let listing = super::list_conflicts(repo_path)?;
    if !listing.files.is_empty() {
        return Err(BackendError::Git(anyhow!(
            "{} path(s) still unresolved",
            listing.files.len()
        )));
    }
    let source = listing.source;
    if source == ConflictSource::InteractiveRebase {
        // The interactive-rebase orchestrator owns its lifecycle —
        // it is the caller's job to advance / finish the plan.
        return Ok(source);
    }
    let repo = open_git2(repo_path)?;
    let mut idx = repo.index().map_err(git2_err)?;
    let tree_oid = idx.write_tree().map_err(git2_err)?;
    let tree = repo.find_tree(tree_oid).map_err(git2_err)?;
    match source {
        ConflictSource::Merge => {
            commit_merge(&repo, &tree)?;
        }
        ConflictSource::CherryPick | ConflictSource::Revert => {
            commit_single_parent(&repo, &tree, source)?;
        }
        ConflictSource::Rebase | ConflictSource::Bisect | ConflictSource::Standalone => {
            // The git CLI rebase / bisect flows need shell-out to
            // resume — yryvu does not own them. Caller decides.
        }
        ConflictSource::InteractiveRebase => unreachable!(),
    }
    repo.cleanup_state().map_err(git2_err)?;
    Ok(source)
}

fn commit_merge(repo: &Repository, tree: &git2::Tree<'_>) -> Result<(), BackendError> {
    let head = repo
        .head()
        .map_err(git2_err)?
        .peel_to_commit()
        .map_err(git2_err)?;
    let merge_head_path = repo.path().join("MERGE_HEAD");
    let merge_head_oid = std::fs::read_to_string(&merge_head_path)
        .map_err(|e| BackendError::Git(anyhow!(e)))?
        .trim()
        .to_string();
    let other_oid = git2::Oid::from_str(&merge_head_oid).map_err(git2_err)?;
    let other = repo.find_commit(other_oid).map_err(git2_err)?;
    let signature = repo.signature().map_err(git2_err)?;
    let msg = std::fs::read_to_string(repo.path().join("MERGE_MSG"))
        .unwrap_or_else(|_| format!("Merge commit {}", other_oid));
    repo.commit(
        Some("HEAD"),
        &signature,
        &signature,
        msg.trim(),
        tree,
        &[&head, &other],
    )
    .map_err(git2_err)?;
    Ok(())
}

fn commit_single_parent(
    repo: &Repository,
    tree: &git2::Tree<'_>,
    source: ConflictSource,
) -> Result<(), BackendError> {
    let head = repo
        .head()
        .map_err(git2_err)?
        .peel_to_commit()
        .map_err(git2_err)?;
    let signature = repo.signature().map_err(git2_err)?;
    let msg_filename = if source == ConflictSource::CherryPick {
        "CHERRY_PICK_HEAD"
    } else {
        "REVERT_HEAD"
    };
    let source_oid = std::fs::read_to_string(repo.path().join(msg_filename))
        .ok()
        .and_then(|s| git2::Oid::from_str(s.trim()).ok());
    let default_msg = match source {
        ConflictSource::CherryPick => "cherry-pick: resolved",
        _ => "revert: resolved",
    };
    let msg = source_oid
        .and_then(|oid| repo.find_commit(oid).ok())
        .and_then(|c| c.message().map(|m| m.to_string()))
        .unwrap_or_else(|| default_msg.to_string());
    repo.commit(
        Some("HEAD"),
        &signature,
        &signature,
        msg.trim(),
        tree,
        &[&head],
    )
    .map_err(git2_err)?;
    Ok(())
}
