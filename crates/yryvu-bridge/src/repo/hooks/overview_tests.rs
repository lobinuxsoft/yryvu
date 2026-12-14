// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::{Path, PathBuf};

use tempfile::TempDir;

use super::catalog::KNOWN_HOOKS;
use super::overview::HookState;
use super::*;

fn init_repo() -> TempDir {
    let dir = TempDir::new().unwrap();
    git2::Repository::init(dir.path()).unwrap();
    dir
}

fn hooks_dir(repo: &Path) -> PathBuf {
    repo.join(".git").join("hooks")
}

fn write(repo: &Path, name: &str, body: &str, exec: bool) {
    let dir = hooks_dir(repo);
    std::fs::create_dir_all(&dir).unwrap();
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
}

fn state_of(overview: &HooksOverview, name: &str) -> HookState {
    overview
        .hooks
        .iter()
        .find(|h| h.name == name)
        .unwrap_or_else(|| panic!("{name} missing from overview"))
        .state
}

#[test]
fn fresh_repo_lists_every_known_hook_as_missing() {
    let repo = init_repo();
    let o = hooks_overview(repo.path()).unwrap();
    assert_eq!(o.hooks.len(), KNOWN_HOOKS.len());
    assert!(o
        .hooks
        .iter()
        .all(|h| h.known && h.state == HookState::Missing));
    assert!(!o.custom_dir);
    assert_eq!(o.manager, None);
}

#[test]
fn overview_reports_active_disabled_and_unknown_scripts() {
    let repo = init_repo();
    write(repo.path(), "pre-commit", "#!/bin/sh\nexit 0\n", true);
    write(
        repo.path(),
        "pre-push.disabled",
        "#!/bin/sh\nexit 0\n",
        true,
    );
    write(repo.path(), "my-helper", "#!/bin/sh\n", true);
    let o = hooks_overview(repo.path()).unwrap();
    assert_eq!(state_of(&o, "pre-commit"), HookState::Active);
    assert_eq!(state_of(&o, "pre-push"), HookState::Disabled);
    assert_eq!(state_of(&o, "commit-msg"), HookState::Missing);
    let extra = o.hooks.iter().find(|h| h.name == "my-helper").unwrap();
    assert!(!extra.known);
    assert_eq!(extra.state, HookState::Active);
    assert_eq!(o.hooks.last().unwrap().name, "my-helper");
}

#[cfg(unix)]
#[test]
fn script_without_exec_bit_is_flagged_and_can_be_fixed() {
    let repo = init_repo();
    write(repo.path(), "commit-msg", "#!/bin/sh\nexit 0\n", false);
    let o = hooks_overview(repo.path()).unwrap();
    assert_eq!(state_of(&o, "commit-msg"), HookState::NotExecutable);
    make_hook_executable(repo.path(), "commit-msg").unwrap();
    let o = hooks_overview(repo.path()).unwrap();
    assert_eq!(state_of(&o, "commit-msg"), HookState::Active);
}

#[test]
fn make_executable_on_missing_hook_is_not_found() {
    let repo = init_repo();
    let err = make_hook_executable(repo.path(), "pre-commit").unwrap_err();
    assert!(matches!(err, HooksError::NotFound { .. }));
}

#[test]
fn install_writes_template_and_refuses_to_overwrite() {
    let repo = init_repo();
    let path = install_hook_template(repo.path(), "pre-push").unwrap();
    let body = std::fs::read_to_string(&path).unwrap();
    assert!(body.starts_with("#!/bin/sh\n"));
    assert!(!body.contains('\r'));
    let o = hooks_overview(repo.path()).unwrap();
    assert_eq!(state_of(&o, "pre-push"), HookState::Active);

    let err = install_hook_template(repo.path(), "pre-push").unwrap_err();
    assert!(matches!(err, HooksError::AlreadyExists { .. }));

    set_hook_enabled(repo.path(), "pre-push", false).unwrap();
    let err = install_hook_template(repo.path(), "pre-push").unwrap_err();
    assert!(matches!(err, HooksError::AlreadyExists { .. }));
}

