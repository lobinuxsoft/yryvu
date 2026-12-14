// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tests for `stage.rs`. Filemode staging needs a real executable bit,
//! so the module is unix only.

use super::*;
use std::os::unix::fs::PermissionsExt;
use std::process::Command;

fn git(repo: &Path, args: &[&str]) {
    let status = Command::new("git")
        .args(args)
        .current_dir(repo)
        .env("GIT_AUTHOR_NAME", "t")
        .env("GIT_AUTHOR_EMAIL", "t@t")
        .env("GIT_COMMITTER_NAME", "t")
        .env("GIT_COMMITTER_EMAIL", "t@t")
        .status()
        .expect("git");
    assert!(status.success(), "git {args:?} failed");
}

fn index_mode(repo: &Path, path: &str) -> u32 {
    let repo = git2::Repository::open(repo).unwrap();
    let index = repo.index().unwrap();
    index.get_path(Path::new(path), 0).unwrap().mode
}

#[test]
fn stage_and_unstage_filemode_touches_only_the_mode() {
    let dir = tempfile::tempdir().unwrap();
    git(dir.path(), &["init", "-q", "-b", "main"]);
    git(dir.path(), &["config", "core.filemode", "true"]);
    let file = dir.path().join("s.sh");
    std::fs::write(&file, "#!/bin/sh\necho hi\n").unwrap();
    git(dir.path(), &["add", "s.sh"]);
    git(dir.path(), &["commit", "-qm", "init"]);
    assert_eq!(index_mode(dir.path(), "s.sh"), 0o100644);

    // Flip the executable bit in the working tree, stage only the mode.
    let mut perms = std::fs::metadata(&file).unwrap().permissions();
    perms.set_mode(0o755);
    std::fs::set_permissions(&file, perms).unwrap();
    stage_filemode(dir.path(), "s.sh").unwrap();
    assert_eq!(index_mode(dir.path(), "s.sh"), 0o100755);

    // Unstage restores the committed mode.
    unstage_filemode(dir.path(), "s.sh").unwrap();
    assert_eq!(index_mode(dir.path(), "s.sh"), 0o100644);
}

/// `git checkout -- <path>` restores from the INDEX. A file with a
/// staged hunk plus later unstaged edits must come back to its staged
/// content, with the staged work intact — discarding the unstaged row
/// must not take the staged one along.
#[test]
fn discard_unstaged_keeps_staged_work() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path();
    git(p, &["init", "-q", "-b", "main"]);
    git(p, &["config", "user.name", "t"]);
    git(p, &["config", "user.email", "t@t"]);
    std::fs::write(p.join("a.txt"), "v0-committed\n").unwrap();
    git(p, &["add", "."]);
    git(p, &["commit", "-qm", "init"]);

    std::fs::write(p.join("a.txt"), "v1-staged\n").unwrap();
    stage_files(p, &["a.txt".to_string()]).unwrap();
    std::fs::write(p.join("a.txt"), "v2-unstaged-scratch\n").unwrap();

    discard_paths(p, &["a.txt".to_string()]).unwrap();

    let repo = git2::Repository::open(p).unwrap();
    let index = repo.index().unwrap();
    let entry = index.get_path(Path::new("a.txt"), 0).unwrap();
    let staged = repo.find_blob(entry.id).unwrap();
    assert_eq!(
        std::str::from_utf8(staged.content()).unwrap(),
        "v1-staged\n",
        "staged work was destroyed by discarding UNSTAGED changes"
    );
    assert_eq!(
        std::fs::read_to_string(p.join("a.txt")).unwrap(),
        "v1-staged\n",
        "workdir should snap back to the index, not to HEAD"
    );
}

/// The ordinary case: nothing staged, so the index matches HEAD and the
/// file reverts to its committed content. Guards against the fix
/// changing behaviour where there is no staged work to protect.
#[test]
fn discard_fully_unstaged_file_reverts_to_head() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path();
    git(p, &["init", "-q", "-b", "main"]);
    git(p, &["config", "user.name", "t"]);
    git(p, &["config", "user.email", "t@t"]);
    std::fs::write(p.join("a.txt"), "committed\n").unwrap();
    git(p, &["add", "."]);
    git(p, &["commit", "-qm", "init"]);

    std::fs::write(p.join("a.txt"), "scratch\n").unwrap();
    discard_paths(p, &["a.txt".to_string()]).unwrap();

    assert_eq!(
        std::fs::read_to_string(p.join("a.txt")).unwrap(),
        "committed\n"
    );
}

/// A file deleted from the workdir but still in the index must come
/// back on discard.
#[test]
fn discard_restores_a_deleted_file() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path();
    git(p, &["init", "-q", "-b", "main"]);
    git(p, &["config", "user.name", "t"]);
    git(p, &["config", "user.email", "t@t"]);
    std::fs::write(p.join("a.txt"), "committed\n").unwrap();
    git(p, &["add", "."]);
    git(p, &["commit", "-qm", "init"]);

    std::fs::remove_file(p.join("a.txt")).unwrap();
    discard_paths(p, &["a.txt".to_string()]).unwrap();

    assert_eq!(
        std::fs::read_to_string(p.join("a.txt")).unwrap(),
        "committed\n",
        "deleted file was not restored"
    );
}

/// Untracked files are removed from disk, and only the requested ones.
#[test]
fn discard_removes_only_the_requested_untracked_file() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path();
    git(p, &["init", "-q", "-b", "main"]);
    git(p, &["config", "user.name", "t"]);
    git(p, &["config", "user.email", "t@t"]);
    std::fs::write(p.join("a.txt"), "committed\n").unwrap();
    git(p, &["add", "."]);
    git(p, &["commit", "-qm", "init"]);
    std::fs::write(p.join("junk.txt"), "junk\n").unwrap();
    std::fs::write(p.join("keep.txt"), "keep\n").unwrap();

    discard_paths(p, &["junk.txt".to_string()]).unwrap();

    assert!(!p.join("junk.txt").exists(), "untracked file not removed");
    assert!(
        p.join("keep.txt").exists(),
        "unrelated untracked file removed"
    );
}
