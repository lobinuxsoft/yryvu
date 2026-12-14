// SPDX-License-Identifier: AGPL-3.0-or-later

//! Which shell the embedded terminal (#25) starts. Pure: the OS, the
//! environment and the "is this program there" probe come in as
//! arguments, so every platform's rule is testable on any CI runner.

use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Os {
    Linux,
    Mac,
    Windows,
}

impl Os {
    pub fn current() -> Self {
        if cfg!(windows) {
            Os::Windows
        } else if cfg!(target_os = "macos") {
            Os::Mac
        } else {
            Os::Linux
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShellSpec {
    pub program: String,
    pub args: Vec<String>,
}

/// Shells that take `-l`. macOS apps started from the Dock or Finder get
/// a bare `PATH`; a login shell reads the profile the way Terminal.app
/// does, so `brew`-installed tools are found.
const LOGIN_SHELLS: &[&str] = &["bash", "zsh", "fish", "sh", "ksh", "tcsh", "csh", "nu"];

/// Resolve the shell. `preferred` is the user's choice from Preferences
/// → Tools; blank means "system default".
pub fn resolve_shell(
    preferred: Option<&str>,
    os: Os,
    env: &dyn Fn(&str) -> Option<String>,
    exists: &dyn Fn(&str) -> bool,
) -> ShellSpec {
    let chosen = preferred
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let program = chosen.unwrap_or_else(|| default_program(os, env, exists));
    let args = default_args(&program, os);
    ShellSpec { program, args }
}

fn default_program(
    os: Os,
    env: &dyn Fn(&str) -> Option<String>,
    exists: &dyn Fn(&str) -> bool,
) -> String {
    let non_empty = |key: &str| env(key).filter(|v| !v.trim().is_empty());
    match os {
        Os::Windows => {
            for candidate in ["pwsh.exe", "powershell.exe"] {
                if exists(candidate) {
                    return candidate.to_owned();
                }
            }
            non_empty("COMSPEC").unwrap_or_else(|| "cmd.exe".to_owned())
        }
        Os::Mac => non_empty("SHELL").unwrap_or_else(|| "/bin/zsh".to_owned()),
        Os::Linux => non_empty("SHELL").unwrap_or_else(|| {
            if exists("/bin/bash") {
                "/bin/bash".to_owned()
            } else {
                "/bin/sh".to_owned()
            }
        }),
    }
}

/// Lower-case file name without a `.exe` suffix: `C:\x\pwsh.exe` → `pwsh`.
fn shell_name(program: &str) -> String {
    let base = program.rsplit(['/', '\\']).next().unwrap_or(program);
    let lower = base.to_ascii_lowercase();
    lower
        .strip_suffix(".exe")
        .map(str::to_owned)
        .unwrap_or(lower)
}

fn default_args(program: &str, os: Os) -> Vec<String> {
    let name = shell_name(program);
    match os {
        Os::Windows if name == "pwsh" || name == "powershell" => vec!["-NoLogo".to_owned()],
        Os::Mac if LOGIN_SHELLS.contains(&name.as_str()) => vec!["-l".to_owned()],
        _ => Vec::new(),
    }
}

/// True when `program` is an existing file, or a bare name found on
/// `PATH`. Used as the `exists` probe outside tests.
pub fn program_exists(program: &str) -> bool {
    let path = Path::new(program);
    if path.components().count() > 1 {
        return path.is_file();
    }
    std::env::var_os("PATH")
        .map(|paths| std::env::split_paths(&paths).any(|dir| dir.join(program).is_file()))
        .unwrap_or(false)
}
