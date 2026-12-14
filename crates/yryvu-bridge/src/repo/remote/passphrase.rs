// SPDX-License-Identifier: AGPL-3.0-or-later

//! Passphrase prompt for an encrypted on-disk SSH key (#508).
//!
//! Same round-trip as [`tofu`](super::tofu): the git2 credentials
//! callback runs in a `spawn_blocking` worker, so [`request`] emits an
//! `ssh-passphrase-prompt` event and blocks on a channel until the
//! `ssh_passphrase_resolve` command calls [`resolve`].
//!
//! The passphrase lives only in memory for the one operation that asked
//! for it: it is never logged, never persisted, and never echoed back to
//! the frontend. No answer (cancel, timeout, no UI) means the key is
//! skipped, so the operation falls through to the next credential.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::Emitter;

/// Event name the frontend listens on to raise the passphrase prompt.
pub const SSH_PASSPHRASE_PROMPT_EVENT: &str = "ssh-passphrase-prompt";

/// Same bound as the TOFU prompt: long enough to fetch a password
/// manager, short enough that a dismissed window can't pin the worker.
const PROMPT_TIMEOUT: Duration = Duration::from_secs(300);

static PENDING: LazyLock<Mutex<HashMap<u64, Sender<Option<String>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PassphrasePrompt {
    session_id: String,
    host: String,
    /// The key's file name (e.g. `id_ed25519`), not its full path.
    key_name: String,
    /// The previous passphrase for this key was wrong.
    retry: bool,
}

/// Ask the user for the passphrase of `key_name`, blocking until they
/// answer. `None` for any non-answer: cancel, timeout, or no UI.
pub fn request(host: &str, key_name: &str, retry: bool) -> Option<String> {
    if !super::tofu::prompts_allowed() {
        return None;
    }
    let app = super::tofu::app_handle()?;

    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel();
    pending().insert(id, tx);

    let emitted = app.emit(
        SSH_PASSPHRASE_PROMPT_EVENT,
        PassphrasePrompt {
            session_id: id.to_string(),
            host: host.to_string(),
            key_name: key_name.to_string(),
            retry,
        },
    );
    if emitted.is_err() {
        pending().remove(&id);
        return None;
    }

    let answer = rx.recv_timeout(PROMPT_TIMEOUT).ok().flatten();
    pending().remove(&id);
    answer.filter(|p| !p.is_empty())
}

/// Deliver the user's answer. `None` = cancelled. Unknown or stale ids
/// are ignored (the worker may have timed out).
pub fn resolve(session_id: &str, passphrase: Option<String>) {
    let Ok(id) = session_id.parse::<u64>() else {
        return;
    };
    if let Some(tx) = pending().remove(&id) {
        let _ = tx.send(passphrase);
    }
}

fn pending() -> std::sync::MutexGuard<'static, HashMap<u64, Sender<Option<String>>>> {
    // A poisoned registry only means another prompt panicked mid-insert;
    // the map itself is still usable.
    PENDING.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_unknown_session_is_a_noop() {
        resolve("999999", Some("x".into()));
        resolve("not-a-number", None);
    }

    #[test]
    fn request_without_app_handle_returns_none() {
        assert_eq!(request("github.com", "id_ed25519", false), None);
    }
}
