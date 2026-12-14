// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tests for [`super::lfs_object`]. The ones that move objects need the
//! `git-lfs` binary; without it they return early.

use std::path::{Path, PathBuf};
use std::process::Command;

use tempfile::TempDir;

use super::file_bytes::read_file_bytes;
use super::file_content::{read_file_content, FileContentSource};
use super::lfs::{lfs_install, lfs_run, lfs_track, lfs_version, LfsAction};
use super::lfs_object::{lfs_download, lfs_tracked_paths, parse_pointer, Pointer};
use super::staging::{stage_files, working_tree_status};

const POINTER: &str = "version https://git-lfs.github.com/spec/v1";
const CONTENT: &str = "real LFS content\n";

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

#[test]
fn parses_pointers_only() {
    let oid = "a".repeat(64);
    let text = format!("{POINTER}\noid sha256:{oid}\nsize 1234\n");
    assert_eq!(
        parse_pointer(text.as_bytes()),
        Some(Pointer { oid, size: 1234 })
    );
    assert_eq!(parse_pointer(b"plain text\n"), None);
    let short = format!("{POINTER}\noid sha256:abc\nsize 1\n");
    assert_eq!(parse_pointer(short.as_bytes()), None);
    let no_size = format!("{POINTER}\noid sha256:{}\n", "b".repeat(64));
    assert_eq!(parse_pointer(no_size.as_bytes()), None);
}

/// A repo tracking `*.bin`, with `a.bin` committed and its object pushed
/// to a bare `origin`, plus a clone of it made without downloading LFS
/// files (so `a.bin` is a pointer there). `None` without git-lfs.
struct Setup {
    _work: TempDir,
    _remote: TempDir,
    _clone: TempDir,
    clone: PathBuf,
}

fn setup() -> Option<Setup> {
    lfs_version()?;
    let work = TempDir::new().unwrap();
    let r = work.path();
    git(r, &["init", "-q", "-b", "main"]);
    git(r, &["config", "user.name", "T"]);
    git(r, &["config", "user.email", "t@example.com"]);
    lfs_install(r).unwrap();
    lfs_track(r, "*.bin").unwrap();
    std::fs::write(r.join("a.bin"), CONTENT).unwrap();
    stage_files(r, &[".gitattributes".into(), "a.bin".into()]).unwrap();
    git(r, &["commit", "-q", "-m", "bin"]);
    let remote = TempDir::new().unwrap();
    git(remote.path(), &["init", "-q", "--bare", "-b", "main"]);
    let url = remote.path().to_str().unwrap();
    git(r, &["remote", "add", "origin", url]);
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
    lfs_run(r, LfsAction::Push).unwrap();

    let holder = TempDir::new().unwrap();
    let clone = holder.path().join("c");
    let out = Command::new("git")
        .args(["clone", "-q", url, clone.to_str().unwrap()])
        .env("GIT_LFS_SKIP_SMUDGE", "1")
        .output()
        .unwrap();
    assert!(out.status.success());
    assert!(std::fs::read_to_string(clone.join("a.bin"))
        .unwrap()
        .starts_with(POINTER));
    Some(Setup {
        _work: work,
        _remote: remote,
        _clone: holder,
        clone,
    })
}

fn head(repo: &Path) -> String {
    git(repo, &["rev-parse", "HEAD"]).trim().to_string()
}

#[test]
fn download_shows_a_commits_content() {
    let Some(s) = setup() else { return };
    let c = &s.clone;
    let commit = FileContentSource::Commit { sha: head(c) };

    let before = read_file_content(c, "a.bin", &commit).unwrap();
    assert!(before.content.starts_with(POINTER));
    let pointer_bytes = read_file_bytes(c, "a.bin", &commit).unwrap();
    assert_eq!(pointer_bytes.lfs_pointer_size, Some(CONTENT.len() as u64));

    lfs_download(c, "a.bin", &commit).unwrap();
    let after = read_file_content(c, "a.bin", &commit).unwrap();
    assert_eq!(after.content, CONTENT);
    let staged = read_file_content(c, "a.bin", &FileContentSource::Index).unwrap();
    assert_eq!(staged.content, CONTENT);
    let bytes = read_file_bytes(c, "a.bin", &commit).unwrap();
    assert_eq!(bytes.size, CONTENT.len() as u64);
    assert_eq!(bytes.lfs_pointer_size, None);

    // Downloading into the cache leaves the working tree file alone.
    assert!(std::fs::read_to_string(c.join("a.bin"))
        .unwrap()
        .starts_with(POINTER));
}

#[test]
fn download_replaces_the_working_tree_pointer() {
    let Some(s) = setup() else { return };
    let c = &s.clone;
    let wt = FileContentSource::WorkingTree;
    assert!(read_file_content(c, "a.bin", &wt)
        .unwrap()
        .content
        .starts_with(POINTER));

    lfs_download(c, "a.bin", &wt).unwrap();
    assert_eq!(std::fs::read_to_string(c.join("a.bin")).unwrap(), CONTENT);
    let status = working_tree_status(c).unwrap();
    assert!(status.unstaged.is_empty(), "{:?}", status.unstaged);
}

#[test]
fn download_refuses_ordinary_files() {
    let Some(s) = setup() else { return };
    let e = lfs_download(&s.clone, ".gitattributes", &FileContentSource::WorkingTree).unwrap_err();
    assert!(e.to_string().contains("isn't a Git LFS pointer"), "{e}");
}

#[test]
fn tracked_paths_follow_gitattributes() {
    let dir = TempDir::new().unwrap();
    let r = dir.path();
    git(r, &["init", "-q"]);
    std::fs::write(
        r.join(".gitattributes"),
        "*.psd filter=lfs diff=lfs merge=lfs -text\nassets/** filter=lfs\n",
    )
    .unwrap();
    let paths: Vec<String> = ["art.psd", "notes.txt", "assets/x/y.png", "src/a.rs"]
        .iter()
        .map(|p| p.to_string())
        .collect();
    assert_eq!(
        lfs_tracked_paths(r, &paths).unwrap(),
        vec!["art.psd".to_string(), "assets/x/y.png".to_string()]
    );
}
