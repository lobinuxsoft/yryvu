// SPDX-License-Identifier: AGPL-3.0-or-later

//! Run a Git hook the way `git` itself does.
//!
//! libgit2 never runs hooks, so Yryvu's own Commit and Push call these
//! helpers around the git2 operation. The rules follow Git:
//!
//! * The script lives in the active hooks directory (`core.hooksPath`
//!   or `<common git dir>/hooks`). No file means nothing to run.
//! * On Unix a script without the executable bit is skipped, as Git
//!   skips it (with a hint) instead of failing.
//! * It runs from the top of the work tree.
//! * It is started through `sh -c '"$0" "$@"'`, so a shebang picks the
//!   interpreter and a script without one runs as a shell script. On
//!   Windows that `sh` is Git for Windows' own (found next to `git.exe`),
//!   which is how Git for Windows runs hooks too.

use std::ffi::{OsStr, OsString};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::{resolve_hooks_dir, HooksError};

/// Lines of hook output kept in an error message. Formatters and test
/// runners can print thousands; the end is where the reason is.
const OUTPUT_TAIL_LINES: usize = 25;

/// What happened when a hook was asked to run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HookOutcome {
    /// No such hook (or, on Unix, present but not executable).
    NotInstalled,
    /// Exit status 0.
    Passed,
    /// Non-zero exit. `output` is the tail of stdout + stderr.
    Failed { output: String },
}

/// One hook invocation.
pub struct HookCall<'a> {
    pub name: &'a str,
    pub args: &'a [&'a OsStr],
    pub stdin: Option<&'a [u8]>,
    pub env: &'a [(&'a str, &'a OsStr)],
}

impl<'a> HookCall<'a> {
    pub fn new(name: &'a str) -> Self {
        Self {
            name,
            args: &[],
            stdin: None,
            env: &[],
        }
    }
}

/// Path of the hook script Git would run, or `None` when it would run
/// nothing.
pub fn runnable_hook(repo_path: &Path, name: &str) -> Result<Option<PathBuf>, HooksError> {
    super::validate_name(name)?;
    let path = resolve_hooks_dir(repo_path)?.join(name);
    if !path.is_file() {
        return Ok(None);
    }
    if !is_executable(&path) {
        return Ok(None);
    }
    Ok(Some(path))
}

/// Run `call.name` for the repository at `repo_path`.
pub fn run_hook(repo_path: &Path, call: &HookCall<'_>) -> Result<HookOutcome, HooksError> {
    let Some(script) = runnable_hook(repo_path, call.name)? else {
        return Ok(HookOutcome::NotInstalled);
    };
    let cwd = work_tree(repo_path)?;
    let sh = find_sh().ok_or_else(|| HooksError::Spawn {
        name: call.name.to_string(),
        message: "no `sh` found. On Windows, install Git for Windows so Yryvu can run hooks \
                  with its shell"
            .to_string(),
    })?;

    let mut cmd = Command::new(&sh);
    cmd.arg("-c")
        .arg("\"$0\" \"$@\"")
        .arg(script_arg(&script))
        .args(call.args)
        .current_dir(&cwd)
        .stdin(if call.stdin.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (k, v) in call.env {
        cmd.env(k, v);
    }
    hide_console_window(&mut cmd);

    let spawn_err = |e: std::io::Error| HooksError::Spawn {
        name: call.name.to_string(),
        message: e.to_string(),
    };
    let mut child = cmd.spawn().map_err(spawn_err)?;
    if let (Some(input), Some(mut pipe)) = (call.stdin, child.stdin.take()) {
        // A hook that exits without reading its input closes the pipe;
        // that is its business, not an error.
        let _ = pipe.write_all(input);
    }
    let out = child.wait_with_output().map_err(spawn_err)?;
    if out.status.success() {
        return Ok(HookOutcome::Passed);
    }
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    text.push_str(&String::from_utf8_lossy(&out.stderr));
    let mut output = tail_lines(&text, OUTPUT_TAIL_LINES);
    if output.is_empty() {
        output = match out.status.code() {
            Some(code) => format!("exited with status {code}"),
            None => "was stopped by a signal".to_string(),
        };
    }
    Ok(HookOutcome::Failed { output })
}

/// Last `n` non-empty-trailing lines of `text`, trimmed.
pub(crate) fn tail_lines(text: &str, n: usize) -> String {
    let lines: Vec<&str> = text.trim_end().lines().collect();
    let start = lines.len().saturating_sub(n);
    lines[start..].join("\n").trim().to_string()
}

fn work_tree(repo_path: &Path) -> Result<PathBuf, HooksError> {
    let repo = git2::Repository::open(repo_path).map_err(|e| HooksError::OpenRepo {
        path: repo_path.display().to_string(),
        source: e,
    })?;
    Ok(repo.workdir().unwrap_or_else(|| repo.path()).to_path_buf())
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|m| m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable(_path: &Path) -> bool {
    true
}

/// MSYS `sh` takes forward slashes; a native Windows path with
/// backslashes would be read as escapes in some contexts.
fn script_arg(path: &Path) -> OsString {
    if cfg!(windows) {
        OsString::from(path.to_string_lossy().replace('\\', "/"))
    } else {
        path.as_os_str().to_owned()
    }
}

/// Keep a spawned `git` / hook process from flashing a console window
/// on Windows. No-op elsewhere.
#[cfg(windows)]
pub(crate) fn hide_console_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
pub(crate) fn hide_console_window(_cmd: &mut Command) {}

fn find_sh() -> Option<PathBuf> {
    if !cfg!(windows) {
        return Some(PathBuf::from("sh"));
    }
    let path_var = std::env::var_os("PATH").unwrap_or_default();
    let mut fallbacks = Vec::new();
    for var in ["ProgramFiles", "ProgramW6432", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(var) {
            let base = PathBuf::from(base);
            fallbacks.push(base.join("Git"));
            fallbacks.push(base.join("Programs").join("Git"));
        }
    }
    find_windows_sh(&path_var, &fallbacks)
}

/// Locate Git for Windows' `sh.exe`. Its own `bin` directory is tried
/// first (found from `git.exe` on PATH, which usually sits in
/// `<Git>\cmd`), then `<Git>` install roots in `fallback_roots`, then
/// any `sh.exe` on PATH.
pub(crate) fn find_windows_sh(path_var: &OsStr, fallback_roots: &[PathBuf]) -> Option<PathBuf> {
    let dirs: Vec<PathBuf> = std::env::split_paths(path_var).collect();
    let mut roots: Vec<PathBuf> = Vec::new();
    for dir in &dirs {
        if dir.join("git.exe").is_file() {
            // <Git>\cmd\git.exe, <Git>\bin\git.exe, <Git>\mingw64\bin\git.exe
            let mut up = dir.as_path();
            for _ in 0..2 {
                match up.parent() {
                    Some(parent) => {
                        roots.push(parent.to_path_buf());
                        up = parent;
                    }
                    None => break,
                }
            }
        }
    }
    roots.extend(fallback_roots.iter().cloned());
    for root in &roots {
        for rel in ["bin/sh.exe", "usr/bin/sh.exe"] {
            let candidate = root.join(rel);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    dirs.iter()
        .map(|d| d.join("sh.exe"))
        .find(|candidate| candidate.is_file())
}
