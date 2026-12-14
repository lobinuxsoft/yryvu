// SPDX-License-Identifier: AGPL-3.0-or-later

//! Entry points for the `cargo fuzz` targets in `crates/yryvu-bridge/fuzz`
//! (#525). Only built with the `fuzzing` feature. Each function feeds
//! arbitrary input to one parser of outside data; a panic is a bug.

/// `logs/HEAD` reflog text.
pub fn reflog(data: &str) {
    crate::repo::reflog::fuzz(data);
}

/// An mbox patch, as `apply_patch` reads it.
pub fn patch_mbox(data: &[u8]) {
    crate::repo::fuzz_mbox(data);
}

/// An OpenSSH `known_hosts` file.
pub fn known_hosts(data: &str) {
    crate::repo::remote::fuzz_known_hosts(data);
}

/// A custom theme's `theme.toml`, read for metadata and for layers.
pub fn theme_toml(data: &str) {
    let _ = crate::themes::schema::parse(data, "fuzz");
    let _ = crate::themes::schema::parse_layers(data);
}

/// A JSON body from a Gitea server.
pub fn gitea_wire(data: &[u8]) {
    crate::integrations::clients::fuzz_gitea_wire(data);
}

/// A JSON body from a GitLab server.
pub fn gitlab_wire(data: &[u8]) {
    crate::integrations::clients::fuzz_gitlab_wire(data);
}
