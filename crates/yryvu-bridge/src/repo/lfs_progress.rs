// SPDX-License-Identifier: AGPL-3.0-or-later

//! Git LFS transfer progress (#21). git-lfs appends a line per chunk to
//! the file named by `GIT_LFS_PROGRESS`:
//!
//! ```text
//! download 2/5 1048576/20000000 assets/big file.psd
//! ```
//!
//! (direction, file number / file count, bytes so far / file size, path).
//! A [`Watch`] tails that file while git-lfs runs (a pull, a push's
//! pre-push hook, the toolbar commands, a Download) and emits
//! [`LFS_PROGRESS_EVENT`] with the totals so far; the UI shows them in
//! a toast.

use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread::JoinHandle;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const LFS_PROGRESS_EVENT: &str = "lfs-progress";

static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

/// Register the app handle progress events go to. Without it nothing is
/// tracked (tests, headless use).
pub fn init_app_handle(app: AppHandle) {
    let _ = APP_HANDLE.set(app);
}

/// One transfer's progress so far, as the UI shows it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LfsProgress {
    /// "download" or "upload".
    pub direction: String,
    /// Files in this transfer.
    pub files: u64,
    /// Files transferred whole.
    pub files_done: u64,
    /// Bytes transferred so far, over every file.
    pub bytes: u64,
    /// Size of the files started so far.
    pub bytes_seen: u64,
    /// The transfer ended (the toast closes).
    pub done: bool,
}

/// One parsed progress line.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Line<'a> {
    pub direction: &'a str,
    pub files: u64,
    pub bytes: u64,
    pub size: u64,
    pub name: &'a str,
}

fn pair(s: &str) -> Option<(u64, u64)> {
    let (a, b) = s.split_once('/')?;
    Some((a.parse().ok()?, b.parse().ok()?))
}

pub(crate) fn parse_line(line: &str) -> Option<Line<'_>> {
    let mut parts = line.splitn(4, ' ');
    let direction = parts.next()?;
    let (_, files) = pair(parts.next()?)?;
    let (bytes, size) = pair(parts.next()?)?;
    let name = parts.next()?;
    Some(Line {
        direction,
        files,
        bytes,
        size,
        name,
    })
}

/// Running totals over the lines read so far. Only transfers count:
/// git-lfs also reports its local `clean`/`checkout` passes.
#[derive(Default)]
pub(crate) struct Totals {
    direction: String,
    files: u64,
    per_file: HashMap<String, (u64, u64)>,
}

impl Totals {
    /// Take in complete lines; `true` when a transfer line changed them.
    pub(crate) fn feed(&mut self, text: &str) -> bool {
        let mut changed = false;
        for line in text.lines().filter_map(parse_line) {
            if line.direction != "download" && line.direction != "upload" {
                continue;
            }
            self.direction = line.direction.to_string();
            self.files = self.files.max(line.files);
            self.per_file
                .insert(line.name.to_string(), (line.bytes, line.size));
            changed = true;
        }
        changed
    }

    pub(crate) fn snapshot(&self, done: bool) -> LfsProgress {
        LfsProgress {
            direction: self.direction.clone(),
            files: self.files,
            files_done: self.per_file.values().filter(|(b, s)| b >= s).count() as u64,
            bytes: self.per_file.values().map(|(b, _)| b).sum(),
            bytes_seen: self.per_file.values().map(|(_, s)| s).sum(),
            done,
        }
    }

    pub(crate) fn started(&self) -> bool {
        !self.direction.is_empty()
    }
}

/// Tails one progress file on a thread until [`Watch::finish`].
pub(crate) struct Watch {
    path: PathBuf,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

const POLL: Duration = Duration::from_millis(250);

/// Start tracking a git-lfs run, when there is an app to tell. Pass
/// [`Watch::env`] to the process.
pub(crate) fn watch() -> Option<Watch> {
    let app = APP_HANDLE.get()?.clone();
    let path = std::env::temp_dir().join(format!(
        "yryvu-lfs-progress-{}-{}",
        std::process::id(),
        next_id()
    ));
    std::fs::write(&path, b"").ok()?;
    let stop = Arc::new(AtomicBool::new(false));
    let thread = {
        let path = path.clone();
        let stop = stop.clone();
        std::thread::spawn(move || tail(&path, &stop, &app))
    };
    Some(Watch {
        path,
        stop,
        thread: Some(thread),
    })
}

fn next_id() -> u64 {
    use std::sync::atomic::AtomicU64;
    static NEXT: AtomicU64 = AtomicU64::new(0);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

fn tail(path: &PathBuf, stop: &AtomicBool, app: &AppHandle) {
    let mut totals = Totals::default();
    let mut offset = 0u64;
    let mut pending = String::new();
    loop {
        let stopping = stop.load(Ordering::Relaxed);
        if let Ok(mut file) = std::fs::File::open(path) {
            if file.seek(SeekFrom::Start(offset)).is_ok() {
                let mut buf = String::new();
                if let Ok(n) = file.read_to_string(&mut buf) {
                    offset += n as u64;
                    pending.push_str(&buf);
                }
            }
        }
        // Only whole lines; keep a partial one for the next read.
        let cut = pending.rfind('\n').map_or(0, |i| i + 1);
        let whole: String = pending.drain(..cut).collect();
        if totals.feed(&whole) && !stopping {
            emit(app, &totals.snapshot(false));
        }
        if stopping {
            if totals.started() {
                emit(app, &totals.snapshot(true));
            }
            return;
        }
        std::thread::sleep(POLL);
    }
}

fn emit(app: &AppHandle, progress: &LfsProgress) {
    if let Err(e) = app.emit(LFS_PROGRESS_EVENT, progress) {
        tracing::warn!("failed to emit {LFS_PROGRESS_EVENT}: {e}");
    }
}

impl Watch {
    /// `GIT_LFS_PROGRESS=<file>` for the git-lfs process.
    pub(crate) fn env(&self) -> (&'static str, OsString) {
        ("GIT_LFS_PROGRESS", self.path.clone().into_os_string())
    }

    /// The run ended: report the last totals and clean up.
    pub(crate) fn finish(mut self) {
        self.stop_thread();
    }

    fn stop_thread(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
        let _ = std::fs::remove_file(&self.path);
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        self.stop_thread();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lines_with_spaces_in_the_path() {
        assert_eq!(
            parse_line("download 2/5 1048576/20000000 assets/big file.psd"),
            Some(Line {
                direction: "download",
                files: 5,
                bytes: 1_048_576,
                size: 20_000_000,
                name: "assets/big file.psd",
            })
        );
        assert_eq!(parse_line("garbage"), None);
        assert_eq!(parse_line("upload x/1 1/2 a"), None);
    }

    #[test]
    fn totals_add_up_transfers_only() {
        let mut t = Totals::default();
        assert!(!t.feed("clean 1/1 10/10 a.bin\n"));
        assert!(!t.started());
        assert!(t.feed(
            "download 1/2 100/300 a.bin\ndownload 2/2 50/50 b.bin\ndownload 1/2 300/300 a.bin\n"
        ));
        assert_eq!(
            t.snapshot(false),
            LfsProgress {
                direction: "download".into(),
                files: 2,
                files_done: 2,
                bytes: 350,
                bytes_seen: 350,
                done: false,
            }
        );
        assert!(t.snapshot(true).done);
    }
}
