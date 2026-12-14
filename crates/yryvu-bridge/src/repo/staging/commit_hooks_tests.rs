// SPDX-License-Identifier: AGPL-3.0-or-later

#![cfg(unix)]

use std::path::Path;
use std::process::Command;

use tempfile::TempDir;

use super::commit::create_commit;
use super::types::CommitOptions;

fn git(cwd: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?} failed");
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

fn repo_with_staged_file() -> TempDir {
    let dir = TempDir::new().unwrap();
    let p = dir.path();
    git(p, &["init", "-q", "-b", "main"]);
    git(p, &["config", "user.name", "t"]);
    git(p, &["config", "user.email", "t@t"]);
    std::fs::write(p.join("a.txt"), "a\n").unwrap();
    git(p, &["add", "a.txt"]);
    dir
}

fn hook(repo: &Path, name: &str, body: &str) {
    use std::os::unix::fs::PermissionsExt;
    let dir = repo.join(".git").join("hooks");
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join(name);
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

fn opts(summary: &str, skip_hooks: bool) -> CommitOptions {
    CommitOptions {
        summary: summary.into(),
        skip_hooks,
        ..Default::default()
    }
}

#[test]
fn failing_pre_commit_stops_the_commit() {
    let repo = repo_with_staged_file();
    hook(repo.path(), "pre-commit", "echo 'tests failed'; exit 1");
    let err = create_commit(repo.path(), &opts("first", false))
        .unwrap_err()
        .to_string();
    assert!(err.contains("pre-commit hook stopped the commit"), "{err}");
    assert!(err.contains("tests failed"), "{err}");
    assert!(git2::Repository::open(repo.path()).unwrap().head().is_err());
}

#[test]
fn skip_hooks_bypasses_pre_commit_and_commit_msg() {
    let repo = repo_with_staged_file();
    hook(repo.path(), "pre-commit", "exit 1");
    hook(repo.path(), "commit-msg", "exit 1");
    create_commit(repo.path(), &opts("first", true)).unwrap();
    assert_eq!(git(repo.path(), &["log", "-1", "--format=%s"]), "first");
}

#[test]
fn skip_hooks_still_runs_prepare_commit_msg_like_git() {
    let repo = repo_with_staged_file();
    hook(
        repo.path(),
        "prepare-commit-msg",
        "[ \"$2\" = message ] || exit 1; echo 'Refs #9' >> \"$1\"",
    );
    create_commit(repo.path(), &opts("first", true)).unwrap();
    assert_eq!(
        git(repo.path(), &["log", "-1", "--format=%B"]),
        "first\nRefs #9"
    );
}

#[test]
fn commit_msg_can_rewrite_or_reject_the_message() {
    let repo = repo_with_staged_file();
    hook(
        repo.path(),
        "commit-msg",
        "sed 's/^wip/feat/' \"$1\" > \"$1.tmp\" && mv \"$1.tmp\" \"$1\"",
    );
    create_commit(repo.path(), &opts("wip: thing", false)).unwrap();
    assert_eq!(
        git(repo.path(), &["log", "-1", "--format=%s"]),
        "feat: thing"
    );

    hook(
        repo.path(),
        "commit-msg",
        "echo 'message must mention an issue' >&2; exit 1",
    );
    std::fs::write(repo.path().join("b.txt"), "b\n").unwrap();
    git(repo.path(), &["add", "b.txt"]);
    let err = create_commit(repo.path(), &opts("second", false))
        .unwrap_err()
        .to_string();
    assert!(err.contains("commit-msg hook"), "{err}");
    assert!(err.contains("must mention an issue"), "{err}");
}

#[test]
fn files_staged_by_pre_commit_are_committed() {
    let repo = repo_with_staged_file();
    hook(
        repo.path(),
        "pre-commit",
        "echo generated > gen.txt && git add gen.txt",
    );
    create_commit(repo.path(), &opts("first", false)).unwrap();
    let files = git(repo.path(), &["show", "--name-only", "--format=", "HEAD"]);
    assert!(files.lines().any(|f| f == "gen.txt"), "{files}");
}

#[test]
fn post_commit_and_post_rewrite_run_after_the_commit() {
    let repo = repo_with_staged_file();
    hook(repo.path(), "post-commit", "git rev-parse HEAD > post.txt");
    hook(
        repo.path(),
        "post-rewrite",
        "echo \"$1 $(cat)\" > rewrite.txt",
    );
    let sha = create_commit(repo.path(), &opts("first", false)).unwrap();
    let post = std::fs::read_to_string(repo.path().join("post.txt")).unwrap();
    assert_eq!(post.trim(), sha);

    let amended = create_commit(
        repo.path(),
        &CommitOptions {
            amend: true,
            ..opts("first, amended", false)
        },
    )
    .unwrap();
    let rewrite = std::fs::read_to_string(repo.path().join("rewrite.txt")).unwrap();
    assert_eq!(rewrite.trim(), format!("amend {sha} {amended}"));
}

#[test]
fn failing_post_commit_does_not_undo_the_commit() {
    let repo = repo_with_staged_file();
    hook(repo.path(), "post-commit", "exit 1");
    let sha = create_commit(repo.path(), &opts("first", false)).unwrap();
    assert_eq!(git(repo.path(), &["rev-parse", "HEAD"]), sha);
}
