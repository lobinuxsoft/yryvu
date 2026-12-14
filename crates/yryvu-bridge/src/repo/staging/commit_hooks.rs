// SPDX-License-Identifier: AGPL-3.0-or-later

//! The hooks `git commit` runs, in Git's order, around Yryvu's git2
//! commit (libgit2 runs none):
//!
//! 1. `pre-commit` — may stop the commit; skipped by "Skip Git hooks".
//! 2. `prepare-commit-msg <file> message` — may edit the message.
//! 3. `commit-msg <file>` — may edit or reject it; skipped by "Skip Git
//!    hooks".
//! 4. (commit written)
//! 5. `post-commit`, and `post-rewrite amend` after an amend — their
//!    exit status is ignored, as Git ignores it.
//!
//! The message travels through `<git dir>/COMMIT_EDITMSG`, the file Git
//! itself hands to these hooks.

use std::ffi::OsStr;
use std::path::Path;

use crate::backend::BackendError;
use crate::repo::hooks::{run_hook, HookCall, HookOutcome};

fn hook_err(e: crate::repo::hooks::HooksError) -> BackendError {
    BackendError::Git(anyhow::anyhow!(e.to_string()))
}

fn run_checked(repo_path: &Path, call: &HookCall<'_>) -> Result<(), BackendError> {
    match run_hook(repo_path, call).map_err(hook_err)? {
        HookOutcome::NotInstalled | HookOutcome::Passed => Ok(()),
        HookOutcome::Failed { output } => Err(BackendError::Git(anyhow::anyhow!(
            "the {} hook stopped the commit:\n{output}",
            call.name
        ))),
    }
}

/// Run `pre-commit` (unless skipped). Call before the index is turned
/// into a tree, and re-read the index afterwards: hooks such as
/// formatters re-stage files.
pub(super) fn pre_commit(repo_path: &Path, skip: bool) -> Result<(), BackendError> {
    if skip {
        return Ok(());
    }
    let env = [("GIT_EDITOR", OsStr::new(":"))];
    run_checked(
        repo_path,
        &HookCall {
            env: &env,
            ..HookCall::new("pre-commit")
        },
    )
}

/// Pass `message` through `prepare-commit-msg` and (unless skipped)
/// `commit-msg`, returning the message they leave behind.
pub(super) fn message_hooks(
    repo_path: &Path,
    git_dir: &Path,
    message: &str,
    skip: bool,
) -> Result<String, BackendError> {
    let msg_file = git_dir.join("COMMIT_EDITMSG");
    let mut text = message.to_string();
    if !text.ends_with('\n') {
        text.push('\n');
    }
    std::fs::write(&msg_file, &text).map_err(|e| {
        BackendError::Git(anyhow::anyhow!(
            "could not write {}: {e}",
            msg_file.display()
        ))
    })?;

    let env = [("GIT_EDITOR", OsStr::new(":"))];
    let prepare_args = [msg_file.as_os_str(), OsStr::new("message")];
    run_checked(
        repo_path,
        &HookCall {
            args: &prepare_args,
            env: &env,
            ..HookCall::new("prepare-commit-msg")
        },
    )?;
    if !skip {
        let msg_args = [msg_file.as_os_str()];
        run_checked(
            repo_path,
            &HookCall {
                args: &msg_args,
                env: &env,
                ..HookCall::new("commit-msg")
            },
        )?;
    }

    let after = std::fs::read_to_string(&msg_file).map_err(|e| {
        BackendError::Git(anyhow::anyhow!(
            "could not read {}: {e}",
            msg_file.display()
        ))
    })?;
    let after = after.trim();
    if after.is_empty() {
        return Err(BackendError::Git(anyhow::anyhow!(
            "a commit message hook left the message empty, so nothing was committed"
        )));
    }
    Ok(after.to_string())
}

/// `post-commit`, plus `post-rewrite amend` when `rewritten` holds the
/// old and new sha of an amend. Failures are ignored, as in Git.
pub(super) fn after_commit(repo_path: &Path, rewritten: Option<(&str, &str)>) {
    let _ = run_hook(repo_path, &HookCall::new("post-commit"));
    if let Some((old, new)) = rewritten {
        let input = format!("{old} {new}\n");
        let args = [OsStr::new("amend")];
        let _ = run_hook(
            repo_path,
            &HookCall {
                args: &args,
                stdin: Some(input.as_bytes()),
                ..HookCall::new("post-rewrite")
            },
        );
    }
}
