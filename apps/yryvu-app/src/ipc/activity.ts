// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/// Mirrors `yryvu_bridge::repo::activity::ActivityKind`.
export type ActivityKind =
  | "commit"
  | "merge"
  | "checkout"
  | "pull"
  | "fetch"
  | "push"
  | "rebase"
  | "reset"
  | "branchCreated"
  | "clone";

/// Mirrors `yryvu_bridge::repo::activity::ActivityEntry`.
export interface ActivityEntry {
  kind: ActivityKind;
  /// Unix seconds.
  time: number;
  authorName: string;
  authorEmail: string;
  sha: string | null;
  refs: string[];
  summary: string;
}

export interface ActivityPage {
  entries: ActivityEntry[];
  truncated: boolean;
}

/// Activity timeline (#23): commits and reflog operations between
/// `since` and `until` (unix seconds), newest first.
export function getActivity(
  repoPath: string,
  since: number,
  until: number,
  limit: number,
): Promise<ActivityPage> {
  return invoke<ActivityPage>("get_activity", { repoPath, since, until, limit });
}
