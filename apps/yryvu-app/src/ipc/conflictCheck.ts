// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/// Mirrors `yryvu_bridge::repo::conflict_check::ConflictCheck`.
export interface ConflictCheck {
  /// The checked-out branch.
  branch: string;
  /// What it was compared with (`origin/main` or `main`).
  target: string;
  /// Files that would conflict; empty when the merge is clean.
  paths: string[];
}

/// Would merging the checked-out branch into its target conflict? The
/// merge runs in memory; nothing in the repo changes. `null` when there
/// is nothing to check (detached HEAD, excluded branch, no target).
export function checkBranchConflicts(
  repoPath: string,
  targets: string[],
  excluded: string[],
): Promise<ConflictCheck | null> {
  return invoke<ConflictCheck | null>("check_branch_conflicts", {
    repoPath,
    targets,
    excluded,
  });
}
