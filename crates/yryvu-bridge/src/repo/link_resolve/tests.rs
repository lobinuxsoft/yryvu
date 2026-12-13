// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
use crate::repo::deep_link::{build_link, parse_link};

const URL: &str = "git@github.com:acme/r.git";

/// Repo with one root commit on `main` and `origin` → `URL`.
fn repo_with_root() -> (tempfile::TempDir, git2::Oid) {
    let dir = tempfile::tempdir().unwrap();
    let mut opts = git2::RepositoryInitOptions::new();
    opts.initial_head("main");
    let repo = git2::Repository::init_opts(dir.path(), &opts).unwrap();
    repo.remote("origin", URL).unwrap();
    let sig = git2::Signature::now("t", "t@t").unwrap();
    let tree = repo
        .find_tree(repo.index().unwrap().write_tree().unwrap())
        .unwrap();
    let root = repo
        .commit(Some("HEAD"), &sig, &sig, "root", &tree, &[])
        .unwrap();
    (dir, root)
}

fn link_for(dir: &Path, target: LinkTarget) -> RepoLink {
    parse_link(&build_link(dir, target).unwrap()).unwrap()
}

#[test]
fn sorts_candidates_into_buckets() {
    let (good, _) = repo_with_root();
    let link = link_for(good.path(), LinkTarget::Remote);

    // Same history, link's remote missing (a local clone whose only
    // remote points at the source folder).
    let no_remote = tempfile::tempdir().unwrap();
    git2::Repository::clone(good.path().to_str().unwrap(), no_remote.path()).unwrap();
    let unrelated = tempfile::tempdir().unwrap();
    git2::Repository::init(unrelated.path()).unwrap();
    let gone = unrelated.path().join("deleted-repo");

    let res = resolve(
        &[
            good.path().into(),
            no_remote.path().into(),
            unrelated.path().into(),
            gone.clone(),
        ],
        &link,
    );
    assert_eq!(res.matches, vec![good.path().to_path_buf()]);
    assert_eq!(res.missing_remote, vec![no_remote.path().to_path_buf()]);
    assert_eq!(res.gone, vec![gone]);
}

#[test]
fn target_sha_finds_branches_tags_and_commits() {
    let (dir, root) = repo_with_root();
    let repo = git2::Repository::open(dir.path()).unwrap();
    let commit = repo.find_commit(root).unwrap();
    repo.tag_lightweight("v1", commit.as_object(), false)
        .unwrap();
    repo.reference("refs/remotes/origin/feat", root, false, "test")
        .unwrap();
    let sha = Some(root.to_string());
    let p = dir.path();

    assert_eq!(
        target_sha(p, &LinkTarget::Branch("main".into())).unwrap(),
        sha
    );
    assert_eq!(
        target_sha(p, &LinkTarget::Branch("feat".into())).unwrap(),
        sha
    );
    assert_eq!(target_sha(p, &LinkTarget::Tag("v1".into())).unwrap(), sha);
    assert_eq!(
        target_sha(p, &LinkTarget::Commit(root.to_string())).unwrap(),
        sha
    );
    assert_eq!(target_sha(p, &LinkTarget::Remote).unwrap(), None);
}

#[test]
fn target_sha_is_none_when_missing() {
    let (dir, _) = repo_with_root();
    let p = dir.path();
    assert_eq!(
        target_sha(p, &LinkTarget::Branch("nope".into())).unwrap(),
        None
    );
    assert_eq!(
        target_sha(p, &LinkTarget::Tag("nope".into())).unwrap(),
        None
    );
    let missing = "0123456789abcdef0123456789abcdef01234567";
    assert_eq!(
        target_sha(p, &LinkTarget::Commit(missing.into())).unwrap(),
        None
    );
}

#[test]
fn suggests_a_free_remote_name() {
    let (dir, _) = repo_with_root();
    // `origin` is taken → the URL's owner.
    assert_eq!(
        suggest_remote_name(dir.path(), "https://github.com/acme/r").unwrap(),
        "acme"
    );
    let repo = git2::Repository::open(dir.path()).unwrap();
    repo.remote("acme", "https://github.com/acme/r").unwrap();
    assert_eq!(
        suggest_remote_name(dir.path(), "https://github.com/acme/r").unwrap(),
        "upstream"
    );
    repo.remote("upstream", "https://x/y").unwrap();
    assert_eq!(
        suggest_remote_name(dir.path(), "https://github.com/acme/r").unwrap(),
        "upstream2"
    );
    repo.remote_delete("origin").unwrap();
    assert_eq!(suggest_remote_name(dir.path(), URL).unwrap(), "origin");
}
