// SPDX-License-Identifier: AGPL-3.0-or-later

//! Rename reporting in `working_tree_status`.

use super::*;
use std::process::Command;

use crate::repo::staging::{stage_files, unstage_files};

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

/// A repo with one committed file, `a.txt`, big enough for rename
/// detection to pair it with its moved copy.
fn repo_with_file() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path();
    git(p, &["init", "-q"]);
    let body: String = (1..=50).map(|i| format!("line {i}\n")).collect();
    std::fs::write(p.join("a.txt"), body).unwrap();
    git(p, &["add", "a.txt"]);
    git(p, &["commit", "-q", "-m", "init"]);
    dir
}

fn rows(changes: &[WorkingTreeChange]) -> Vec<(String, Option<String>, FileStatus)> {
    changes
        .iter()
        .map(|c| (c.path.clone(), c.old_path.clone(), c.status))
        .collect()
}

#[test]
fn staged_rename_is_listed_under_its_new_name() {
    let dir = repo_with_file();
    git(dir.path(), &["mv", "a.txt", "b.txt"]);

    let status = working_tree_status(dir.path()).unwrap();
    assert_eq!(
        rows(&status.staged),
        vec![("b.txt".into(), Some("a.txt".into()), FileStatus::Renamed)]
    );
    assert!(status.unstaged.is_empty());
}

#[test]
fn rename_on_disk_lists_both_sides_and_stages_as_a_rename() {
    let dir = repo_with_file();
    std::fs::rename(dir.path().join("a.txt"), dir.path().join("b.txt")).unwrap();

    let status = working_tree_status(dir.path()).unwrap();
    assert_eq!(
        rows(&status.unstaged),
        vec![
            ("a.txt".into(), None, FileStatus::Deleted),
            ("b.txt".into(), None, FileStatus::Added),
        ]
    );

    let paths: Vec<String> = status.unstaged.into_iter().map(|c| c.path).collect();
    stage_files(dir.path(), &paths).unwrap();
    let status = working_tree_status(dir.path()).unwrap();
    assert_eq!(
        rows(&status.staged),
        vec![("b.txt".into(), Some("a.txt".into()), FileStatus::Renamed)]
    );
    assert!(status.unstaged.is_empty());
}

#[test]
fn edit_after_a_staged_rename_shows_under_the_new_name() {
    let dir = repo_with_file();
    git(dir.path(), &["mv", "a.txt", "b.txt"]);
    std::fs::write(dir.path().join("b.txt"), "changed\n").unwrap();

    let status = working_tree_status(dir.path()).unwrap();
    assert_eq!(
        rows(&status.unstaged),
        vec![("b.txt".into(), None, FileStatus::Modified)]
    );
}

#[test]
fn unstaging_a_rename_unstages_both_names() {
    let dir = repo_with_file();
    git(dir.path(), &["mv", "a.txt", "b.txt"]);

    unstage_files(dir.path(), &["b.txt".to_string()]).unwrap();
    let status = working_tree_status(dir.path()).unwrap();
    assert!(
        status.staged.is_empty(),
        "left staged: {:?}",
        rows(&status.staged)
    );
    assert_eq!(
        rows(&status.unstaged),
        vec![
            ("a.txt".into(), None, FileStatus::Deleted),
            ("b.txt".into(), None, FileStatus::Added),
        ]
    );
}
