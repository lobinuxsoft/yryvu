// SPDX-License-Identifier: AGPL-3.0-or-later

//! SSH credential resolution for the git2 credentials callback (#508).
//!
//! Order mirrors OpenSSH: the agent first (it never exposes key material
//! and already handles passphrases), then on-disk keys — the host's
//! `IdentityFile` entries from `~/.ssh/config`, then the default names.
//!
//! libgit2 calls the credentials callback again after every rejected
//! attempt. A `Cred` object is created without touching the network, so
//! handing back "the agent" every time would loop on an agent that lacks
//! the right key and never reach the on-disk keys. [`SshAttempts`]
//! offers each source once per operation.
//!
//! An encrypted on-disk key prompts for its passphrase
//! ([`passphrase`](super::passphrase)). OpenSSH-format keys are checked
//! locally so a typo re-prompts instead of failing the whole operation.

use std::path::{Path, PathBuf};

use super::credentials::ssh_host_from_url;
use super::passphrase;
use super::ssh_config;

/// Wrong-passphrase retries per key before it is skipped.
const MAX_PASSPHRASE_TRIES: usize = 3;

/// Per-operation record of which SSH sources were already offered.
pub(super) struct SshAttempts {
    agent_tried: bool,
    keys_tried: Vec<PathBuf>,
    /// Captured once so a whole operation sees one environment.
    agent_available: bool,
    home: Option<PathBuf>,
}

impl SshAttempts {
    pub fn from_env() -> Self {
        Self {
            agent_tried: false,
            keys_tried: Vec::new(),
            agent_available: agent_available(),
            home: std::env::var_os("HOME").map(PathBuf::from),
        }
    }

    /// The next untried SSH credential, or `None` when every source has
    /// been offered.
    pub fn next_cred(&mut self, url: &str, username_from_url: Option<&str>) -> Option<git2::Cred> {
        let user = username_from_url.unwrap_or("git");

        if !self.agent_tried {
            self.agent_tried = true;
            if self.agent_available {
                if let Ok(cred) = git2::Cred::ssh_key_from_agent(user) {
                    return Some(cred);
                }
            }
        }

        let host = ssh_host_from_url(url).unwrap_or_default();
        for key in candidate_key_paths(url, self.home.as_deref()) {
            if self.keys_tried.contains(&key) || !key.exists() {
                continue;
            }
            self.keys_tried.push(key.clone());
            let Some(pass) = unlock(&key, &host) else {
                continue;
            };
            // Hand libgit2 the matching `.pub` when it's on disk; libssh2
            // can derive it otherwise, so its absence isn't fatal.
            let pubkey = key.with_extension("pub");
            let pubkey = pubkey.exists().then_some(pubkey);
            if let Ok(cred) = git2::Cred::ssh_key(user, pubkey.as_deref(), &key, pass.as_deref()) {
                return Some(cred);
            }
        }
        None
    }
}

/// Whether an agent can be reached. On Unix that needs `SSH_AUTH_SOCK`;
/// Windows agents (OpenSSH service, Pageant) use a named pipe libssh2
/// finds itself.
fn agent_available() -> bool {
    if cfg!(unix) {
        std::env::var_os("SSH_AUTH_SOCK").is_some_and(|s| !s.is_empty())
    } else {
        true
    }
}

/// How a private key file is protected.
#[derive(Debug)]
enum KeyLock {
    Plain,
    /// OpenSSH format; the parsed key lets us check a passphrase locally.
    OpenSsh(Box<ssh_key::PrivateKey>),
    /// Legacy PEM (`Proc-Type: 4,ENCRYPTED` / PKCS#8). Can't be checked
    /// here, so libssh2 is the judge.
    LegacyPem,
}

fn key_lock(text: &str) -> KeyLock {
    if text.contains("BEGIN OPENSSH PRIVATE KEY") {
        return match ssh_key::PrivateKey::from_openssh(text) {
            Ok(k) if k.is_encrypted() => KeyLock::OpenSsh(Box::new(k)),
            _ => KeyLock::Plain,
        };
    }
    if text.contains("Proc-Type: 4,ENCRYPTED") || text.contains("BEGIN ENCRYPTED PRIVATE KEY") {
        return KeyLock::LegacyPem;
    }
    KeyLock::Plain
}

/// `Some(None)` = unencrypted key, `Some(Some(pass))` = unlocked,
/// `None` = encrypted and the user didn't unlock it (skip the key).
fn unlock(key: &Path, host: &str) -> Option<Option<String>> {
    let text = std::fs::read_to_string(key).ok()?;
    let name = key
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    match key_lock(&text) {
        KeyLock::Plain => Some(None),
        KeyLock::LegacyPem => passphrase::request(host, &name, false).map(Some),
        KeyLock::OpenSsh(k) => {
            for attempt in 0..MAX_PASSPHRASE_TRIES {
                let pass = passphrase::request(host, &name, attempt > 0)?;
                if k.decrypt(pass.as_bytes()).is_ok() {
                    return Some(Some(pass));
                }
            }
            None
        }
    }
}

