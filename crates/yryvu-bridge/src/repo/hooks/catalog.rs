// SPDX-License-Identifier: AGPL-3.0-or-later

//! The client-side hooks Git runs, in the order a user meets them, each
//! with the starter script the "Add" button writes. Templates are POSIX
//! `sh` so they run unchanged on Linux, macOS and Git for Windows (which
//! runs hooks through its bundled `sh`).

pub struct KnownHook {
    pub name: &'static str,
    pub template: &'static str,
}

macro_rules! hook {
    ($name:literal) => {
        KnownHook {
            name: $name,
            template: include_str!(concat!("templates/", $name, ".sh")),
        }
    };
}

pub const KNOWN_HOOKS: &[KnownHook] = &[
    hook!("pre-commit"),
    hook!("prepare-commit-msg"),
    hook!("commit-msg"),
    hook!("post-commit"),
    hook!("pre-merge-commit"),
    hook!("post-merge"),
    hook!("pre-rebase"),
    hook!("post-rewrite"),
    hook!("post-checkout"),
    hook!("pre-push"),
    hook!("pre-auto-gc"),
    hook!("applypatch-msg"),
    hook!("pre-applypatch"),
    hook!("post-applypatch"),
];

pub fn find(name: &str) -> Option<&'static KnownHook> {
    KNOWN_HOOKS.iter().find(|h| h.name == name)
}

/// The template as it should land on disk: LF line endings even when the
/// source was checked out with CRLF (a `\r` breaks the `#!/bin/sh` line).
pub fn normalized_template(hook: &KnownHook) -> String {
    hook.template.replace("\r\n", "\n")
}
