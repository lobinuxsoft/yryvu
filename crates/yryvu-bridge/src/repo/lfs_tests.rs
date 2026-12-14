// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tests for [`super::lfs`]. They need the `git-lfs` binary; without it
//! each test returns early.

use std::path::Path;
use std::process::Command;

use tempfile::TempDir;

use super::lfs::{
    after_checkout, after_write, lfs_install, lfs_run, lfs_status, lfs_track, lfs_untrack,
    lfs_version, LfsAction,
};
use super::staging::{discard_paths, stage_files, working_tree_status};
use super::worktree::checkout_branch;

const POINTER: &str = "version https://git-lfs.github.com/spec/v1";

fn git(repo: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(repo)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).into_owned()
}

/// A repo with `git lfs install --local` and `*.bin` tracked and
/// committed. `None` when git-lfs isn't installed.
fn lfs_repo() -> Option<TempDir> {
    lfs_version()?;
    let dir = TempDir::new().unwrap();
    let r = dir.path();
    git(r, &["init", "-q", "-b", "main"]);
    git(r, &["config", "user.name", "T"]);
    git(r, &["config", "user.email", "t@example.com"]);
    lfs_install(r).unwrap();
    lfs_track(r, "*.bin").unwrap();
    git(r, &["add", ".gitattributes"]);
    git(r, &["commit", "-q", "-m", "track bin"]);
    Some(dir)
}

fn staged(r: &Path, path: &str) -> String {
    git(r, &["show", &format!(":{path}")])
}

#[test]
fn status_reports_version_hooks_and_patterns() {
    let Some(dir) = lfs_repo() else { return };
    let status = lfs_status(dir.path()).unwrap();
    assert!(status.version.unwrap().starts_with("git-lfs/"));
    assert!(status.initialized);
    assert_eq!(status.patterns, vec!["*.bin"]);

    lfs_track(dir.path(), "assets/*.psd").unwrap();
    lfs_untrack(dir.path(), "*.bin").unwrap();
    assert_eq!(
        lfs_status(dir.path()).unwrap().patterns,
        vec!["assets/*.psd"]
    );
}

#[test]
fn refuses_option_like_patterns() {
    let Some(dir) = lfs_repo() else { return };
    for bad in ["", "  ", "--help", "a\nb"] {
        assert!(lfs_track(dir.path(), bad).is_err(), "{bad:?} accepted");
    }
}

#[test]
fn staging_stores_a_pointer_and_leaves_status_clean() {
    let Some(dir) = lfs_repo() else { return };
    let r = dir.path();
    std::fs::write(r.join("big.bin"), vec![7u8; 4096]).unwrap();
    std::fs::write(r.join("notes.txt"), "plain\n").unwrap();

    stage_files(r, &["big.bin".to_string(), "notes.txt".to_string()]).unwrap();
    assert!(staged(r, "big.bin").starts_with(POINTER));
    assert_eq!(staged(r, "notes.txt"), "plain\n");

    git(r, &["commit", "-q", "-m", "add"]);
    let status = working_tree_status(r).unwrap();
    assert!(status.unstaged.is_empty(), "{:?}", status.unstaged);
    assert!(status.staged.is_empty(), "{:?}", status.staged);
}

#[test]
fn discard_restores_content_not_the_pointer() {
    let Some(dir) = lfs_repo() else { return };
    let r = dir.path();
    std::fs::write(r.join("big.bin"), vec![7u8; 4096]).unwrap();
    git(r, &["add", "big.bin"]);
    git(r, &["commit", "-q", "-m", "add"]);
    std::fs::write(r.join("big.bin"), vec![9u8; 10]).unwrap();

    discard_paths(r, &["big.bin".to_string()]).unwrap();
    assert_eq!(std::fs::read(r.join("big.bin")).unwrap(), vec![7u8; 4096]);
}

