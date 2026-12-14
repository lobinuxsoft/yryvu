// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";

import { createDialogOpeners } from "../dialogs";
import { createBranchOpsState } from "../state";

function setup() {
  return createRoot(() => {
    const state = createBranchOpsState();
    return { state, openers: createDialogOpeners(state) };
  });
}

describe("openWorktreeAddDialog", () => {
  it("opens blank on a new branch with no arguments (sidebar + button)", () => {
    const { state, openers } = setup();
    state.setDialogNameInput("stale");
    state.setWorktreeBase("stale");
    state.setWorktreeCreateBranch(false);
    openers.openWorktreeAddDialog();
    expect(state.dialog()).toEqual({ kind: "worktree-add" });
    expect(state.dialogNameInput()).toBe("");
    expect(state.worktreeBase()).toBe("");
    expect(state.worktreeCreateBranch()).toBe(true);
  });

  it("pre-fills an existing branch from the branch menu", () => {
    const { state, openers } = setup();
    openers.openWorktreeAddDialog({ branch: "feature/x" });
    expect(state.dialogNameInput()).toBe("feature/x");
    expect(state.worktreeCreateBranch()).toBe(false);
    expect(state.worktreeBase()).toBe("");
  });

  it("pre-fills a base commit from the graph menu", () => {
    const { state, openers } = setup();
    openers.openWorktreeAddDialog({ base: "abc1234" });
    expect(state.worktreeCreateBranch()).toBe(true);
    expect(state.worktreeBase()).toBe("abc1234");
    expect(state.dialogNameInput()).toBe("");
  });
});
