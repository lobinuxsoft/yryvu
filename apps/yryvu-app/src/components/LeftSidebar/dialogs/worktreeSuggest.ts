// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BranchInfo, WorktreeInfo } from "../../../ipc";

/// Folder name suggested inside a picked parent: `<repo>-<branch>`, with
/// `/` in branch names flattened so `feature/x` doesn't nest folders.
export function suggestWorktreeDir(
  parent: string,
  repoPath: string,
  branch: string,
): string {
  const sep = parent.includes("\\") && !parent.includes("/") ? "\\" : "/";
  const repoName = repoPath.split(/[\\/]/).filter(Boolean).pop() ?? "worktree";
  const leaf = branch.trim().replace(/[\\/]+/g, "-") || "worktree";
  return `${parent.replace(/[\\/]+$/, "")}${sep}${repoName}-${leaf}`;
}

/// Local branches that can be checked out in a new worktree: Git refuses
/// a branch already checked out in any worktree (including the main one).
export function checkoutableBranches(
  branches: BranchInfo[],
  worktrees: WorktreeInfo[],
): string[] {
  const taken = new Set(worktrees.map((w) => w.branch));
  return branches
    .filter((b) => b.kind === "local" && !b.is_head && !taken.has(b.name))
    .map((b) => b.name);
}
