// SPDX-License-Identifier: AGPL-3.0-or-later

//! What Help → Report an Issue says about the machine.
//!
//! The report ends up in a public issue, so this returns only facts about
//! the build and the system. No host name, user name or path may be added.

use serde::Serialize;
use tauri::utils::{config::BundleType, platform::bundle_type};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportEnvironment {
    os: String,
    arch: &'static str,
    /// Desktop and session type, on Linux.
    desktop: Option<String>,
    webview: Option<String>,
    package: &'static str,
}

#[tauri::command]
pub fn report_environment() -> ReportEnvironment {
    ReportEnvironment {
        os: os_name(),
        arch: std::env::consts::ARCH,
        desktop: desktop(),
        webview: tauri::webview_version().ok(),
        package: package(bundle_type(), std::env::var_os("APPIMAGE").is_some()),
    }
}

#[cfg(target_os = "linux")]
fn os_name() -> String {
    ["/etc/os-release", "/usr/lib/os-release"]
        .iter()
        .find_map(|path| pretty_name(&std::fs::read_to_string(path).ok()?))
        .unwrap_or_else(|| "Linux".into())
}

#[cfg(windows)]
fn os_name() -> String {
    let v = windows_version::OsVersion::current();
    // Windows 11 still reports itself as 10.0; the build tells them apart.
    let name = if v.build >= 22000 { 11 } else { v.major };
    format!("Windows {name} (build {})", v.build)
}

#[cfg(not(any(target_os = "linux", windows)))]
fn os_name() -> String {
    std::env::consts::OS.into()
}

#[cfg(any(target_os = "linux", test))]
fn pretty_name(os_release: &str) -> Option<String> {
    let value = os_release
        .lines()
        .find_map(|line| line.strip_prefix("PRETTY_NAME="))?
        .trim()
        .trim_matches(['"', '\'']);
    (!value.is_empty()).then(|| value.to_owned())
}

fn desktop() -> Option<String> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let var = |name| std::env::var(name).ok().filter(|v| !v.is_empty());
    match (var("XDG_CURRENT_DESKTOP"), var("XDG_SESSION_TYPE")) {
        (Some(desktop), Some(session)) => Some(format!("{desktop} ({session})")),
        (desktop, session) => desktop.or(session),
    }
}

fn package(bundle: Option<BundleType>, appimage: bool) -> &'static str {
    match bundle {
        _ if appimage => "AppImage",
        Some(BundleType::AppImage) => "AppImage",
        Some(BundleType::Deb) => ".deb",
        Some(BundleType::Rpm) => ".rpm",
        Some(BundleType::Msi) => ".msi",
        Some(BundleType::Nsis) => ".exe installer",
        Some(BundleType::App | BundleType::Dmg) => ".app",
        None => "built from source",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_distribution_name() {
        let file = "NAME=\"Fedora\"\nVERSION_ID=43\nPRETTY_NAME=\"Fedora Linux 43 (KDE)\"\n";
        assert_eq!(pretty_name(file).as_deref(), Some("Fedora Linux 43 (KDE)"));
        assert_eq!(pretty_name("PRETTY_NAME=Arch").as_deref(), Some("Arch"));
        assert_eq!(pretty_name("NAME=x\nPRETTY_NAME=\"\""), None);
        assert_eq!(pretty_name(""), None);
    }

    #[test]
    fn names_the_package() {
        assert_eq!(package(Some(BundleType::Deb), false), ".deb");
        assert_eq!(package(Some(BundleType::Msi), false), ".msi");
        assert_eq!(package(None, true), "AppImage");
        assert_eq!(package(None, false), "built from source");
    }

    /// A new field here goes straight to a public issue: think twice.
    #[test]
    fn reports_only_the_agreed_fields() {
        let value = serde_json::to_value(report_environment()).unwrap();
        let mut keys: Vec<_> = value.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["arch", "desktop", "os", "package", "webview"]);
    }
}
