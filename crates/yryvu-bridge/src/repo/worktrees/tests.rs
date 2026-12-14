// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
use git2::{RepositoryInitOptions, Signature};
use tempfile::TempDir;

/// Repo on `main` with an identity configured and one (empty) commit
/// so HEAD resolves — `worktree_add` needs a commit to branch from.
fn init() -> (TempDir, git2::Repository) {
    let dir = TempDir::new().unwrap();
    let mut opts = RepositoryInitOptions::new();
    opts.initial_head("main");
    let repo = git2::Repository::init_opts(dir.path(), &opts).unwrap();
    let mut config = repo.config().unwrap();
    config.set_str("user.name", "Test").unwrap();
    config.set_str("user.email", "test@example.com").unwrap();
    drop(config);
    {
        let sig = Signature::now("Test", "test@example.com").unwrap();
        let mut idx = repo.index().unwrap();
        let tree_oid = idx.write_tree().unwrap();
        let tree = repo.find_tree(tree_oid).unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .unwrap();
    }
    (dir, repo)
}

fn linked(list: &[WorktreeInfo]) -> Vec<&WorktreeInfo> {
    list.iter().filter(|w| !w.is_main).collect()
}

#[test]
fn add_creates_new_branch_and_worktree() {
    let (dir, repo) = init();
    let wt_root = TempDir::new().unwrap();
    let path = wt_root.path().join("feature-x");
    worktree_add(dir.path(), &path, "feature/x", None, true).unwrap();

    assert!(path.exists());
    assert!(repo
        .find_branch("feature/x", git2::BranchType::Local)
        .is_ok());
    let list = list_worktrees(dir.path()).unwrap();
    assert_eq!(list.len(), 2);
    assert!(linked(&list).iter().any(|w| w.branch == "feature/x"));
}

#[test]
fn add_checks_out_existing_branch() {
    let (dir, repo) = init();
    let head = repo.head().unwrap().peel_to_commit().unwrap();
    repo.branch("existing", &head, false).unwrap();
    let wt_root = TempDir::new().unwrap();
    let path = wt_root.path().join("existing-wt");
    worktree_add(dir.path(), &path, "existing", None, false).unwrap();
    assert!(path.exists());
}

#[test]
fn add_new_branch_from_an_older_commit() {
    // The graph's "Create worktree from this commit" passes the sha as
    // the base (#231): the new branch must start there, not at HEAD.
    let (dir, repo) = init();
    let first = repo.head().unwrap().peel_to_commit().unwrap();
    let sig = git2::Signature::now("T", "t@e.st").unwrap();
    let tree = first.tree().unwrap();
    repo.commit(Some("HEAD"), &sig, &sig, "second", &tree, &[&first])
        .unwrap();
    let wt_root = TempDir::new().unwrap();
    let path = wt_root.path().join("from-commit");
    let sha = first.id().to_string();
    worktree_add(dir.path(), &path, "from-commit", Some(&sha), true).unwrap();
    let tip = repo
        .find_branch("from-commit", git2::BranchType::Local)
        .unwrap()
        .get()
        .peel_to_commit()
        .unwrap();
    assert_eq!(tip.id(), first.id());
}

#[test]
fn dirty_flag_tracks_uncommitted_work() {
    let (dir, _repo) = init();
    let wt_root = TempDir::new().unwrap();
    let path = wt_root.path().join("dirty-wt");
    worktree_add(dir.path(), &path, "feature/d", None, true).unwrap();

    let clean = list_worktrees(dir.path()).unwrap();
    assert!(!linked(&clean)[0].dirty);

    std::fs::write(path.join("new.txt"), "uncommitted").unwrap();
    let dirty = list_worktrees(dir.path()).unwrap();
    assert!(linked(&dirty)[0].dirty);
}

#[test]
fn prune_removes_worktrees_with_missing_dir() {
    let (dir, _repo) = init();
    let wt_root = TempDir::new().unwrap();
    let path = wt_root.path().join("gone");
    worktree_add(dir.path(), &path, "feature/g", None, true).unwrap();
    // Delete the working dir behind git's back -> admin entry is now
    // prunable.
    std::fs::remove_dir_all(&path).unwrap();

    assert_eq!(worktree_prune(dir.path()).unwrap(), 1);
    assert_eq!(list_worktrees(dir.path()).unwrap().len(), 1);
}

#[test]
fn remove_refuses_a_locked_worktree() {
    let (dir, _repo) = init();
    let wt_root = TempDir::new().unwrap();
    let path = wt_root.path().join("locked-wt");
    worktree_add(dir.path(), &path, "feature/l", None, true).unwrap();
    std::fs::write(path.join("wip.txt"), "unsaved work").unwrap();
    worktree_lock(dir.path(), &path, Some("in review")).unwrap();

    let err = worktree_remove(dir.path(), &path).unwrap_err();
    let msg = format!("{err}");
    assert!(
        msg.contains("locked"),
        "expected a lock refusal, got: {msg}"
    );
    assert!(msg.contains("in review"), "the lock reason should surface");
    // The lock protected the work: directory and admin entry survive.
    assert!(path.join("wip.txt").exists(), "removed a locked worktree");
    assert_eq!(list_worktrees(dir.path()).unwrap().len(), 2);
}

#[test]
fn remove_deletes_an_unlocked_worktree() {
    let (dir, _repo) = init();
    let wt_root = TempDir::new().unwrap();
    let path = wt_root.path().join("doomed-wt");
    worktree_add(dir.path(), &path, "feature/x", None, true).unwrap();

    worktree_remove(dir.path(), &path).unwrap();
    assert!(!path.exists(), "working directory was not deleted");
    assert_eq!(list_worktrees(dir.path()).unwrap().len(), 1);
}

#[test]
fn is_path_dirty_defaults_to_dirty_when_uninspectable() {
    // A non-existent / non-repo path could be hiding work — assume dirty
    // so the remove dialog still warns.
    let missing = TempDir::new().unwrap();
    let not_a_repo = missing.path().join("not-a-repo");
    std::fs::create_dir_all(&not_a_repo).unwrap();
    std::fs::write(not_a_repo.join("stuff.txt"), "x").unwrap();
    assert!(is_path_dirty(not_a_repo.to_str().unwrap()));
    // An empty path is the one honest "clean".
    assert!(!is_path_dirty(""));
}
