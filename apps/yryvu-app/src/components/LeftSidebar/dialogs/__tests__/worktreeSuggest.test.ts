// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import type { BranchInfo, WorktreeInfo } from "../../../../ipc";
import { checkoutableBranches, suggestWorktreeDir } from "../worktreeSuggest";

function branch(name: string, kind: "local" | "remote" = "local", isHead = false) {
  return { name, kind, is_head: isHead } as BranchInfo;
}
function worktree(branchName: string) {
  return { branch: branchName } as WorktreeInfo;
}

describe("suggestWorktreeDir", () => {
  it("joins parent, repo name and a flattened branch", () => {
    expect(suggestWorktreeDir("/home/u/wt/", "/home/u/code/yryvu", "feature/x")).toBe(
      "/home/u/wt/yryvu-feature-x",
    );
  });

  it("falls back to 'worktree' with no branch yet", () => {
    expect(suggestWorktreeDir("/tmp", "/r/repo", "  ")).toBe("/tmp/repo-worktree");
  });

  it("keeps Windows separators", () => {
    expect(suggestWorktreeDir("C:\\wt", "C:\\code\\repo", "fix/a")).toBe(
      "C:\\wt\\repo-fix-a",
    );
  });
});

describe("checkoutableBranches", () => {
  it("drops HEAD, remotes and branches checked out in a worktree", () => {
    const out = checkoutableBranches(
      [
        branch("main", "local", true),
        branch("dev"),
        branch("busy"),
        branch("origin/dev", "remote"),
      ],
      [worktree("main"), worktree("busy")],
    );
    expect(out).toEqual(["dev"]);
  });
});
