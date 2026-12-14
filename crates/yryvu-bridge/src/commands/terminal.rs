// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri commands for the embedded terminal panel (#25). Every command is
//! `async` so a shell that stops reading its input can never block the
//! main thread; the blocking PTY calls run on the blocking pool.

use std::path::PathBuf;
use std::sync::OnceLock;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::preferences;
use crate::terminal::{program_exists, resolve_shell, Os, TerminalEvent, TerminalSessions};

/// The app's sessions. One table for every window and repo tab.
pub fn terminal_sessions() -> &'static TerminalSessions {
    static SESSIONS: OnceLock<TerminalSessions> = OnceLock::new();
    SESSIONS.get_or_init(TerminalSessions::default)
}

async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

/// Start a shell in `cwd`. Returns the session id and the shell's
/// program so the panel can show which one is running.
#[tauri::command]
pub async fn terminal_spawn(
    app: AppHandle,
    cwd: String,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
) -> Result<(u32, String), String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    blocking(move || {
        let preferred = preferences::load(&config_dir)
            .ok()
            .and_then(|p| p.tools.embedded_shell);
        let shell = resolve_shell(
            preferred.as_deref(),
            Os::current(),
            &|key| std::env::var(key).ok(),
            &program_exists,
        );
        let id = terminal_sessions().spawn(&PathBuf::from(cwd), &shell, cols, rows, move |e| {
            let _ = on_event.send(e);
        })?;
        Ok((id, shell.program))
    })
    .await
}

#[tauri::command]
pub async fn terminal_write(id: u32, data: String) -> Result<(), String> {
    blocking(move || terminal_sessions().write(id, data.as_bytes())).await
}

#[tauri::command]
pub async fn terminal_resize(id: u32, cols: u16, rows: u16) -> Result<(), String> {
    blocking(move || terminal_sessions().resize(id, cols, rows)).await
}

#[tauri::command]
pub async fn terminal_kill(id: u32) -> Result<(), String> {
    blocking(move || {
        terminal_sessions().kill(id);
        Ok(())
    })
    .await
}