#[test]
fn checkout_then_after_write_fills_in_content() {
    let Some(dir) = lfs_repo() else { return };
    let r = dir.path();
    std::fs::write(r.join("big.bin"), vec![1u8; 2048]).unwrap();
    git(r, &["add", "big.bin"]);
    git(r, &["commit", "-q", "-m", "one"]);
    git(r, &["checkout", "-q", "-b", "other"]);
    std::fs::write(r.join("big.bin"), vec![2u8; 2048]).unwrap();
    git(r, &["add", "big.bin"]);
    git(r, &["commit", "-q", "-m", "two"]);

    // libgit2's checkout leaves a pointer; after_checkout puts the
    // content back (no remote: from the local cache).
    checkout_branch(r, "main").unwrap();
    assert!(std::fs::read_to_string(r.join("big.bin"))
        .unwrap()
        .starts_with(POINTER));
    after_checkout(r);
    assert_eq!(std::fs::read(r.join("big.bin")).unwrap(), vec![1u8; 2048]);

    checkout_branch(r, "other").unwrap();
    after_write(r, &[]);
    assert_eq!(std::fs::read(r.join("big.bin")).unwrap(), vec![2u8; 2048]);
}

#[test]
fn after_write_is_a_no_op_without_lfs_patterns() {
    let dir = TempDir::new().unwrap();
    let r = dir.path();
    git(r, &["init", "-q"]);
    std::fs::write(r.join("a.txt"), "x\n").unwrap();
    after_write(r, &[]);
    after_checkout(r);
    assert_eq!(std::fs::read_to_string(r.join("a.txt")).unwrap(), "x\n");
}

/// `lfs_repo` with a committed `*.bin` file and a bare `origin` the
/// branch tracks. Returns (work, remote dir holder).
fn lfs_repo_with_remote() -> Option<(TempDir, TempDir)> {
    let dir = lfs_repo()?;
    let r = dir.path();
    let remote = TempDir::new().unwrap();
    git(remote.path(), &["init", "-q", "--bare", "-b", "main"]);
    std::fs::write(r.join("a.bin"), vec![7u8; 3000]).unwrap();
    stage_files(r, &["a.bin".into()]).unwrap();
    git(r, &["commit", "-q", "-m", "bin"]);
    git(
        r,
        &["remote", "add", "origin", remote.path().to_str().unwrap()],
    );
    git(
        r,
        &[
            "-c",
            "push.negotiate=false",
            "push",
            "-q",
            "-u",
            "origin",
            "main",
        ],
    );
    Some((dir, remote))
}

#[test]
fn toolbar_actions_push_fetch_checkout_and_prune() {
    let Some((work, remote)) = lfs_repo_with_remote() else {
        return;
    };
    lfs_run(work.path(), LfsAction::Push).unwrap();

    let clone = TempDir::new().unwrap();
    let c = clone.path().join("c");
    let out = Command::new("git")
        .args([
            "clone",
            "-q",
            remote.path().to_str().unwrap(),
            c.to_str().unwrap(),
        ])
        .env("GIT_LFS_SKIP_SMUDGE", "1")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    git(&c, &["lfs", "install", "--local"]);
    let pointer = std::fs::read_to_string(c.join("a.bin")).unwrap();
    assert!(pointer.starts_with(POINTER));

    lfs_run(&c, LfsAction::Fetch).unwrap();
    lfs_run(&c, LfsAction::Checkout).unwrap();
    assert_eq!(std::fs::read(c.join("a.bin")).unwrap(), vec![7u8; 3000]);
    lfs_run(&c, LfsAction::Prune).unwrap();
    assert_eq!(std::fs::read(c.join("a.bin")).unwrap(), vec![7u8; 3000]);
}

#[test]
fn toolbar_pull_fills_in_content() {
    let Some((_work, remote)) = lfs_repo_with_remote() else {
        return;
    };
    lfs_run(_work.path(), LfsAction::Push).unwrap();
    let clone = TempDir::new().unwrap();
    let c = clone.path().join("c");
    let out = Command::new("git")
        .args([
            "clone",
            "-q",
            remote.path().to_str().unwrap(),
            c.to_str().unwrap(),
        ])
        .env("GIT_LFS_SKIP_SMUDGE", "1")
        .output()
        .unwrap();
    assert!(out.status.success());
    lfs_run(&c, LfsAction::Pull).unwrap();
    assert_eq!(std::fs::read(c.join("a.bin")).unwrap(), vec![7u8; 3000]);
}

#[test]
fn toolbar_remote_actions_need_a_remote() {
    let Some(dir) = lfs_repo() else { return };
    let e = lfs_run(dir.path(), LfsAction::Fetch).unwrap_err();
    assert!(e.to_string().contains("no remote"), "{e}");
}
