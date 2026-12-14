// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { pinnedBranch, setPinnedBranch } from "../pinned-branch";

const REPO_A = "/repos/a";
const REPO_B = "/repos/b";

describe("pinned-branch state", () => {
  it("defaults to no pin", () => {
    expect(pinnedBranch("/repos/fresh")).toBeUndefined();
    expect(pinnedBranch(undefined)).toBeUndefined();
  });

  it("keeps one pin per repo, replacing the previous one", () => {
    setPinnedBranch(REPO_A, "refs/heads/main");
    setPinnedBranch(REPO_A, "refs/remotes/origin/dev");
    expect(pinnedBranch(REPO_A)).toBe("refs/remotes/origin/dev");
    expect(pinnedBranch(REPO_B)).toBeUndefined();
    setPinnedBranch(REPO_A, null);
  });

  it("persists sparsely and clears on unpin", () => {
    setPinnedBranch(REPO_B, "refs/heads/feature");
    expect(JSON.parse(localStorage.getItem("yryvu.pinnedBranch")!)).toEqual({
      [REPO_B]: "refs/heads/feature",
    });
    setPinnedBranch(REPO_B, null);
    expect(pinnedBranch(REPO_B)).toBeUndefined();
    expect(JSON.parse(localStorage.getItem("yryvu.pinnedBranch")!)).toEqual({});
  });
});
