//! Tests for [`super`]: fetch, pull and force pull against on-disk remotes.

use super::*;

fn git(dir: &Path, args: &[&str]) {
    let status = std::process::Command::new("git")
        .current_dir(dir)
        .args(args)
        .status()
        .unwrap();
    assert!(status.success(), "git {args:?} failed");
}

/// A source repo with one commit, plus a working repo whose remotes
/// are set up by the caller. Everything is on disk — the local
/// transport is enough to make a fetch genuinely succeed or fail
/// without a network.
fn origin_and_working() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let origin = dir.path().join("origin");
    std::fs::create_dir(&origin).unwrap();
    git(&origin, &["init", "-q", "-b", "main"]);
    git(&origin, &["config", "user.name", "t"]);
    git(&origin, &["config", "user.email", "t@t"]);
    std::fs::write(origin.join("a.txt"), "base\n").unwrap();
    git(&origin, &["add", "."]);
    git(&origin, &["commit", "-qm", "base"]);

    let work = dir.path().join("work");
    std::fs::create_dir(&work).unwrap();
    git(&work, &["init", "-q", "-b", "main"]);
    git(&work, &["config", "user.name", "t"]);
    git(&work, &["config", "user.email", "t@t"]);
    (dir, origin, work)
}

/// The #509 regression: a broken remote sorting *before* a good one
/// used to abort the loop, so whether your work got fetched came
/// down to the alphabet. `aaa-broken` is deliberately first.
#[test]
fn a_failing_remote_does_not_stop_the_ones_after_it() {
    let (_d, origin, work) = origin_and_working();
    git(
        &work,
        &["remote", "add", "aaa-broken", "/nonexistent/nope.git"],
    );
    git(
        &work,
        &["remote", "add", "zzz-good", origin.to_str().unwrap()],
    );

    let report = fetch_prune(&work, None).unwrap();

    assert_eq!(report.succeeded, vec!["zzz-good".to_string()]);
    assert_eq!(report.failed.len(), 1);
    assert_eq!(report.failed[0].remote, "aaa-broken");
    assert_eq!(report.attempted(), 2);
    // The good remote's refs actually landed — the report isn't
    // just bookkeeping.
    assert!(work.join(".git/refs/remotes/zzz-good/main").exists());
}

#[test]
fn every_remote_failing_is_reported_per_remote() {
    let (_d, _origin, work) = origin_and_working();
    git(&work, &["remote", "add", "one", "/nonexistent/a.git"]);
    git(&work, &["remote", "add", "two", "/nonexistent/b.git"]);

    let report = fetch_prune(&work, None).unwrap();

    assert!(report.succeeded.is_empty());
    let names: Vec<&str> = report.failed.iter().map(|f| f.remote.as_str()).collect();
    assert_eq!(names, vec!["one", "two"]);
    // Each failure carries its own reason rather than one shared
    // sentence with no remote in it.
    assert!(report.failed.iter().all(|f| !f.message.is_empty()));
}

#[test]
fn no_remotes_is_an_empty_report_not_an_error() {
    let (_d, _origin, work) = origin_and_working();
    let report = fetch_prune(&work, None).unwrap();
    assert_eq!(report.attempted(), 0);
}

/// Naming one remote keeps failing hard: one remote, one result,
/// nothing to aggregate.
#[test]
fn single_named_remote_still_errors_and_names_itself() {
    let (_d, _origin, work) = origin_and_working();
    git(&work, &["remote", "add", "broken", "/nonexistent/a.git"]);

    let err = fetch_prune(&work, Some("broken")).unwrap_err();
    match err {
        BackendError::FetchRemoteFailed { remote, .. } => assert_eq!(remote, "broken"),
        other => panic!("expected FetchRemoteFailed, got {other:?}"),
    }
}

#[test]
fn single_named_remote_reports_itself_on_success() {
    let (_d, origin, work) = origin_and_working();
    git(&work, &["remote", "add", "up", origin.to_str().unwrap()]);

    let report = fetch_prune(&work, Some("up")).unwrap();
    assert_eq!(report.succeeded, vec!["up".to_string()]);
    assert!(report.failed.is_empty());
}

#[test]
fn missing_remote_is_still_a_not_found_error() {
    let (_d, _origin, work) = origin_and_working();
    assert!(matches!(
        fetch_prune(&work, Some("ghost")),
        Err(BackendError::RemoteNotFound { .. })
    ));
}

/// `origin` has `main` and `gone`; `work` fetched both, then `gone`
/// was deleted on `origin`.
fn work_with_a_branch_deleted_upstream() -> (tempfile::TempDir, std::path::PathBuf) {
    let (dir, origin, work) = origin_and_working();
    git(&origin, &["branch", "gone"]);
    git(
        &work,
        &["remote", "add", "origin", origin.to_str().unwrap()],
    );
    fetch_prune(&work, Some("origin")).unwrap();
    git(&origin, &["branch", "-D", "gone"]);
    (dir, work)
}

fn has_ref(work: &Path, name: &str) -> bool {
    git2::Repository::open(work)
        .unwrap()
        .find_reference(name)
        .is_ok()
}

#[test]
fn prune_off_keeps_tracking_branches_gone_upstream() {
    let (_dir, work) = work_with_a_branch_deleted_upstream();
    let keep = FetchMode {
        prune: false,
        background: true,
    };
    fetch(&work, Some("origin"), keep).unwrap();
    assert!(has_ref(&work, "refs/remotes/origin/gone"));

    fetch(&work, None, FetchMode::default()).unwrap();
    assert!(!has_ref(&work, "refs/remotes/origin/gone"));
    assert!(has_ref(&work, "refs/remotes/origin/main"));
}

#[test]
fn report_serialises_camel_case() {
    let report = FetchReport {
        succeeded: vec!["a".into()],
        failed: vec![RemoteFetchFailure {
            remote: "b".into(),
            message: "boom".into(),
        }],
    };
    let json = serde_json::to_string(&report).unwrap();
    assert!(json.contains("\"succeeded\""));
    assert!(json.contains("\"remote\":\"b\""));
    assert!(!json.contains("remote_fetch"));
}
