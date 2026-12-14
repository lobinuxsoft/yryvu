// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/// Mirrors `yryvu_bridge::repo::text_encoding::TextEncodingOption`.
export interface TextEncodingOption {
  /// Canonical name, stored in the repo's `gui.encoding`.
  name: string;
  /// What the selector shows.
  label: string;
}

/// The encodings Preferences > Encoding offers, UTF-8 first.
export function textEncodings(): Promise<TextEncodingOption[]> {
  return invoke<TextEncodingOption[]>("text_encodings");
}

/// The encoding this repository's files are shown in (`UTF-8` unless
/// the repo's `gui.encoding` says otherwise).
export function getRepoEncoding(repoPath: string): Promise<string> {
  return invoke<string>("get_repo_encoding", { repoPath });
}

/// Show this repository's files in `name`. `UTF-8` removes the setting.
export function setRepoEncoding(repoPath: string, name: string): Promise<void> {
  return invoke<void>("set_repo_encoding", { repoPath, name });
}
