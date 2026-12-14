// SPDX-License-Identifier: AGPL-3.0-or-later

//! Signed annotated tags. libgit2 can't sign a tag, so the tag object
//! is built by hand in Git's own layout, signed with the repository's
//! signer (`gpg.format`, `user.signingkey`, the same path commits use),
//! and the signature appended after the message, as `git tag -s` does.
//!
//! Git signs an annotated tag when `tag.gpgSign` or
//! `tag.forceSignAnnotated` is true; Preferences > GPG > "Sign tags by
//! default" sets the latter in the global `.gitconfig`.

use crate::backend::BackendError;

use super::common::git2_err;

/// Whether Git would sign a new annotated tag in this repository.
pub(crate) fn signs_annotated_tags(repo: &git2::Repository) -> bool {
    let Ok(cfg) = repo.config() else {
        return false;
    };
    ["tag.gpgSign", "tag.forceSignAnnotated"]
        .iter()
        .any(|key| cfg.get_bool(key).unwrap_or(false))
}

/// `+0130` / `-0300`, the zone format of a tag's `tagger` line.
fn zone(offset_minutes: i32) -> String {
    let sign = if offset_minutes < 0 { '-' } else { '+' };
    let m = offset_minutes.unsigned_abs();
    format!("{sign}{:02}{:02}", m / 60, m % 60)
}

/// The unsigned tag object text, exactly as Git writes it.
pub(crate) fn tag_buffer(
    target: &git2::Object<'_>,
    name: &str,
    tagger: &git2::Signature<'_>,
    message: &str,
) -> String {
    let kind = target.kind().map(|k| k.str()).unwrap_or("commit");
    let when = tagger.when();
    let mut message = message.trim_end().to_string();
    message.push('\n');
    format!(
        "object {}\ntype {kind}\ntag {name}\ntagger {} <{}> {} {}\n\n{message}",
        target.id(),
        tagger.name().unwrap_or_default(),
        tagger.email().unwrap_or_default(),
        when.seconds(),
        zone(when.offset_minutes()),
    )
}

/// Write a signed annotated tag `name` at `target` and point
/// `refs/tags/<name>` at it. `force` replaces an existing ref.
pub(crate) fn create_signed_tag(
    repo: &git2::Repository,
    name: &str,
    target: &git2::Object<'_>,
    tagger: &git2::Signature<'_>,
    message: &str,
    force: bool,
) -> Result<git2::Oid, BackendError> {
    let mut buf = tag_buffer(target, name, tagger, message);
    let signature = super::staging::sign_bytes(repo, buf.as_bytes())?;
    buf.push_str(&signature);
    if !buf.ends_with('\n') {
        buf.push('\n');
    }
    let odb = repo.odb().map_err(git2_err)?;
    let oid = odb
        .write(git2::ObjectType::Tag, buf.as_bytes())
        .map_err(git2_err)?;
    repo.reference(
        &format!("refs/tags/{name}"),
        oid,
        force,
        &format!("tag: signed {name}"),
    )
    .map_err(git2_err)?;
    Ok(oid)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    #[test]
    fn zone_matches_git() {
        assert_eq!(zone(0), "+0000");
        assert_eq!(zone(-180), "-0300");
        assert_eq!(zone(330), "+0530");
    }

    #[test]
    fn signing_follows_tag_config() {
        let dir = tempfile::tempdir().unwrap();
        let repo = git2::Repository::init(dir.path()).unwrap();
        assert!(!signs_annotated_tags(&repo));
        repo.config()
            .unwrap()
            .set_bool("tag.forceSignAnnotated", true)
            .unwrap();
        assert!(signs_annotated_tags(&repo));
    }

    #[test]
    fn unsigned_buffer_matches_a_git_written_tag() {
        let dir = tempfile::tempdir().unwrap();
        let repo = git2::Repository::init(dir.path()).unwrap();
        let sig = git2::Signature::new("T", "t@t", &git2::Time::new(1_700_000_000, -180)).unwrap();
        let tree = repo.treebuilder(None).unwrap().write().unwrap();
        let tree = repo.find_tree(tree).unwrap();
        let commit = repo.commit(None, &sig, &sig, "c", &tree, &[]).unwrap();
        let target = repo.find_object(commit, None).unwrap();
        // `git tag -m` ends the message with a newline; libgit2 writes the
        // message as given, so hand it the same text Git would store.
        let oid = repo
            .tag("v1", &target, &sig, "release one\n", false)
            .unwrap();
        let odb = repo.odb().unwrap();
        let raw = odb.read(oid).unwrap();
        let ours = tag_buffer(&target, "v1", &sig, "release one");
        assert_eq!(std::str::from_utf8(raw.data()).unwrap(), ours);
    }

    fn ssh_keygen(dir: &std::path::Path) -> Option<std::path::PathBuf> {
        let key = dir.join("id_ed25519");
        let ok = Command::new("ssh-keygen")
            .args(["-t", "ed25519", "-N", "", "-C", "t", "-f"])
            .arg(&key)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .ok()?
            .success();
        ok.then_some(key)
    }

    #[test]
    fn ssh_signed_tag_verifies_with_git() {
        let dir = tempfile::tempdir().unwrap();
        let repo = git2::Repository::init(dir.path()).unwrap();
        let Some(key) = ssh_keygen(dir.path()) else {
            eprintln!("ssh-keygen not available; skipping");
            return;
        };
        let pubkey = std::fs::read_to_string(key.with_extension("pub")).unwrap();
        let allowed = dir.path().join("allowed_signers");
        std::fs::write(&allowed, format!("t@t {pubkey}")).unwrap();
        {
            let mut cfg = repo.config().unwrap();
            cfg.set_str("user.name", "T").unwrap();
            cfg.set_str("user.email", "t@t").unwrap();
            cfg.set_str("gpg.format", "ssh").unwrap();
            cfg.set_str("user.signingkey", key.to_str().unwrap())
                .unwrap();
            cfg.set_str("gpg.ssh.allowedSignersFile", allowed.to_str().unwrap())
                .unwrap();
        }
        let sig = repo.signature().unwrap();
        let tree = repo.treebuilder(None).unwrap().write().unwrap();
        let tree = repo.find_tree(tree).unwrap();
        let commit = repo
            .commit(Some("HEAD"), &sig, &sig, "c", &tree, &[])
            .unwrap();
        let target = repo.find_object(commit, None).unwrap();
        create_signed_tag(&repo, "v1", &target, &sig, "release one", false).unwrap();

        let status = Command::new("git")
            .args(["tag", "-v", "v1"])
            .current_dir(dir.path())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert!(status.success(), "git tag -v failed");
        let msg = Command::new("git")
            .args(["tag", "-l", "--format=%(contents:subject)", "v1"])
            .current_dir(dir.path())
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&msg.stdout).trim(), "release one");
    }
}