/// On-disk private keys to try, in order: the host's `IdentityFile`
/// entries from `~/.ssh/config`, then OpenSSH's default key names. Never
/// logged — key paths are user-identifying and some deployments treat
/// them as secret-adjacent.
fn candidate_key_paths(url: &str, home: Option<&Path>) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Some(host) = ssh_host_from_url(url) {
        paths.extend(ssh_config::resolve_host(&host).identity_files);
    }

    if let Some(home) = home {
        let ssh = home.join(".ssh");
        // OpenSSH's default identity order (modern algorithms first).
        for name in ["id_ed25519", "id_ecdsa", "id_rsa"] {
            let p = ssh.join(name);
            if !paths.contains(&p) {
                paths.push(p);
            }
        }
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keygen(dir: &Path, passphrase: &str) -> Option<String> {
        let key = dir.join("id_test");
        let ok = std::process::Command::new("ssh-keygen")
            .args(["-q", "-t", "ed25519", "-N", passphrase, "-C", "t", "-f"])
            .arg(&key)
            .status()
            .ok()?
            .success();
        ok.then(|| std::fs::read_to_string(&key).unwrap())
    }

    #[test]
    fn unencrypted_openssh_key_is_plain() {
        let dir = tempfile::TempDir::new().unwrap();
        let Some(text) = keygen(dir.path(), "") else {
            return; // ssh-keygen unavailable on this runner
        };
        assert!(matches!(key_lock(&text), KeyLock::Plain));
    }

    #[test]
    fn encrypted_openssh_key_is_detected_and_checkable() {
        let dir = tempfile::TempDir::new().unwrap();
        let Some(text) = keygen(dir.path(), "hunter22") else {
            return;
        };
        let KeyLock::OpenSsh(k) = key_lock(&text) else {
            panic!("expected an encrypted OpenSSH key");
        };
        assert!(k.decrypt(b"wrong").is_err());
        assert!(k.decrypt(b"hunter22").is_ok());
    }

    #[test]
    fn legacy_encrypted_pem_is_detected() {
        let pem = "-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n\
                   DEK-Info: AES-128-CBC,00\n\nAAAA\n-----END RSA PRIVATE KEY-----\n";
        assert!(matches!(key_lock(pem), KeyLock::LegacyPem));
        let pkcs8 =
            "-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----\n";
        assert!(matches!(key_lock(pkcs8), KeyLock::LegacyPem));
    }

    #[test]
    fn unreadable_text_is_plain() {
        assert!(matches!(key_lock("garbage"), KeyLock::Plain));
    }

    #[test]
    fn encrypted_key_without_ui_is_skipped_not_hung() {
        // No app handle in the test binary: the prompt can't be shown,
        // so the key must be skipped rather than blocking.
        let dir = tempfile::TempDir::new().unwrap();
        if keygen(dir.path(), "hunter22").is_none() {
            return;
        }
        assert_eq!(unlock(&dir.path().join("id_test"), "example.com"), None);
    }

    #[test]
    fn each_source_is_offered_once() {
        // No agent and an empty HOME: nothing to offer, and asking again
        // must not loop back to anything.
        let tmp = tempfile::TempDir::new().unwrap();
        let mut attempts = SshAttempts {
            agent_tried: false,
            keys_tried: Vec::new(),
            agent_available: false,
            home: Some(tmp.path().to_path_buf()),
        };
        let url = "git@unknown-host.invalid:u/r.git";
        assert!(attempts.next_cred(url, None).is_none());
        assert!(attempts.next_cred(url, None).is_none());
    }

    #[test]
    fn on_disk_key_offered_after_agent_then_never_again() {
        let tmp = tempfile::TempDir::new().unwrap();
        let ssh = tmp.path().join(".ssh");
        std::fs::create_dir(&ssh).unwrap();
        let ok = std::process::Command::new("ssh-keygen")
            .args(["-q", "-t", "ed25519", "-N", "", "-C", "t", "-f"])
            .arg(ssh.join("id_ed25519"))
            .status()
            .is_ok_and(|s| s.success());
        if !ok {
            return;
        }
        let mut attempts = SshAttempts {
            agent_tried: false,
            keys_tried: Vec::new(),
            agent_available: false,
            home: Some(tmp.path().to_path_buf()),
        };
        let url = "git@unknown-host.invalid:u/r.git";
        assert!(attempts.next_cred(url, None).is_some());
        assert!(attempts.next_cred(url, None).is_none());
    }

    #[test]
    fn default_key_names_are_offered_in_modern_first_order() {
        let home = Path::new("/nonexistent-yryvu-home");
        let paths = candidate_key_paths("git@unknown-host.invalid:u/r.git", Some(home));
        let names: Vec<_> = paths
            .iter()
            .filter_map(|p| p.file_name().and_then(|n| n.to_str()))
            .collect();
        assert_eq!(names, vec!["id_ed25519", "id_ecdsa", "id_rsa"]);
    }
}
