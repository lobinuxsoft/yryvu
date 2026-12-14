// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import type { HookStatus } from "../../../../../ipc";
import {
  HOOK_DESCRIPTIONS,
  STATE_LABELS,
  actionsFor,
  activeCount,
} from "../model";

const hook = (over: Partial<HookStatus>): HookStatus => ({
  name: "pre-commit",
  state: "missing",
  known: true,
  path: null,
  ...over,
});

describe("git hooks panel model", () => {
  it("offers a template only for missing hooks Git knows", () => {
    expect(actionsFor(hook({ state: "missing" }))).toEqual(["add"]);
    expect(actionsFor(hook({ state: "missing", known: false }))).toEqual([]);
  });

  it("offers toggle and open for active and disabled hooks", () => {
    expect(actionsFor(hook({ state: "active" }))).toEqual(["toggle", "open"]);
    expect(actionsFor(hook({ state: "disabled" }))).toEqual(["toggle", "open"]);
  });

  it("offers the exec-bit fix for scripts Git would skip", () => {
    expect(actionsFor(hook({ state: "notExecutable" }))).toEqual([
      "makeExecutable",
      "open",
    ]);
  });

  it("counts only active hooks", () => {
    expect(
      activeCount([
        hook({ state: "active" }),
        hook({ state: "disabled" }),
        hook({ state: "notExecutable" }),
        hook({ state: "active", known: false }),
      ]),
    ).toBe(2);
  });

  it("describes every hook that has a template", () => {
    const templated = [
      "pre-commit", "prepare-commit-msg", "commit-msg", "post-commit",
      "pre-merge-commit", "post-merge", "pre-rebase", "post-rewrite",
      "post-checkout", "pre-push", "pre-auto-gc", "applypatch-msg",
      "pre-applypatch", "post-applypatch",
    ];
    expect(Object.keys(HOOK_DESCRIPTIONS).sort()).toEqual([...templated].sort());
    for (const label of Object.values(STATE_LABELS)) expect(label).not.toBe("");
  });
});
