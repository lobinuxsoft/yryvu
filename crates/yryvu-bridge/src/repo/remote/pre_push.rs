// SPDX-License-Identifier: AGPL-3.0-or-later

//! The `pre-push` hook `git push` runs before talking to the remote
//! (libgit2 runs none). Tools like Git LFS upload their objects here,
//! and test or lint gates stop the push here.

use std::ffi::OsStr;
use std::path::Path;

use crate::backend::BackendError;
use crate::repo::hooks::{run_hook, HookCall, HookOutcome};

/// One ref update, as `git push` lists it on the hook's stdin.
pub(crate) struct RefUpdate<'a> {
    pub local_ref: &'a str,
    pub local_oid: git2::Oid,
    pub remote_ref: &'a str,
    /// What the remote is known to have; `None` when unknown (a new
    /// branch, or never fetched), which Git writes as all zeros.
    pub remote_oid: Option<git2::Oid>,
}

/// The hook's stdin: `<local ref> <local sha> <remote ref> <remote sha>`.
pub(crate) fn stdin_lines(updates: &[RefUpdate<'_>]) -> String {
    updates
        .iter()
        .map(|u| {
            let remote = u.remote_oid.unwrap_or_else(git2::Oid::zero);
            format!(
                "{} {} {} {}\n",
                u.local_ref, u.local_oid, u.remote_ref, remote
            )
        })
        .collect()
}

/// Run `pre-push <remote name> <remote url>`. A failing hook stops the
/// push with its output.
pub(crate) fn run_pre_push(
    repo_path: &Path,
    remote_name: &str,
    remote_url: &str,
    updates: &[RefUpdate<'_>],
) -> Result<(), BackendError> {
    let input = stdin_lines(updates);
    let args = [OsStr::new(remote_name), OsStr::new(remote_url)];
    // Git LFS uploads from this hook: show its progress (#21).
    let watch = crate::repo::lfs_progress::watch();
    let progress_env = watch.as_ref().map(|w| w.env());
    let env: Vec<(&str, &OsStr)> = progress_env
        .iter()
        .map(|(k, v)| (*k, v.as_os_str()))
        .collect();
    let call = HookCall {
        args: &args,
        stdin: Some(input.as_bytes()),
        env: &env,
        ..HookCall::new("pre-push")
    };
    let outcome = run_hook(repo_path, &call);
    if let Some(w) = watch {
        w.finish();
    }
    match outcome.map_err(|e| BackendError::PushFailed(e.to_string()))? {
        HookOutcome::NotInstalled | HookOutcome::Passed => Ok(()),
        HookOutcome::Failed { output } => Err(BackendError::PushFailed(format!(
            "the pre-push hook stopped the push:\n{output}"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn stdin_lists_each_update_with_zeros_for_an_unknown_remote_tip() {
        let a = git2::Oid::from_str("1111111111111111111111111111111111111111").unwrap();
        let b = git2::Oid::from_str("2222222222222222222222222222222222222222").unwrap();
        let text = stdin_lines(&[
            RefUpdate {
                local_ref: "refs/heads/main",
                local_oid: a,
                remote_ref: "refs/heads/main",
                remote_oid: Some(b),
            },
            RefUpdate {
                local_ref: "refs/heads/new",
                local_oid: a,
                remote_ref: "refs/heads/new",
                remote_oid: None,
            },
        ]);
        assert_eq!(
            text,
            format!(
                "refs/heads/main {a} refs/heads/main {b}\nrefs/heads/new {a} refs/heads/new {}\n",
                "0".repeat(40)
            )
        );
    }

    #[cfg(unix)]
    fn git(cwd: &Path, args: &[&str]) {
        let ok = Command::new("git")
            .args(args)
            .current_dir(cwd)
            .status()
            .unwrap()
            .success();
        assert!(ok, "git {args:?} failed");
    }

    #[cfg(unix)]
    #[test]
    fn failing_pre_push_stops_the_push_and_a_passing_one_lets_it_through() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let origin = dir.path().join("origin.git");
        let work = dir.path().join("work");
        std::fs::create_dir_all(&work).unwrap();
        git(
            dir.path(),
            &["init", "-q", "--bare", origin.to_str().unwrap()],
        );
        git(&work, &["init", "-q", "-b", "main"]);
        git(
            &work,
            &["remote", "add", "origin", origin.to_str().unwrap()],
        );
        git(
            &work,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "base",
            ],
        );

        let hook = work.join(".git").join("hooks").join("pre-push");
        std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
        let failing = "#!/bin/sh\ncat > ../seen.txt\necho \"$1\" >> ../seen.txt\n\
                       echo 'lfs upload failed' >&2\nexit 1\n";
        std::fs::write(&hook, failing).unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();

        let err = super::super::push::push_current_branch(&work, Default::default())
            .unwrap_err()
            .to_string();
        assert!(err.contains("pre-push hook stopped the push"), "{err}");
        assert!(err.contains("lfs upload failed"), "{err}");
        let seen = std::fs::read_to_string(dir.path().join("seen.txt")).unwrap();
        assert!(seen.starts_with("refs/heads/main "), "{seen}");
        assert!(seen.trim_end().ends_with("origin"), "{seen}");
        let remote = git2::Repository::open_bare(&origin).unwrap();
        assert!(remote.find_reference("refs/heads/main").is_err());

        std::fs::write(&hook, "#!/bin/sh\nexit 0\n").unwrap();
        super::super::push::push_current_branch(&work, Default::default()).unwrap();
        assert!(remote.find_reference("refs/heads/main").is_ok());
    }
}
