// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import type { BranchInfo } from "../../ipc";
import { setRepoPathRaw } from "../../state/repo-base";
import { pinnedBranch, setPinnedBranch } from "../../state/pinned-branch";
import { pinMenuItem } from "../menus/pin";

const REPO = "/repos/pin-menu";

function branch(name: string, full_name: string): BranchInfo {
  return {
    name,
    full_name,
    kind: "local",
    tip_sha: "0".repeat(40),
    is_head: false,
    upstream: null,
    ahead: 0,
    behind: 0,
  } as BranchInfo;
}

function select(item: ReturnType<typeof pinMenuItem>) {
  if ("onSelect" in item && item.onSelect) void item.onSelect();
}

describe("pinMenuItem", () => {
  it("pins, relabels, and unpins the same branch", () => {
    setRepoPathRaw(REPO);
    const main = branch("main", "refs/heads/main");
    const first = pinMenuItem(main);
    expect("label" in first && first.label).toBe("Pin 'main' to left");
    select(first);
    expect(pinnedBranch(REPO)).toBe("refs/heads/main");

    const second = pinMenuItem(main);
    expect("label" in second && second.label).toBe("Unpin 'main' from left");
    select(second);
    expect(pinnedBranch(REPO)).toBeUndefined();
  });

  it("pinning another branch replaces the pin", () => {
    setRepoPathRaw(REPO);
    setPinnedBranch(REPO, "refs/heads/main");
    select(pinMenuItem(branch("origin/dev", "refs/remotes/origin/dev")));
    expect(pinnedBranch(REPO)).toBe("refs/remotes/origin/dev");
    setPinnedBranch(REPO, null);
  });
});
