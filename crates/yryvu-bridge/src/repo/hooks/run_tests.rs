// SPDX-License-Identifier: AGPL-3.0-or-later

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;

use tempfile::TempDir;

use super::run::{find_windows_sh, runnable_hook, tail_lines};
use super::*;

fn git(cwd: &Path, args: &[&str]) {
    let ok = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .status()
        .expect("git")
        .success();
    assert!(ok, "git {args:?} failed");
}

fn init_repo() -> TempDir {
    let dir = TempDir::new().unwrap();
    git2::Repository::init(dir.path()).unwrap();
    dir
}

fn write_hook(dir: &Path, name: &str, body: &str, exec: bool) -> PathBuf {
    std::fs::create_dir_all(dir).unwrap();
    let path = dir.join(name);
    std::fs::write(&path, body).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = if exec { 0o755 } else { 0o644 };
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
    }
    #[cfg(not(unix))]
    let _ = exec;
    path
}

fn hooks(repo: &Path) -> PathBuf {
    repo.join(".git").join("hooks")
}

#[test]
fn missing_hook_is_not_installed() {
    let repo = init_repo();
    let out = run_hook(repo.path(), &HookCall::new("pre-commit")).unwrap();
    assert_eq!(out, HookOutcome::NotInstalled);
}

#[test]
fn bad_hook_name_is_refused() {
    let repo = init_repo();
    assert!(run_hook(repo.path(), &HookCall::new("../evil")).is_err());
}

#[cfg(unix)]
#[test]
fn non_executable_hook_is_skipped_like_git_does() {
    let repo = init_repo();
    write_hook(
        &hooks(repo.path()),
        "pre-commit",
        "#!/bin/sh\nexit 1\n",
        false,
    );
    let out = run_hook(repo.path(), &HookCall::new("pre-commit")).unwrap();
    assert_eq!(out, HookOutcome::NotInstalled);
}

#[cfg(unix)]
#[test]
fn hook_gets_args_stdin_env_and_runs_from_the_work_tree() {
    let repo = init_repo();
    let body =
        "#!/bin/sh\nprintf '%s|%s|%s|%s' \"$1\" \"$(cat)\" \"$(pwd -P)\" \"$YRYVU_T\" > out.txt\n";
    write_hook(&hooks(repo.path()), "pre-push", body, true);
    let args = [OsStr::new("origin")];
    let env = [("YRYVU_T", OsStr::new("set"))];
    let call = HookCall {
        args: &args,
        stdin: Some(b"line"),
        env: &env,
        ..HookCall::new("pre-push")
    };
    assert_eq!(run_hook(repo.path(), &call).unwrap(), HookOutcome::Passed);
    let got = std::fs::read_to_string(repo.path().join("out.txt")).unwrap();
    let root = repo.path().canonicalize().unwrap();
    assert_eq!(got, format!("origin|line|{}|set", root.display()));
}

#[cfg(unix)]
#[test]
fn failing_hook_reports_its_output() {
    let repo = init_repo();
    let body = "#!/bin/sh\necho 'lint: 2 problems'\necho 'fix them' >&2\nexit 3\n";
    write_hook(&hooks(repo.path()), "pre-commit", body, true);
    match run_hook(repo.path(), &HookCall::new("pre-commit")).unwrap() {
        HookOutcome::Failed { output } => {
            assert!(output.contains("lint: 2 problems"), "{output}");
            assert!(output.contains("fix them"), "{output}");
        }
        other => panic!("expected failure, got {other:?}"),
    }
}

#[cfg(unix)]
#[test]
fn silent_failure_names_the_exit_status() {
    let repo = init_repo();
    write_hook(
        &hooks(repo.path()),
        "pre-commit",
        "#!/bin/sh\nexit 7\n",
        true,
    );
    let out = run_hook(repo.path(), &HookCall::new("pre-commit")).unwrap();
    assert_eq!(
        out,
        HookOutcome::Failed {
            output: "exited with status 7".into()
        }
    );
}

#[cfg(unix)]
#[test]
fn script_without_shebang_runs_as_shell() {
    let repo = init_repo();
    write_hook(&hooks(repo.path()), "pre-commit", "exit 1\n", true);
    let out = run_hook(repo.path(), &HookCall::new("pre-commit")).unwrap();
    assert!(matches!(out, HookOutcome::Failed { .. }));
}

#[cfg(unix)]
#[test]
fn hooks_path_config_is_honoured() {
    let repo = init_repo();
    git(repo.path(), &["config", "core.hooksPath", ".githooks"]);
    write_hook(
        &repo.path().join(".githooks"),
        "pre-commit",
        "#!/bin/sh\nexit 1\n",
        true,
    );
    let out = run_hook(repo.path(), &HookCall::new("pre-commit")).unwrap();
    assert!(matches!(out, HookOutcome::Failed { .. }));
}

#[cfg(unix)]
#[test]
fn linked_worktree_uses_the_main_repository_hooks() {
    let dir = TempDir::new().unwrap();
    let main = dir.path().join("main");
    std::fs::create_dir_all(&main).unwrap();
    git(&main, &["init", "-q", "-b", "main"]);
    git(
        &main,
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
    let linked = dir.path().join("linked");
    git(
        &main,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "side",
            linked.to_str().unwrap(),
        ],
    );
    let script = write_hook(&hooks(&main), "pre-commit", "#!/bin/sh\nexit 0\n", true);
    let found = runnable_hook(&linked, "pre-commit").unwrap().unwrap();
    assert_eq!(
        found.canonicalize().unwrap(),
        script.canonicalize().unwrap()
    );
}

#[test]
fn tail_keeps_the_last_lines() {
    let text: String = (1..=30).map(|i| format!("l{i}\n")).collect();
    let tail = tail_lines(&text, 3);
    assert_eq!(tail, "l28\nl29\nl30");
    assert_eq!(tail_lines("  \n", 3), "");
}

fn touch(path: &Path) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, "").unwrap();
}

#[test]
fn windows_sh_is_found_next_to_git_exe() {
    let dir = TempDir::new().unwrap();
    let git_root = dir.path().join("Git");
    touch(&git_root.join("cmd").join("git.exe"));
    touch(&git_root.join("bin").join("sh.exe"));
    let path_var = std::env::join_paths([git_root.join("cmd")]).unwrap();
    assert_eq!(
        find_windows_sh(&path_var, &[]),
        Some(git_root.join("bin").join("sh.exe"))
    );
}

#[test]
fn windows_sh_falls_back_to_install_roots_then_path() {
    let dir = TempDir::new().unwrap();
    let root = dir.path().join("Program Files").join("Git");
    touch(&root.join("usr").join("bin").join("sh.exe"));
    assert_eq!(
        find_windows_sh(OsStr::new(""), std::slice::from_ref(&root)),
        Some(root.join("usr").join("bin").join("sh.exe"))
    );

    let other = dir.path().join("tools");
    touch(&other.join("sh.exe"));
    let path_var = std::env::join_paths([&other]).unwrap();
    assert_eq!(find_windows_sh(&path_var, &[]), Some(other.join("sh.exe")));

    assert_eq!(find_windows_sh(OsStr::new(""), &[]), None);
}
