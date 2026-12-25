// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRoot } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({ stashes: 0, changed: 0 }));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  invoke: async (command: string) => {
    if (command === "stash_count") return backend.stashes;
    if (command === "list_branches") return [];
    if (command === "working_tree_status") {
      const change = (_: unknown, i: number) => ({ path: `file-${i}`, status: "modified" });
      return { unstaged: Array.from({ length: backend.changed }, change), staged: [] };
    }
    // The rest of the state asks for more; none of it matters here.
    return new Promise(() => {});
  },
}));

import { setWorkingTreeNonce } from "../../../state/refresh";
import { setRepoPathRaw } from "../../../state/repo-base";
import { useToolbarData } from "../useToolbarData";

let dispose: (() => void) | undefined;

/** The toolbar data once a repository in the given state has loaded. */
async function toolbarFor(repo: { stashes: number; changed: number }) {
  Object.assign(backend, repo);
  setRepoPathRaw("/repo");
  setWorkingTreeNonce((n) => n + 1);
  const data = createRoot((d) => {
    dispose = d;
    return useToolbarData();
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return data;
}

describe("the Stash button", () => {
  afterEach(() => dispose?.());

  it("works on the first stash of a repository", async () => {
    const data = await toolbarFor({ stashes: 0, changed: 2 });
    expect(data.canStash()).toBe(true);
    expect(data.stashEntries()).toBe(0);
  });

  it("is off with nothing to stash, whatever is already stashed", async () => {
    const data = await toolbarFor({ stashes: 3, changed: 0 });
    expect(data.canStash()).toBe(false);
    expect(data.stashEntries()).toBe(3);
  });
});
