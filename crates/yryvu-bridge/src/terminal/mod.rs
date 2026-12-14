// SPDX-License-Identifier: AGPL-3.0-or-later

//! Embedded terminal sessions (#25). Each session is one shell running in
//! a pseudo-terminal: `openpty` on Linux and macOS, ConPTY on Windows,
//! both through `portable-pty`. Output streams to the caller's sink as
//! UTF-8 text; input, resize and kill go through [`TerminalSessions`].

mod shell;
mod utf8;

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;

pub use shell::{program_exists, resolve_shell, Os, ShellSpec};
pub use utf8::Utf8Stream;

/// What a session reports back to the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TerminalEvent {
    /// Output from the shell, already decoded.
    Data { data: String },
    /// The shell ended. `code` is missing when it could not be read.
    Exit { code: Option<u32> },
}

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

type SessionMap = Arc<Mutex<HashMap<u32, Session>>>;

/// How long the exit waiter lets the reader drain after the shell ends.
/// A background job that keeps the PTY open must not hold the exit back.
const DRAIN_GRACE: Duration = Duration::from_millis(500);

/// All live sessions. Held in Tauri state; one per app.
#[derive(Default)]
pub struct TerminalSessions {
    next_id: AtomicU32,
    sessions: SessionMap,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl TerminalSessions {
    /// Start `shell` in `cwd` at `cols`×`rows`. Output and the final exit
    /// go to `sink` from background threads. Returns the session id.
    pub fn spawn<F>(
        &self,
        cwd: &Path,
        shell: &ShellSpec,
        cols: u16,
        rows: u16,
        sink: F,
    ) -> Result<u32, String>
    where
        F: Fn(TerminalEvent) + Send + Sync + 'static,
    {
        let pair = native_pty_system()
            .openpty(size(cols, rows))
            .map_err(|e| format!("could not open a terminal: {e}"))?;

        let mut cmd = CommandBuilder::new(&shell.program);
        cmd.args(&shell.args);
        cmd.cwd(cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        cmd.env("TERM_PROGRAM", "Yryvu");

        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("could not start `{}`: {e}", shell.program))?;
        // The child owns its end now; keeping ours open would stop the
        // reader from ever seeing end-of-file on Unix.
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        let killer = child.clone_killer();

        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        lock(&self.sessions).insert(
            id,
            Session {
                master: pair.master,
                writer: Arc::new(Mutex::new(writer)),
                killer,
            },
        );

        let sink = Arc::new(sink);
        let (drained_tx, drained_rx) = mpsc::channel::<()>();
        let out = Arc::clone(&sink);
        std::thread::spawn(move || {
            let mut decoder = Utf8Stream::default();
            let mut buf = [0u8; 8192];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let text = decoder.push(&buf[..n]);
                        if !text.is_empty() {
                            out(TerminalEvent::Data { data: text });
                        }
                    }
                }
            }
            let tail = decoder.finish();
            if !tail.is_empty() {
                out(TerminalEvent::Data { data: tail });
            }
            let _ = drained_tx.send(());
        });

        let sessions = Arc::clone(&self.sessions);
        std::thread::spawn(move || {
            let code = child.wait().ok().map(|status| status.exit_code());
            // Dropping the master closes the ConPTY on Windows, which is
            // what lets the reader there see end-of-file.
            lock(&sessions).remove(&id);
            let _ = drained_rx.recv_timeout(DRAIN_GRACE);
            sink(TerminalEvent::Exit { code });
        });

        Ok(id)
    }

    /// Send keystrokes or pasted text to the shell.
    pub fn write(&self, id: u32, data: &[u8]) -> Result<(), String> {
        let writer = lock(&self.sessions)
            .get(&id)
            .map(|s| Arc::clone(&s.writer))
            .ok_or_else(|| format!("terminal {id} is not running"))?;
        let mut w = lock(&writer);
        w.write_all(data)
            .and_then(|()| w.flush())
            .map_err(|e| e.to_string())
    }

    /// Tell the shell the panel's new size in character cells.
    pub fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<(), String> {
        let sessions = lock(&self.sessions);
        let session = sessions
            .get(&id)
            .ok_or_else(|| format!("terminal {id} is not running"))?;
        session
            .master
            .resize(size(cols, rows))
            .map_err(|e| e.to_string())
    }

    /// End a session. Its `Exit` event still arrives.
    pub fn kill(&self, id: u32) {
        let session = lock(&self.sessions).remove(&id);
        if let Some(mut s) = session {
            let _ = s.killer.kill();
        }
    }

    /// End every session, for app shutdown.
    pub fn kill_all(&self) {
        let all: Vec<Session> = lock(&self.sessions).drain().map(|(_, s)| s).collect();
        for mut s in all {
            let _ = s.killer.kill();
        }
    }

    /// Number of live sessions.
    pub fn len(&self) -> usize {
        lock(&self.sessions).len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}
