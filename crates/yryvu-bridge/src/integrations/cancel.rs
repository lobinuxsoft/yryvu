// SPDX-License-Identifier: AGPL-3.0-or-later

//! Cancel switch for provider requests in flight.
//!
//! A server that never answers is never timed out on the user's behalf:
//! the request waits, and the user decides. The frontend tags each
//! provider call with an `op_id`, shows a Cancel button when the call is
//! slow, and [`cancel`] ends it. Ending it drops the request future, which
//! closes the connection.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};

use tokio::sync::oneshot;

/// Error text a cancelled request returns. The frontend matches on it to
/// stay quiet instead of showing an error the user caused on purpose.
pub const CANCELLED: &str = "Request cancelled.";

static PENDING: LazyLock<Mutex<HashMap<String, oneshot::Sender<()>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn pending() -> MutexGuard<'static, HashMap<String, oneshot::Sender<()>>> {
    PENDING.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Removes the op's switch when the request ends, however it ends.
struct Unregister(String);

impl Drop for Unregister {
    fn drop(&mut self) {
        pending().remove(&self.0);
    }
}

/// Run `fut`, ending it early with [`CANCELLED`] if [`cancel`] is called
/// with the same `op_id`. Without an id it simply runs to completion.
pub async fn cancellable<T, F>(op_id: Option<String>, fut: F) -> Result<T, String>
where
    F: Future<Output = Result<T, String>>,
{
    let Some(id) = op_id else {
        return fut.await;
    };
    let (tx, rx) = oneshot::channel();
    pending().insert(id.clone(), tx);
    let _unregister = Unregister(id);
    tokio::select! {
        result = fut => result,
        Ok(()) = rx => Err(CANCELLED.to_string()),
    }
}

/// Cancel the request tagged `op_id`. Returns false when it already ended.
pub fn cancel(op_id: &str) -> bool {
    match pending().remove(op_id) {
        Some(tx) => tx.send(()).is_ok(),
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_ends_a_request_that_never_answers() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let result: Result<(), String> = rt.block_on(async {
            let id = "never-answers".to_string();
            let waiting = cancellable(Some(id.clone()), std::future::pending());
            tokio::pin!(waiting);
            // Let the request register before cancelling it.
            tokio::select! {
                biased;
                r = &mut waiting => return r,
                () = std::future::ready(()) => {}
            }
            assert!(cancel(&id));
            waiting.await
        });
        assert_eq!(result, Err(CANCELLED.to_string()));
    }

    #[test]
    fn finished_request_unregisters_and_cancel_is_a_noop() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let result = rt.block_on(cancellable(Some("done".to_string()), async {
            Ok::<_, String>(7)
        }));
        assert_eq!(result, Ok(7));
        assert!(!cancel("done"));
    }

    #[test]
    fn without_an_id_the_request_just_runs() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let result = rt.block_on(cancellable(None, async { Ok::<_, String>("ok") }));
        assert_eq!(result, Ok("ok"));
    }
}
