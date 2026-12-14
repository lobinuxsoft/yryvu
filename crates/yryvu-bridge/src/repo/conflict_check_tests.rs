// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tests for [`super::conflict_check`].

use std::path::Path;
use std::process::Command;

use tempfile::TempDir;

use super::conflict_check::check_branch_conflicts;

fn git(repo: &Path, args: &[&str]) {
    let status = Command::new("git")
        .args(args)
        .current_dir(repo)
        .status()
        .unwrap();
    assert!(status.success(), "git {args:?} failed");
}

fn commit_file(repo: &Path, name: &str, text: &str, msg: &str) {
    std::fs::write(repo.join(name), text).unwrap();
    git(repo, &["add", name]);
    git(repo, &["commit", "-q", "-m", msg]);
}

/// `main` with `a.txt` and `b.txt`; `feature` branched off it.
fn repo() -> TempDir {
    let dir = TempDir::new().unwrap();
    let r = dir.path();
    git(r, &["init", "-q", "-b", "main"]);
    git(r, &["config", "user.name", "T"]);
    git(r, &["config", "user.email", "t@example.com"]);
    commit_file(r, "a.txt", "one\n", "a");
    commit_file(r, "b.txt", "one\n", "b");
    git(r, &["checkout", "-q", "-b", "feature"]);
    dir
}

fn none() -> Vec<String> {
    Vec::new()
}

fn list(items: &[&str]) -> Vec<String> {
    items.iter().map(|s| s.to_string()).collect()
}

#[test]
fn reports_files_both_sides_changed() {
    let dir = repo();
    let r = dir.path();
    commit_file(r, "a.txt", "feature\n", "feature a");
    commit_file(r, "b.txt", "feature only\n", "feature b");
    git(r, &["checkout", "-q", "main"]);
    commit_file(r, "a.txt", "main\n", "main a");
    git(r, &["checkout", "-q", "feature"]);

    let check = check_branch_conflicts(r, &none(), &none())
        .unwrap()
        .unwrap();
    assert_eq!(check.branch, "feature");
    assert_eq!(check.target, "main");
    assert_eq!(check.paths, vec!["a.txt"]);
    // Nothing on disk moved.
    assert_eq!(
        std::fs::read_to_string(r.join("a.txt")).unwrap(),
        "feature\n"
    );
}

#[test]
fn clean_merge_and_fast_forward_report_no_paths() {
    let dir = repo();
    let r = dir.path();
    commit_file(r, "a.txt", "feature\n", "feature a");
    let check = check_branch_conflicts(r, &none(), &none())
        .unwrap()
        .unwrap();
    assert!(check.paths.is_empty(), "fast-forward");

    git(r, &["checkout", "-q", "main"]);
    commit_file(r, "b.txt", "main\n", "main b");
    git(r, &["checkout", "-q", "feature"]);
    let check = check_branch_conflicts(r, &none(), &none())
        .unwrap()
        .unwrap();
    assert!(check.paths.is_empty(), "different files merge cleanly");
}

#[test]
fn excluded_branch_and_target_itself_are_not_checked() {
    let dir = repo();
    let r = dir.path();
    assert_eq!(
        check_branch_conflicts(r, &none(), &list(&["feat*"])).unwrap(),
        None
    );
    git(r, &["checkout", "-q", "main"]);
    assert_eq!(check_branch_conflicts(r, &none(), &none()).unwrap(), None);
}

#[test]
fn target_patterns_pick_the_first_existing_branch() {
    let dir = repo();
    let r = dir.path();
    git(r, &["branch", "development", "main"]);
    git(r, &["checkout", "-q", "development"]);
    commit_file(r, "a.txt", "dev\n", "dev a");
    git(r, &["checkout", "-q", "feature"]);
    commit_file(r, "a.txt", "feature\n", "feature a");

    let targets = list(&["develop", "dev*", "main"]);
    let check = check_branch_conflicts(r, &targets, &none())
        .unwrap()
        .unwrap();
    assert_eq!(check.target, "development");
    assert_eq!(check.paths, vec!["a.txt"]);

    let check = check_branch_conflicts(r, &list(&["main"]), &none())
        .unwrap()
        .unwrap();
    assert_eq!(check.target, "main");
    assert!(check.paths.is_empty());
}

#[test]
fn remote_tracking_branch_wins_over_local() {
    let dir = repo();
    let r = dir.path();
    let origin = TempDir::new().unwrap();
    git(
        origin.path(),
        &["clone", "-q", "--bare", r.to_str().unwrap(), "."],
    );
    git(
        r,
        &["remote", "add", "origin", origin.path().to_str().unwrap()],
    );
    // origin/main gets a conflicting change; local main stays behind.
    git(r, &["checkout", "-q", "main"]);
    commit_file(r, "a.txt", "upstream\n", "upstream a");
    git(r, &["push", "-q", "origin", "main"]);
    git(r, &["reset", "-q", "--hard", "HEAD~1"]);
    git(r, &["fetch", "-q", "origin"]);
    git(r, &["checkout", "-q", "feature"]);
    commit_file(r, "a.txt", "feature\n", "feature a");

    let check = check_branch_conflicts(r, &none(), &none())
        .unwrap()
        .unwrap();
    assert_eq!(check.target, "origin/main");
    assert_eq!(check.paths, vec!["a.txt"]);
}

#[test]
fn detached_head_is_not_checked() {
    let dir = repo();
    let r = dir.path();
    git(r, &["checkout", "-q", "--detach"]);
    assert_eq!(check_branch_conflicts(r, &none(), &none()).unwrap(), None);
}
