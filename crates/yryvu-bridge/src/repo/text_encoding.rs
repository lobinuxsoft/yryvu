// SPDX-License-Identifier: AGPL-3.0-or-later

//! Per-repository text encoding for showing file contents
//! (Preferences > Encoding).
//!
//! The choice lives in the repository's own `.git/config` as
//! `gui.encoding`, the key `git gui` already uses for the same purpose,
//! so it travels with the repo and other Git tools agree with it.
//!
//! Only display is affected: diffs, the file view and blame. Hunk and
//! line staging read the diff as raw bytes ([`LineText::Raw`]), so the
//! patch it rebuilds matches the file whatever its encoding, and a wrong
//! pick can never rewrite a file.
//!
//! UTF-16 is left out: libgit2 treats UTF-16 files as binary, so there is
//! no text diff to decode.

use std::borrow::Cow;
use std::path::Path;

use encoding_rs::{Encoding, UTF_8};
use serde::Serialize;

use super::common::{git2_err, open_git2};
use crate::backend::BackendError;

/// Git config key that holds the choice.
const CONFIG_KEY: &str = "gui.encoding";

/// One entry of the Encoding selector.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct TextEncodingOption {
    /// encoding_rs canonical name, written to `gui.encoding`.
    pub name: &'static str,
    /// What the selector shows.
    pub label: &'static str,
}

const fn opt(name: &'static str, label: &'static str) -> TextEncodingOption {
    TextEncodingOption { name, label }
}

/// The encodings offered, UTF-8 first.
pub const ENCODINGS: &[TextEncodingOption] = &[
    opt("UTF-8", "Unicode (UTF-8)"),
    opt("windows-1252", "Western (Windows-1252, ISO-8859-1)"),
    opt("ISO-8859-15", "Western (ISO-8859-15)"),
    opt("macintosh", "Western (Mac Roman)"),
    opt("ISO-8859-14", "Celtic (ISO-8859-14)"),
    opt("windows-1250", "Central European (Windows-1250)"),
    opt("ISO-8859-2", "Central European (ISO-8859-2)"),
    opt("ISO-8859-16", "South-Eastern European (ISO-8859-16)"),
    opt("ISO-8859-3", "South European (ISO-8859-3)"),
    opt("ISO-8859-4", "Baltic (ISO-8859-4)"),
    opt("ISO-8859-13", "Baltic (ISO-8859-13)"),
    opt("windows-1257", "Baltic (Windows-1257)"),
    opt("ISO-8859-10", "Nordic (ISO-8859-10)"),
    opt("windows-1251", "Cyrillic (Windows-1251)"),
    opt("ISO-8859-5", "Cyrillic (ISO-8859-5)"),
    opt("KOI8-R", "Cyrillic (KOI8-R)"),
    opt("KOI8-U", "Cyrillic (KOI8-U)"),
    opt("IBM866", "Cyrillic (CP866)"),
    opt("x-mac-cyrillic", "Cyrillic (Mac)"),
    opt("windows-1253", "Greek (Windows-1253)"),
    opt("ISO-8859-7", "Greek (ISO-8859-7)"),
    opt("windows-1254", "Turkish (Windows-1254)"),
    opt("windows-1255", "Hebrew (Windows-1255)"),
    opt("ISO-8859-8", "Hebrew (ISO-8859-8)"),
    opt("windows-1256", "Arabic (Windows-1256)"),
    opt("ISO-8859-6", "Arabic (ISO-8859-6)"),
    opt("windows-1258", "Vietnamese (Windows-1258)"),
    opt("windows-874", "Thai (Windows-874)"),
    opt("Shift_JIS", "Japanese (Shift_JIS)"),
    opt("EUC-JP", "Japanese (EUC-JP)"),
    opt("ISO-2022-JP", "Japanese (ISO-2022-JP)"),
    opt("EUC-KR", "Korean (EUC-KR)"),
    opt("GBK", "Chinese Simplified (GBK)"),
    opt("gb18030", "Chinese Simplified (GB18030)"),
    opt("Big5", "Chinese Traditional (Big5)"),
];

/// The offered encoding a label names, or `None` for an unknown label
/// or one that isn't offered (UTF-16, `replacement`).
fn offered(label: &str) -> Option<&'static Encoding> {
    let enc = Encoding::for_label(label.trim().as_bytes())?;
    ENCODINGS
        .iter()
        .any(|o| o.name == enc.name())
        .then_some(enc)
}

/// The encoding to show this repository's files in: its `gui.encoding`
/// when that names an offered encoding, UTF-8 otherwise.
pub fn repo_encoding(repo: &git2::Repository) -> &'static Encoding {
    repo.config()
        .ok()
        .and_then(|c| c.get_string(CONFIG_KEY).ok())
        .and_then(|v| offered(&v))
        .unwrap_or(UTF_8)
}

/// Decode `bytes` for display. UTF-8 stays exactly as before (lossy, no
/// BOM handling); other encodings go through encoding_rs.
pub fn decode<'a>(enc: &'static Encoding, bytes: &'a [u8]) -> Cow<'a, str> {
    if enc == UTF_8 {
        String::from_utf8_lossy(bytes)
    } else {
        enc.decode_without_bom_handling(bytes).0
    }
}

/// How diff line bytes become text.
#[derive(Clone, Copy, Debug)]
pub enum LineText {
    /// For showing: decode with the repository's encoding.
    Display(&'static Encoding),
    /// For rebuilding a patch: one char per byte, so
    /// [`chars_as_bytes`] gives back exactly the bytes Git has.
    Raw,
}

impl LineText {
    pub fn decode<'a>(self, bytes: &'a [u8]) -> Cow<'a, str> {
        match self {
            Self::Display(enc) => decode(enc, bytes),
            Self::Raw => Cow::Owned(bytes_as_chars(bytes)),
        }
    }
}

/// Each byte as the char with the same value (U+0000 to U+00FF).
pub fn bytes_as_chars(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| char::from(b)).collect()
}

/// Inverse of [`bytes_as_chars`]. Fails on a char above U+00FF, which
/// only text that didn't come from [`bytes_as_chars`] can hold.
pub fn chars_as_bytes(text: &str) -> Result<Vec<u8>, BackendError> {
    text.chars()
        .map(u8::try_from)
        .collect::<Result<_, _>>()
        .map_err(|_| BackendError::Git(anyhow::anyhow!("patch text holds a non-byte character")))
}

/// Canonical name of the repository's display encoding.
pub fn get_repo_encoding(repo_path: &Path) -> Result<String, BackendError> {
    let repo = open_git2(repo_path)?;
    Ok(repo_encoding(&repo).name().to_string())
}

/// Store `name` as the repository's display encoding. UTF-8 removes the
/// local key instead of writing it, so the repo's config stays as Git
/// would leave it. Names outside [`ENCODINGS`] are refused.
pub fn set_repo_encoding(repo_path: &Path, name: &str) -> Result<(), BackendError> {
    let enc = offered(name)
        .ok_or_else(|| BackendError::Git(anyhow::anyhow!("unsupported text encoding '{name}'")))?;
    let repo = open_git2(repo_path)?;
    let mut local = repo
        .config()
        .and_then(|c| c.open_level(git2::ConfigLevel::Local))
        .map_err(git2_err)?;
    if enc == UTF_8 {
        match local.remove(CONFIG_KEY) {
            Err(e) if e.code() != git2::ErrorCode::NotFound => Err(git2_err(e)),
            _ => Ok(()),
        }
    } else {
        local.set_str(CONFIG_KEY, enc.name()).map_err(git2_err)
    }
}
