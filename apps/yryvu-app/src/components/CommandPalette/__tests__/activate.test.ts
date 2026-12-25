// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";

/** Backend stand-in: records every command the palette runs. */
const backend = vi.hoisted(() => ({
  calls: [] as { command: string; args: Record<string, unknown> }[],
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  invoke: async (command: string, args: Record<string, unknown>) => {
    backend.calls.push({ command, args });
    // The rest of the state asks for more; none of it matters here.
    if (!command.startsWith("checkout_")) await new Promise(() => {});
  },
}));

vi.mock("../../Notifications", () => ({
  notify: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

import type { SearchHit } from "../../../ipc";
import {
  clearPendingRefNav,
  clearSelection,
  inspectorMode,
  pendingRefNav,
  selectedShas,
  setInspectorMode,
  workdirSelected,
} from "../../../state";
import { setRepoPathRaw } from "../../../state/repo-base";
import { commandPalette } from "../state";

const OID = "0123456789abcdef0123456789abcdef01234567";

const hit = (over: Partial<SearchHit>): SearchHit => ({
  mode: "commits",
  idx: 0,
  score: 0,
  label: "",
  sublabel: "",
  oid: OID,
  ...over,
});

const argsOf = (command: string) =>
  backend.calls.find((c) => c.command === command)?.args;

describe("activating a palette result", () => {
  beforeEach(() => {
    setRepoPathRaw("/repo");
    clearSelection();
    clearPendingRefNav();
    backend.calls.length = 0;
  });

  it("opens the details of the commit alone, by its full id", async () => {
    setInspectorMode("staging");
    await commandPalette.activate(
      hit({ label: "feat: add alpha", sublabel: "0123456 · Ada" }),
    );
    expect(selectedShas()).toEqual([OID]);
    // With the working tree in the selection the panel shows a comparison
    // against the uncommitted changes instead of the commit.
    expect(workdirSelected()).toBe(false);
    expect(inspectorMode()).toBe("details");
    expect(pendingRefNav()?.sha).toBe(OID);
  });

  it("checks out a tag by the full id of its commit", async () => {
    await commandPalette.activate(
      hit({ mode: "tags", label: "v1.0.0", sublabel: "0123456" }),
    );
    expect(argsOf("checkout_commit")).toEqual({ repoPath: "/repo", sha: OID });
  });

  it("checks out a local branch by name", async () => {
    await commandPalette.activate(
      hit({ mode: "branches", label: "topic", sublabel: "local" }),
    );
    expect(argsOf("checkout_branch")).toEqual({ repoPath: "/repo", name: "topic" });
  });

  it("checks out a remote branch through a local one that tracks it", async () => {
    await commandPalette.activate(
      hit({ mode: "branches", label: "origin/topic", sublabel: "remote" }),
    );
    expect(argsOf("checkout_branch")).toBeUndefined();
    expect(argsOf("checkout_remote_tracking")).toEqual({
      repoPath: "/repo",
      fullRemoteName: "origin/topic",
    });
  });
});
