// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HookState, HookStatus } from "../../../../ipc";

/** What a hook does, in a line, shown under its name. */
export const HOOK_DESCRIPTIONS: Record<string, string> = {
  "pre-commit":
    "Before a commit is created. Exit non-zero to stop it (lint, tests, conflict markers).",
  "prepare-commit-msg":
    "Fills in the commit message before the editor opens (e.g. the issue number).",
  "commit-msg": "Checks the finished commit message. Exit non-zero to reject it.",
  "post-commit": "After a commit is made. Notifications and bookkeeping.",
  "pre-merge-commit": "Before a merge commit is created. Exit non-zero to stop it.",
  "post-merge": "After a merge or pull updates the working tree.",
  "pre-rebase": "Before a rebase starts. Exit non-zero to refuse it.",
  "post-rewrite": "After amend or rebase rewrites commits.",
  "post-checkout": "After switching branches or checking out files.",
  "pre-push": "Before a push. Exit non-zero to cancel it.",
  "pre-auto-gc": "Before Git's automatic cleanup runs.",
  "applypatch-msg": "Checks the message of a patch applied with git am.",
  "pre-applypatch": "After git am applies a patch, before it commits.",
  "post-applypatch": "After git am commits a patch.",
};

export type HookAction = "add" | "toggle" | "makeExecutable" | "open";

/** Buttons a row offers for its state, in display order. */
export function actionsFor(hook: Pick<HookStatus, "state" | "known">): HookAction[] {
  switch (hook.state) {
    case "missing":
      return hook.known ? ["add"] : [];
    case "notExecutable":
      return ["makeExecutable", "open"];
    case "active":
    case "disabled":
      return ["toggle", "open"];
  }
}

export const STATE_LABELS: Record<HookState, string> = {
  active: "Active",
  disabled: "Disabled",
  notExecutable: "Not executable",
  missing: "Not set",
};

/** Count of hooks that actually run, for the summary line. */
export function activeCount(hooks: HookStatus[]): number {
  return hooks.filter((h) => h.state === "active").length;
}
