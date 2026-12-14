// SPDX-License-Identifier: AGPL-3.0-or-later

//! Export and import of a keyboard shortcuts profile (#108). The path
//! comes from a save or open dialog the user just answered; the frontend
//! builds and checks the profile's contents, so this side only guards
//! the file itself.

use std::fs;
use std::path::Path;

/// A profile is a few kilobytes; anything far larger is not one.
pub const MAX_PROFILE_BYTES: u64 = 1024 * 1024;

/// Write an exported profile. Refuses text that isn't JSON, so a bug on
/// the other side can't leave a broken file behind.
pub fn write(path: &Path, contents: &str) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(contents)
        .map_err(|e| format!("not a valid profile: {e}"))?;
    fs::write(path, contents).map_err(|e| format!("could not write {}: {e}", path.display()))
}

/// Read a profile for import.
pub fn read(path: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| format!("could not read {}: {e}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("{} is not a file", path.display()));
    }
    if meta.len() > MAX_PROFILE_BYTES {
        return Err(format!(
            "{} is too large to be a shortcuts profile",
            path.display()
        ));
    }
    fs::read_to_string(path).map_err(|e| format!("could not read {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_a_profile() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shortcuts.json");
        let text = "{\"version\":1,\"keybindings\":{\"tabs.new\":[\"CmdOrCtrl+Shift+N\"]}}\n";
        write(&path, text).unwrap();
        assert_eq!(read(&path).unwrap(), text);
    }

    #[test]
    fn refuses_to_write_text_that_is_not_json() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shortcuts.json");
        assert!(write(&path, "not json").is_err());
        assert!(!path.exists());
    }

    #[test]
    fn refuses_to_read_a_directory_or_a_huge_file() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read(dir.path()).is_err());
        let big = dir.path().join("big.json");
        fs::write(&big, vec![b' '; (MAX_PROFILE_BYTES + 1) as usize]).unwrap();
        assert!(read(&big).unwrap_err().contains("too large"));
    }

    #[test]
    fn keybindings_default_to_empty_for_older_files() {
        let prefs: crate::preferences::Preferences =
            serde_json::from_str("{\"version\":1}").unwrap();
        assert!(prefs.keybindings.is_empty());
    }
}
