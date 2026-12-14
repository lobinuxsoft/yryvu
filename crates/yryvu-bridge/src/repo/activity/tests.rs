// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::Path;
use std::process::Command;

use tempfile::TempDir;

use super::*;

fn git(dir: &Path, args: &[&str], when: i64) {
    let date = format!("@{when} +0000");
    let status = Command::new("git")
        .args(args)
        .current_dir(dir)
        .env("GIT_AUTHOR_DATE", &date)
        .env("GIT_COMMITTER_DATE", &date)
        .env("GIT_AUTHOR_NAME", "Ana")
        .env("GIT_AUTHOR_EMAIL", "ana@example.com")
        .env("GIT_COMMITTER_NAME", "Ana")
        .env("GIT_COMMITTER_EMAIL", "ana@example.com")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .status()
        .unwrap();
    assert!(status.success(), "git {args:?}");
}

const T0: i64 = 1_700_000_000;

/// `origin` with one commit, cloned at T0+15; then in the clone: a
/// commit on main, a feature branch with one commit, a fast-forward
/// merge back and a push.
fn scenario() -> (TempDir, std::path::PathBuf) {
    let root = TempDir::new().unwrap();
    let origin = root.path().join("origin.git");
    let origin_url = origin.to_str().unwrap();
    let seed = root.path().join("seed");
    let work = root.path().join("work");
    git(
        root.path(),
        &["init", "-q", "--bare", "-b", "main", "origin.git"],
        T0,
    );
    git(root.path(), &["init", "-q", "-b", "main", "seed"], T0);
    git(
        &seed,
        &["commit", "-q", "--allow-empty", "-m", "first"],
        T0 + 10,
    );
    git(&seed, &["push", "-q", origin_url, "main"], T0 + 10);
    git(root.path(), &["clone", "-q", origin_url, "work"], T0 + 15);
    git(
        &work,
        &["commit", "-q", "--allow-empty", "-m", "second"],
        T0 + 20,
    );
    git(&work, &["checkout", "-q", "-b", "feature"], T0 + 30);
    git(
        &work,
        &["commit", "-q", "--allow-empty", "-m", "feature work"],
        T0 + 40,
    );
    git(&work, &["checkout", "-q", "main"], T0 + 50);
    git(&work, &["merge", "-q", "--ff-only", "feature"], T0 + 60);
    git(&work, &["push", "-q", "origin", "main"], T0 + 70);
    (root, work)
}

fn kinds(page: &ActivityPage) -> Vec<ActivityKind> {
    page.entries.iter().map(|e| e.kind).collect()
}

#[test]
fn timeline_is_newest_first_without_duplicates() {
    let (_root, work) = scenario();
    let page = list_activity(&work, 0, i64::MAX, 100).unwrap();
    assert!(!page.truncated);
    assert!(page.entries.windows(2).all(|w| w[0].time >= w[1].time));

    let k = kinds(&page);
    assert_eq!(k.iter().filter(|k| **k == ActivityKind::Commit).count(), 3);
    assert_eq!(k.iter().filter(|k| **k == ActivityKind::Merge).count(), 1);
    assert_eq!(k.iter().filter(|k| **k == ActivityKind::Push).count(), 1);
    assert!(k.contains(&ActivityKind::Checkout));
    assert!(k.contains(&ActivityKind::BranchCreated));
    assert!(k.contains(&ActivityKind::Clone));

    let push = page
        .entries
        .iter()
        .find(|e| e.kind == ActivityKind::Push)
        .unwrap();
    assert_eq!(push.time, T0 + 70);
    assert_eq!(push.refs, vec!["origin/main".to_string()]);

    let merge = page
        .entries
        .iter()
        .find(|e| e.kind == ActivityKind::Merge)
        .unwrap();
    assert_eq!(merge.summary, "Fast-forward to feature");
    assert!(merge.refs.contains(&"main".to_string()));

    let first = page.entries.iter().find(|e| e.summary == "first").unwrap();
    assert_eq!(first.author_name, "Ana");
    assert_eq!(first.time, T0 + 10);
}

#[test]
fn range_and_limit_apply() {
    let (_root, work) = scenario();
    let page = list_activity(&work, T0 + 15, T0 + 45, 100).unwrap();
    assert!(page
        .entries
        .iter()
        .all(|e| e.time >= T0 + 15 && e.time <= T0 + 45));
    let summaries: Vec<&str> = page.entries.iter().map(|e| e.summary.as_str()).collect();
    assert!(summaries.contains(&"second"));
    assert!(summaries.contains(&"feature work"));
    assert!(!summaries.contains(&"first"));

    let page = list_activity(&work, 0, i64::MAX, 2).unwrap();
    assert!(page.truncated);
    assert_eq!(page.entries.len(), 2);
    assert_eq!(page.entries[0].time, T0 + 70);
}

#[test]
fn empty_repository_has_no_activity() {
    let root = TempDir::new().unwrap();
    git(root.path(), &["init", "-q", "-b", "main", "r"], T0);
    let page = list_activity(&root.path().join("r"), 0, i64::MAX, 10).unwrap();
    assert!(page.entries.is_empty());
    assert!(!page.truncated);
}
