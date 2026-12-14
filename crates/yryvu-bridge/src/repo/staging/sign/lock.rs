// SPDX-License-Identifier: AGPL-3.0-or-later

//! Stale keyring-lock detection for `gpg` signing failures (#517).
//!
//! When a dead process leaves `~/.gnupg/public-keys.d/pubring.db.lock`
//! behind, `gpg` waits on it and gives up with "keydb_search failed:
//! connection timed out". The raw string hides the one-command fix, so
//! we recognise that shape and turn it into a typed, actionable error.
//! We never touch `~/.gnupg` ourselves: it is the user's keyring.

/// Who holds the keyring lock, as far as we can tell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LockOwner {
    /// The PID named in gpg's message is no longer running.
    Dead(u32),
    /// The PID is still running, so another gpg may legitimately be busy.
    Alive(u32),
    /// gpg named a PID but this platform can't tell whether it runs.
    Unknown(u32),
    /// gpg didn't name a PID.
    Unnamed,
}

/// Recognise a signing failure caused by a held keyring lock. Requires
/// both the lock wait *and* a timeout, so a lock that was waited on and
/// then released (signing later failing for another reason) isn't
/// misreported.
pub fn detect(stderr: &str) -> Option<LockOwner> {
    if !stderr.contains("waiting for lock") {
        return None;
    }
    let timed_out = stderr.contains("keydb_search failed") || stderr.contains("timed out");
    if !timed_out {
        return None;
    }
    Some(match holder_pid(stderr) {
        Some(pid) => match pid_alive(pid) {
            Some(false) => LockOwner::Dead(pid),
            Some(true) => LockOwner::Alive(pid),
            None => LockOwner::Unknown(pid),
        },
        None => LockOwner::Unnamed,
    })
}

/// Parse `<pid>` out of gpg's `waiting for lock (held by <pid>)`.
fn holder_pid(stderr: &str) -> Option<u32> {
    let rest = stderr.split("held by ").nth(1)?;
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

#[cfg(target_os = "linux")]
fn pid_alive(pid: u32) -> Option<bool> {
    Some(std::path::Path::new(&format!("/proc/{pid}")).exists())
}

#[cfg(not(target_os = "linux"))]
fn pid_alive(_pid: u32) -> Option<bool> {
    None
}

/// The user-facing message for a detected lock.
pub fn message(owner: LockOwner) -> String {
    const REMEDY: &str = "Restart the gpg agent (`gpgconf --kill all`) or remove the stale \
                          `.lock` file in your GnuPG folder (usually \
                          `~/.gnupg/public-keys.d/pubring.db.lock`), then retry the commit.";
    match owner {
        LockOwner::Dead(pid) => format!(
            "the GPG keyring is locked by a process that is no longer running (PID {pid}). {REMEDY}"
        ),
        LockOwner::Alive(pid) => format!(
            "the GPG keyring is locked by a running process (PID {pid}). Wait for it to finish, \
             or if it is stuck: {REMEDY}"
        ),
        LockOwner::Unknown(pid) => format!(
            "the GPG keyring is locked (held by PID {pid}). If that process is no longer \
             running: {REMEDY}"
        ),
        LockOwner::Unnamed => format!("the GPG keyring is locked. {REMEDY}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Captured from the real failure reported in #517.
    const STALE: &str = "gpg: Note: database_open 134217901 waiting for lock (held by 64720) ...\n\
                         gpg: keydb_search failed: connection timed out\n\
                         gpg: signing failed: connection timed out";

    #[test]
    fn parses_holder_pid() {
        assert_eq!(holder_pid(STALE), Some(64720));
        assert_eq!(holder_pid("waiting for lock (held by ) x"), None);
    }

    #[test]
    fn ignores_unrelated_failures() {
        assert_eq!(detect("gpg: signing failed: No secret key"), None);
        assert_eq!(detect("gpg: signing failed: connection timed out"), None);
    }

    #[test]
    fn lock_wait_without_timeout_is_not_reported() {
        let s = "gpg: Note: database_open 1 waiting for lock (held by 64720) ...\n\
                 gpg: signing failed: Bad passphrase";
        assert_eq!(detect(s), None);
    }

    #[test]
    fn detects_stale_lock() {
        assert!(detect(STALE).is_some());
    }

    #[test]
    fn unnamed_holder_still_detected() {
        let s = "gpg: waiting for lock ...\ngpg: keydb_search failed: connection timed out";
        assert_eq!(detect(s), Some(LockOwner::Unnamed));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn live_pid_is_not_called_dead() {
        let me = std::process::id();
        let s = format!(
            "gpg: waiting for lock (held by {me}) ...\ngpg: keydb_search failed: connection timed out"
        );
        assert_eq!(detect(&s), Some(LockOwner::Alive(me)));
    }

    #[test]
    fn message_names_the_remedy() {
        for owner in [
            LockOwner::Dead(1),
            LockOwner::Alive(1),
            LockOwner::Unknown(1),
            LockOwner::Unnamed,
        ] {
            assert!(message(owner).contains("gpgconf --kill all"));
        }
        assert!(message(LockOwner::Dead(7)).contains("no longer running (PID 7)"));
    }
}