#[test]
fn install_creates_a_missing_hooks_dir() {
    let repo = init_repo();
    std::fs::remove_dir_all(hooks_dir(repo.path())).unwrap();
    install_hook_template(repo.path(), "post-merge").unwrap();
    assert!(hooks_dir(repo.path()).join("post-merge").is_file());
}

#[test]
fn install_rejects_names_git_does_not_run() {
    let repo = init_repo();
    for name in ["my-helper", "../evil", "pre-commit.sample"] {
        let err = install_hook_template(repo.path(), name).unwrap_err();
        assert!(matches!(err, HooksError::UnknownHook { .. }), "{name}");
    }
}

#[test]
fn path_like_names_are_rejected_everywhere() {
    let repo = init_repo();
    for name in ["../x", "a/b", "a\\b", ".hidden", "", "x..y"] {
        assert!(matches!(
            set_hook_enabled(repo.path(), name, false),
            Err(HooksError::InvalidName { .. })
        ));
        assert!(matches!(
            hook_script_path(repo.path(), name),
            Err(HooksError::InvalidName { .. })
        ));
        assert!(matches!(
            make_hook_executable(repo.path(), name),
            Err(HooksError::InvalidName { .. })
        ));
    }
    assert!(validate_name("pre-commit.legacy").is_ok());
}

#[test]
fn custom_hooks_path_is_reported() {
    let repo = init_repo();
    let r = git2::Repository::open(repo.path()).unwrap();
    r.config()
        .unwrap()
        .set_str("core.hooksPath", ".githooks")
        .unwrap();
    let o = hooks_overview(repo.path()).unwrap();
    assert!(o.custom_dir);
    assert!(o.dir.ends_with(".githooks"));
    install_hook_template(repo.path(), "pre-commit").unwrap();
    assert!(repo.path().join(".githooks").join("pre-commit").is_file());
}

#[test]
fn detects_hook_managers() {
    let repo = init_repo();
    write(repo.path(), "pre-commit", "#!/bin/sh\n# File generated by pre-commit: https://pre-commit.com\nINSTALL_PYTHON=/usr/bin/python3\n", true);
    assert_eq!(
        hooks_overview(repo.path()).unwrap().manager.as_deref(),
        Some("pre-commit")
    );

    let repo = init_repo();
    write(
        repo.path(),
        "pre-push",
        "#!/bin/sh\ncall_lefthook run \"pre-push\" \"$@\"\n",
        true,
    );
    assert_eq!(
        hooks_overview(repo.path()).unwrap().manager.as_deref(),
        Some("lefthook")
    );

    let repo = init_repo();
    let r = git2::Repository::open(repo.path()).unwrap();
    r.config()
        .unwrap()
        .set_str("core.hooksPath", ".husky/_")
        .unwrap();
    assert_eq!(
        hooks_overview(repo.path()).unwrap().manager.as_deref(),
        Some("Husky")
    );
}

#[test]
fn every_template_is_a_posix_sh_script_with_lf_endings() {
    for hook in KNOWN_HOOKS {
        assert!(hook.template.starts_with("#!/bin/sh\n"), "{}", hook.name);
        assert!(!hook.template.contains('\r'), "{}", hook.name);
        assert!(hook.template.contains("Added by Yryvu"), "{}", hook.name);
    }
}

#[test]
fn set_hooks_path_stores_relative_folder_and_can_reset() {
    let repo = init_repo();
    let folder = repo.path().join("tools").join("hooks");
    std::fs::create_dir_all(&folder).unwrap();
    set_hooks_path(repo.path(), Some(&folder)).unwrap();
    let r = git2::Repository::open(repo.path()).unwrap();
    let cfg = r.config().unwrap().snapshot().unwrap();
    assert_eq!(cfg.get_str("core.hooksPath").unwrap(), "tools/hooks");
    assert!(hooks_overview(repo.path()).unwrap().custom_dir);

    set_hooks_path(repo.path(), None).unwrap();
    set_hooks_path(repo.path(), None).unwrap();
    assert!(!hooks_overview(repo.path()).unwrap().custom_dir);
}
