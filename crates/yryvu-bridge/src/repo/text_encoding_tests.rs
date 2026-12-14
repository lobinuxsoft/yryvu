// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tests for [`super::text_encoding`].

use std::path::Path;
use std::process::Command;

use encoding_rs::{UTF_8, WINDOWS_1252};
use tempfile::TempDir;

use super::file_content::{read_file_content, FileContentSource};
use super::staging::diff_unstaged;
use super::text_encoding::{
    decode, get_repo_encoding, repo_encoding, set_repo_encoding, ENCODINGS,
};

fn git(repo: &Path, args: &[&str]) {
    let status = Command::new("git")
        .args(args)
        .current_dir(repo)
        .status()
        .unwrap();
    assert!(status.success(), "git {args:?} failed");
}

/// A repo with `notes.txt` committed as Latin-1 "caf\xe9\n", then
/// changed in the working tree to "caf\xe9 cr\xe8me\n".
fn latin1_repo() -> TempDir {
    let dir = TempDir::new().unwrap();
    let repo = dir.path();
    git(repo, &["init", "-q"]);
    git(repo, &["config", "user.name", "T"]);
    git(repo, &["config", "user.email", "t@example.com"]);
    std::fs::write(repo.join("notes.txt"), b"caf\xe9\n").unwrap();
    git(repo, &["add", "notes.txt"]);
    git(repo, &["commit", "-q", "-m", "init"]);
    std::fs::write(repo.join("notes.txt"), b"caf\xe9 cr\xe8me\n").unwrap();
    dir
}

fn local_key(repo: &Path) -> Option<String> {
    let out = Command::new("git")
        .args(["config", "--local", "--get", "gui.encoding"])
        .current_dir(repo)
        .output()
        .unwrap();
    out.status
        .success()
        .then(|| String::from_utf8(out.stdout).unwrap().trim().to_string())
}

fn added_line(repo: &Path) -> String {
    let diff = diff_unstaged(repo, "notes.txt").unwrap();
    diff.hunks[0]
        .lines
        .iter()
        .find(|l| l.content.contains("cr"))
        .unwrap()
        .content
        .clone()
}

#[test]
fn utf8_decoding_is_unchanged() {
    assert_eq!(decode(UTF_8, "café".as_bytes()), "café");
    assert_eq!(decode(UTF_8, b"caf\xe9"), "caf\u{fffd}");
}

#[test]
fn windows_1252_decodes_latin1_bytes() {
    assert_eq!(decode(WINDOWS_1252, b"caf\xe9 \x80"), "café €");
}

#[test]
fn every_offered_name_resolves_to_itself() {
    for o in ENCODINGS {
        let enc = encoding_rs::Encoding::for_label(o.name.as_bytes()).unwrap();
        assert_eq!(enc.name(), o.name, "{} is not canonical", o.name);
    }
    assert_eq!(ENCODINGS[0].name, "UTF-8");
}

#[test]
fn default_is_utf8_and_set_round_trips() {
    let dir = latin1_repo();
    let repo = dir.path();
    assert_eq!(get_repo_encoding(repo).unwrap(), "UTF-8");

    // An alias is stored under its canonical name.
    set_repo_encoding(repo, "latin1").unwrap();
    assert_eq!(local_key(repo).as_deref(), Some("windows-1252"));
    assert_eq!(get_repo_encoding(repo).unwrap(), "windows-1252");

    // UTF-8 removes the key, twice in a row without an error.
    set_repo_encoding(repo, "UTF-8").unwrap();
    set_repo_encoding(repo, "UTF-8").unwrap();
    assert_eq!(local_key(repo), None);
}

#[test]
fn refuses_unoffered_encodings() {
    let dir = latin1_repo();
    let repo = dir.path();
    for bad in ["UTF-16LE", "replacement", "klingon", ""] {
        assert!(set_repo_encoding(repo, bad).is_err(), "{bad} was accepted");
    }
    assert_eq!(local_key(repo), None);
}

#[test]
fn an_unoffered_value_in_config_falls_back_to_utf8() {
    let dir = latin1_repo();
    git(dir.path(), &["config", "gui.encoding", "utf-16"]);
    let repo = git2::Repository::open(dir.path()).unwrap();
    assert_eq!(repo_encoding(&repo), UTF_8);
}

#[test]
fn diff_and_file_view_follow_the_repo_encoding() {
    let dir = latin1_repo();
    let repo = dir.path();
    assert_eq!(added_line(repo), "caf\u{fffd} cr\u{fffd}me");

    set_repo_encoding(repo, "windows-1252").unwrap();
    assert_eq!(added_line(repo), "café crème");
    let file = read_file_content(repo, "notes.txt", &FileContentSource::WorkingTree).unwrap();
    assert_eq!(file.content, "café crème\n");
}

#[test]
fn line_staging_still_writes_the_original_bytes() {
    let dir = latin1_repo();
    let repo = dir.path();
    set_repo_encoding(repo, "windows-1252").unwrap();
    super::staging::stage_hunks(repo, "notes.txt", &[0]).unwrap();
    let out = Command::new("git")
        .args(["show", ":notes.txt"])
        .current_dir(repo)
        .output()
        .unwrap();
    assert_eq!(out.stdout, b"caf\xe9 cr\xe8me\n");
}

#[test]
fn raw_text_round_trips_every_byte() {
    let all: Vec<u8> = (0..=255).collect();
    let text = super::text_encoding::bytes_as_chars(&all);
    assert_eq!(super::text_encoding::chars_as_bytes(&text).unwrap(), all);
    assert!(super::text_encoding::chars_as_bytes("€").is_err());
}

#[test]
fn hunk_staging_keeps_utf8_names_and_text() {
    let dir = TempDir::new().unwrap();
    let repo = dir.path();
    git(repo, &["init", "-q"]);
    git(repo, &["config", "user.name", "T"]);
    git(repo, &["config", "user.email", "t@example.com"]);
    git(repo, &["config", "core.quotepath", "false"]);
    std::fs::write(repo.join("señal.txt"), "ñandú\n").unwrap();
    git(repo, &["add", "señal.txt"]);
    git(repo, &["commit", "-q", "-m", "init"]);
    std::fs::write(repo.join("señal.txt"), "ñandú\nyacaré\n").unwrap();

    super::staging::stage_hunks(repo, "señal.txt", &[0]).unwrap();
    let out = Command::new("git")
        .args(["show", ":señal.txt"])
        .current_dir(repo)
        .output()
        .unwrap();
    assert_eq!(String::from_utf8(out.stdout).unwrap(), "ñandú\nyacaré\n");
}
