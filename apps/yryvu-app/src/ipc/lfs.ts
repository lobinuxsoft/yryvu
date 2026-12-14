// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/// Mirrors `yryvu_bridge::repo::lfs::LfsStatus`.
export interface LfsStatus {
  /// `git lfs version` output, or null when git-lfs isn't installed.
  version: string | null;
  /// Whether the repository's hooks call git-lfs (`git lfs install --local`).
  initialized: boolean;
  /// Patterns the root `.gitattributes` sends through LFS.
  patterns: string[];
}

export function lfsStatus(repoPath: string): Promise<LfsStatus> {
  return invoke<LfsStatus>("lfs_status", { repoPath });
}

/// Install the git-lfs hooks in this repository only.
export function lfsInstall(repoPath: string): Promise<void> {
  return invoke<void>("lfs_install", { repoPath });
}

/// Track `pattern` with LFS (adds it to `.gitattributes`).
export function lfsTrack(repoPath: string, pattern: string): Promise<void> {
  return invoke<void>("lfs_track", { repoPath, pattern });
}

/// Stop tracking `pattern` with LFS (removes it from `.gitattributes`).
export function lfsUntrack(repoPath: string, pattern: string): Promise<void> {
  return invoke<void>("lfs_untrack", { repoPath, pattern });
}

/// Download the LFS files of the current checkout.
export function lfsPull(repoPath: string): Promise<void> {
  return invoke<void>("lfs_pull", { repoPath });
}

/// The toolbar LFS commands. Fetch, pull and push use the current
/// branch's remote.
export type LfsAction = "fetch" | "checkout" | "pull" | "push" | "prune";

export function lfsRun(repoPath: string, action: LfsAction): Promise<void> {
  return invoke<void>("lfs_run", { repoPath, action });
}
