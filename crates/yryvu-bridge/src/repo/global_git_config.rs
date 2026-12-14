// SPDX-License-Identifier: AGPL-3.0-or-later

//! The few global Git settings Preferences > General edits, like
//! GitKraken: `core.autocrlf` (line endings) and `core.longpaths`
//! (Windows paths over 260 characters). They live in the user's global
//! `.gitconfig`, so every Git tool, the terminal included, agrees with
//! Yryvu. Only these keys can be written from here.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum GlobalGitConfigError {
    #[error("can't open your global Git config: {0}")]
    Open(#[source] git2::Error),
    #[error("can't change {key} in your global Git config: {source}")]
    Write {
        key: String,
        #[source]
        source: git2::Error,
    },
    #[error("`{0}` can't be changed from Yryvu")]
    NotAllowed(String),
    #[error("`{value}` is not a valid value for {key}")]
    InvalidValue { key: String, value: String },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct GlobalGitSettings {
    /// `true`, `false` or `input`; `None` when not set.
    pub autocrlf: Option<String>,
    pub longpaths: Option<bool>,
}

const AUTOCRLF: &str = "core.autocrlf";
const LONGPATHS: &str = "core.longpaths";

pub fn read_settings(config: &git2::Config) -> GlobalGitSettings {
    let autocrlf = config.get_string(AUTOCRLF).ok().map(|v| {
        // Git accepts yes/on/1 too; show them as the canonical value.
        match v.to_ascii_lowercase().as_str() {
            "input" => "input".to_string(),
            "true" | "yes" | "on" | "1" => "true".to_string(),
            _ => "false".to_string(),
        }
    });
    GlobalGitSettings {
        autocrlf,
        longpaths: config.get_bool(LONGPATHS).ok(),
    }
}

/// Set (`Some`) or remove (`None`) one allowed key in `config`.
pub fn write_setting(
    config: &mut git2::Config,
    key: &str,
    value: Option<&str>,
) -> Result<(), GlobalGitConfigError> {
    let write_err = |source| GlobalGitConfigError::Write {
        key: key.to_string(),
        source,
    };
    let invalid = |value: &str| GlobalGitConfigError::InvalidValue {
        key: key.to_string(),
        value: value.to_string(),
    };
    match (key, value) {
        (AUTOCRLF | LONGPATHS, None) => match config.remove(key) {
            Err(e) if e.code() == git2::ErrorCode::NotFound => Ok(()),
            other => other.map_err(write_err),
        },
        (AUTOCRLF, Some(v)) if matches!(v, "true" | "false" | "input") => {
            config.set_str(key, v).map_err(write_err)
        }
        (LONGPATHS, Some(v)) if matches!(v, "true" | "false") => {
            config.set_bool(key, v == "true").map_err(write_err)
        }
        (AUTOCRLF | LONGPATHS, Some(v)) => Err(invalid(v)),
        _ => Err(GlobalGitConfigError::NotAllowed(key.to_string())),
    }
}

/// The user's global config file, creating `~/.gitconfig` when there is
/// none yet (Git creates it the same way on the first `git config
/// --global`).
pub fn open_global() -> Result<git2::Config, GlobalGitConfigError> {
    if let Ok(path) = git2::Config::find_global() {
        return git2::Config::open(&path).map_err(GlobalGitConfigError::Open);
    }
    let home = home_dir().ok_or_else(|| {
        GlobalGitConfigError::Open(git2::Error::from_str("no home directory found"))
    })?;
    git2::Config::open(&home.join(".gitconfig")).map_err(GlobalGitConfigError::Open)
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn temp_config() -> (TempDir, git2::Config) {
        let dir = TempDir::new().unwrap();
        let cfg = git2::Config::open(&dir.path().join("gitconfig")).unwrap();
        (dir, cfg)
    }

    #[test]
    fn unset_values_read_as_none() {
        let (_d, cfg) = temp_config();
        assert_eq!(read_settings(&cfg), GlobalGitSettings::default());
    }

    #[test]
    fn writes_and_reads_back_allowed_keys() {
        let (_d, mut cfg) = temp_config();
        write_setting(&mut cfg, "core.autocrlf", Some("input")).unwrap();
        write_setting(&mut cfg, "core.longpaths", Some("true")).unwrap();
        let s = read_settings(&cfg.snapshot().unwrap());
        assert_eq!(s.autocrlf.as_deref(), Some("input"));
        assert_eq!(s.longpaths, Some(true));

        write_setting(&mut cfg, "core.autocrlf", None).unwrap();
        write_setting(&mut cfg, "core.autocrlf", None).unwrap();
        assert_eq!(read_settings(&cfg.snapshot().unwrap()).autocrlf, None);
    }

    #[test]
    fn canonicalises_git_boolean_spellings() {
        let (_d, mut cfg) = temp_config();
        cfg.set_str("core.autocrlf", "yes").unwrap();
        assert_eq!(
            read_settings(&cfg.snapshot().unwrap()).autocrlf.as_deref(),
            Some("true")
        );
    }

    #[test]
    fn refuses_other_keys_and_bad_values() {
        let (_d, mut cfg) = temp_config();
        assert!(matches!(
            write_setting(&mut cfg, "user.email", Some("x")),
            Err(GlobalGitConfigError::NotAllowed(_))
        ));
        assert!(matches!(
            write_setting(&mut cfg, "core.autocrlf", Some("maybe")),
            Err(GlobalGitConfigError::InvalidValue { .. })
        ));
        assert!(matches!(
            write_setting(&mut cfg, "core.longpaths", Some("input")),
            Err(GlobalGitConfigError::InvalidValue { .. })
        ));
    }
}
