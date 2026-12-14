// SPDX-License-Identifier: AGPL-3.0-or-later

//! Full picture of a repo's hooks for the Preferences panel: every hook
//! Git knows about with its state, plus any other script found in the
//! hooks directory, and which tool (if any) manages that directory.
//! Also installs a starter template and repairs a missing exec bit.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::catalog::{self, KNOWN_HOOKS};
use super::{list_hooks, resolve_hooks_dir, HooksError, DISABLED_SUFFIX};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HookState {
    /// Present and runnable.
    Active,
    /// Renamed to `<name>.disabled`.
    Disabled,
    /// Present but without the exec bit, so Git skips it (Unix only).
    NotExecutable,
    /// No script for this hook.
    Missing,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HookStatus {
    pub name: String,
    pub state: HookState,
    /// One of Git's standard hooks (and so has a template).
    pub known: bool,
    pub path: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HooksOverview {
    pub dir: String,
    /// `core.hooksPath` points somewhere other than `.git/hooks`.
    pub custom_dir: bool,
    /// Tool that writes these hooks (Husky, lefthook, pre-commit), when
    /// its fingerprints are found. Edits there may be overwritten.
    pub manager: Option<String>,
    pub hooks: Vec<HookStatus>,
}

pub fn hooks_overview(repo_path: &Path) -> Result<HooksOverview, HooksError> {
    let dir = resolve_hooks_dir(repo_path)?;
    let default_dir = default_hooks_dir(repo_path)?;
    let found = list_hooks(repo_path)?;

    let mut hooks: Vec<HookStatus> = KNOWN_HOOKS
        .iter()
        .map(|known| status_for(&dir, known.name, true))
        .collect();
    let mut extra: Vec<String> = found
        .iter()
        .map(|h| h.name.clone())
        .filter(|n| catalog::find(n).is_none())
        .collect();
    extra.dedup();
    hooks.extend(extra.iter().map(|n| status_for(&dir, n, false)));

    let custom_dir = !same_path(&dir, &default_dir);
    let manager = detect_manager(&dir, &hooks);
    Ok(HooksOverview {
        dir: dir.display().to_string(),
        custom_dir,
        manager,
        hooks,
    })
}

/// Write the starter template for `name` and make it executable.
/// Refuses to overwrite an existing script, active or disabled.
pub fn install_hook_template(repo_path: &Path, name: &str) -> Result<PathBuf, HooksError> {
    let known = catalog::find(name).ok_or_else(|| HooksError::UnknownHook {
        name: name.to_string(),
    })?;
    let dir = resolve_hooks_dir(repo_path)?;
    let path = dir.join(name);
    let disabled = dir.join(format!("{name}{DISABLED_SUFFIX}"));
    if path.exists() || disabled.exists() {
        return Err(HooksError::AlreadyExists {
            name: name.to_string(),
        });
    }
    std::fs::create_dir_all(&dir).map_err(|e| io_err(&dir, e))?;
    {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|e| io_err(&path, e))?;
        file.write_all(catalog::normalized_template(known).as_bytes())
            .map_err(|e| io_err(&path, e))?;
    }
    set_executable(&path)?;
    Ok(path)
}

/// Point this repo's `core.hooksPath` at `dir` (written to the repo's own
/// config, like GitKraken's per-repo "Git Hooks folder"), or remove the
/// setting when `dir` is `None` so Git falls back to `.git/hooks`.
/// A folder inside the working tree is stored relative to it, so the
/// setting survives moving the clone.
pub fn set_hooks_path(repo_path: &Path, dir: Option<&Path>) -> Result<(), HooksError> {
    let repo = git2::Repository::open(repo_path).map_err(|e| HooksError::OpenRepo {
        path: repo_path.display().to_string(),
        source: e,
    })?;
    let config_err = |e: git2::Error| HooksError::OpenRepo {
        path: repo_path.display().to_string(),
        source: e,
    };
    let mut config = repo
        .config()
        .and_then(|c| c.open_level(git2::ConfigLevel::Local))
        .map_err(config_err)?;
    match dir {
        Some(dir) => {
            let value = match repo.workdir() {
                Some(workdir) => relative_to(dir, workdir),
                None => dir.to_path_buf(),
            };
            let text = value.to_string_lossy().replace('\\', "/");
            config.set_str("core.hooksPath", &text).map_err(config_err)
        }
        None => match config.remove("core.hooksPath") {
            Err(e) if e.code() == git2::ErrorCode::NotFound => Ok(()),
            other => other.map_err(config_err),
        },
    }
}

fn relative_to(dir: &Path, workdir: &Path) -> PathBuf {
    let canon = |p: &Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let (dir_c, work_c) = (canon(dir), canon(workdir));
    match dir_c.strip_prefix(&work_c) {
        Ok(rel) if !rel.as_os_str().is_empty() => rel.to_path_buf(),
        _ => dir.to_path_buf(),
    }
}

/// Add the exec bit to an existing, active hook script. No-op on Windows,
/// where Git for Windows runs hooks regardless of permissions.
pub fn make_hook_executable(repo_path: &Path, name: &str) -> Result<(), HooksError> {
    super::validate_name(name)?;
    let dir = resolve_hooks_dir(repo_path)?;
    let path = dir.join(name);
    if !path.is_file() {
        return Err(HooksError::NotFound {
            name: name.to_string(),
            dir: dir.display().to_string(),
        });
    }
    set_executable(&path)
}

fn status_for(dir: &Path, name: &str, known: bool) -> HookStatus {
    let active = dir.join(name);
    let disabled = dir.join(format!("{name}{DISABLED_SUFFIX}"));
    let (state, path) = if active.is_file() {
        let state = if is_executable(&active) {
            HookState::Active
        } else {
            HookState::NotExecutable
        };
        (state, Some(active))
    } else if disabled.is_file() {
        (HookState::Disabled, Some(disabled))
    } else {
        (HookState::Missing, None)
    };
    HookStatus {
        name: name.to_string(),
        state,
        known,
        path: path.map(|p| p.display().to_string()),
    }
}

fn default_hooks_dir(repo_path: &Path) -> Result<PathBuf, HooksError> {
    let repo = git2::Repository::open(repo_path).map_err(|e| HooksError::OpenRepo {
        path: repo_path.display().to_string(),
        source: e,
    })?;
    Ok(super::common_git_dir(&repo).join("hooks"))
}

fn same_path(a: &Path, b: &Path) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

/// Look for the marks each hook manager leaves: Husky's `.husky` folder
/// in `core.hooksPath` or its name in the scripts, lefthook's and the
/// pre-commit framework's names inside the generated scripts.
pub(super) fn detect_manager(dir: &Path, hooks: &[HookStatus]) -> Option<String> {
    let dir_text = dir.to_string_lossy().to_lowercase();
    if dir_text.contains(".husky") {
        return Some("Husky".to_string());
    }
    for hook in hooks {
        let Some(path) = &hook.path else { continue };
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_lowercase();
        if head.contains("lefthook") {
            return Some("lefthook".to_string());
        }
        if head.contains("husky") {
            return Some("Husky".to_string());
        }
        if head.contains("pre-commit.com") || head.contains("install_python") {
            return Some("pre-commit".to_string());
        }
    }
    None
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

#[cfg(unix)]
fn set_executable(path: &Path) -> Result<(), HooksError> {
    use std::os::unix::fs::PermissionsExt;
    let meta = std::fs::metadata(path).map_err(|e| io_err(path, e))?;
    let mode = meta.permissions().mode();
    // Give exec to whoever can read it (rw-r--r-- becomes rwxr-xr-x).
    let next = mode | ((mode & 0o444) >> 2) | 0o100;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(next))
        .map_err(|e| io_err(path, e))
}

#[cfg(not(unix))]
fn set_executable(_path: &Path) -> Result<(), HooksError> {
    Ok(())
}

fn io_err(path: &Path, source: std::io::Error) -> HooksError {
    HooksError::Io {
        path: path.display().to_string(),
        source,
    }
}
