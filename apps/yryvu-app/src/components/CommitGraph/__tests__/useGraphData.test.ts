// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createRoot } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GraphRow } from "../../../ipc";

interface Call {
  args: Record<string, unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

/** Backend stand-in: every command waits until the test answers it. */
const backend = vi.hoisted(() => ({ calls: new Map<string, unknown[]>() }));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Channel: class {
    onmessage: (message: unknown) => void = () => {};
  },
  invoke: (command: string, args: Record<string, unknown>) =>
    new Promise((resolve, reject) => {
      const queue = backend.calls.get(command) ?? [];
      queue.push({ args, resolve, reject });
      backend.calls.set(command, queue);
    }),
}));

import { workingTreeError } from "../../../state";
import { setGraphNonce, setWorkingTreeNonce } from "../../../state/refresh";
import { setRepoPathRaw } from "../../../state/repo-base";
import { reuseRows } from "../reuseRows";
import { useGraphData } from "../useGraphData";
import { buildWorkDirRow } from "../wipRow";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The newest unanswered call of `command`. */
function take(command: string): Call {
  const call = backend.calls.get(command)?.pop() as Call | undefined;
  if (!call) throw new Error(`${command} was not requested`);
  return call;
}

function commits(...shas: string[]): GraphRow[] {
  return shas.map((sha) => ({
    ...buildWorkDirRow({ sha: "", lane: 0, color_idx: 0 } as GraphRow),
    sha,
    parent_shas: [],
    parent_lanes: [],
    node_type: "Commit",
  }));
}

function answerHistory(call: Call, ...shas: string[]): void {
  const channel = call.args.onBatch as { onmessage: (m: unknown) => void };
  // Two batches, as the backend streams them.
  const rows = commits(...shas);
  channel.onmessage({ rows: rows.slice(0, 1), done: false, pinnedSha: shas[0] });
  channel.onmessage({ rows: rows.slice(1), done: true, pinnedSha: shas[0] });
}

function answerStatus(call: Call, files: number): void {
  const unstaged = Array.from({ length: files }, (_, i) => ({ path: `f${i}` }));
  call.resolve({ unstaged, staged: [] });
}

const FIRST_LOAD: Record<string, () => void> = {
  "the commits": () => answerHistory(take("stream_graph"), "b", "a"),
  "the uncommitted changes": () => answerStatus(take("working_tree_status"), 10),
  "the conflicts": () =>
    take("repo_state").resolve({ kind: "clean", conflict_paths: [] }),
  "the hosting service": () => take("get_hosting_service").resolve("github"),
};

describe("useGraphData", () => {
  let data: ReturnType<typeof useGraphData>;
  let drawings: string[];
  let dispose: () => void;

  beforeEach(async () => {
    backend.calls.clear();
    drawings = [];
    setRepoPathRaw("/repo");
    createRoot((d) => {
      dispose = d;
      data = useGraphData(() => "/repo");
      createEffect(() => {
        const shas = data.rows().map((r) => r.sha).join("");
        drawings.push(data.loading() ? "loading" : `${shas}+${data.changedFiles()}`);
      });
    });
    await settle();
  });

  afterEach(async () => {
    dispose();
    setRepoPathRaw(undefined);
    await settle();
  });

  async function load() {
    for (const answer of Object.values(FIRST_LOAD)) answer();
    await settle();
  }

  it.each(Object.keys(FIRST_LOAD))("draws nothing while %s are pending", async (last) => {
    for (const [part, answer] of Object.entries(FIRST_LOAD)) {
      if (part !== last) answer();
    }
    await settle();
    expect(data.loading()).toBe(true);
    expect(data.rows()).toEqual([]);
    expect(data.changedFiles()).toBe(0);

    FIRST_LOAD[last]();
    await settle();
    expect(new Set(drawings)).toEqual(new Set(["loading", "ba+10"]));
    expect(data.hostingService()).toBe("github");
  });

  it("asks for everything at once instead of one after the other", () => {
    for (const command of [
      "stream_graph",
      "working_tree_status",
      "repo_state",
      "get_hosting_service",
    ]) {
      expect(backend.calls.get(command)?.length, command).toBeGreaterThan(0);
    }
  });

  it("keeps the previous graph during a refresh and swaps it in one go", async () => {
    await load();
    drawings.length = 0;

    // A commit: the history gains `c` and the working tree becomes clean.
    setGraphNonce((n) => n + 1);
    setWorkingTreeNonce((n) => n + 1);
    await settle();
    answerStatus(take("working_tree_status"), 0);
    await settle();
    expect(data.loading()).toBe(false);
    expect(data.rows().map((r) => r.sha)).toEqual(["b", "a"]);
    expect(data.changedFiles()).toBe(10);

    answerHistory(take("stream_graph"), "c", "b", "a");
    await settle();
    expect(new Set(drawings)).toEqual(new Set(["cba+0"]));
  });

  it("follows the files that change with the graph already drawn", async () => {
    await load();
    const before = data.rows();
    setWorkingTreeNonce((n) => n + 1);
    await settle();
    answerStatus(take("working_tree_status"), 3);
    await settle();
    expect(data.changedFiles()).toBe(3);
    expect(data.rows()).toBe(before);
  });

  it("draws the commits and reports it when the changes cannot be read", async () => {
    FIRST_LOAD["the commits"]();
    FIRST_LOAD["the conflicts"]();
    FIRST_LOAD["the hosting service"]();
    take("working_tree_status").reject("index is corrupt");
    await settle();
    expect(data.loading()).toBe(false);
    expect(data.rows().map((r) => r.sha)).toEqual(["b", "a"]);
    expect(data.changedFiles()).toBe(0);
    expect(String(workingTreeError())).toContain("index is corrupt");
  });

  it("keeps the graph on screen when a refresh fails", async () => {
    await load();
    setGraphNonce((n) => n + 1);
    await settle();
    take("stream_graph").reject("walk failed");
    await settle();
    expect(data.error()).toBe("walk failed");
    expect(data.rows().map((r) => r.sha)).toEqual(["b", "a"]);
  });
});

describe("reuseRows", () => {
  it("returns the same list when nothing changed", () => {
    const prev = commits("b", "a");
    expect(reuseRows(prev, commits("b", "a"))).toBe(prev);
  });

  it("keeps the untouched rows and replaces the ones that changed", () => {
    const prev = commits("b", "a");
    const next = commits("c", "b", "a");
    next[1].refs = [
      { name: "main", kind: "Branch", upstream: null, ahead: 0, behind: 0 },
    ];
    const merged = reuseRows(prev, next);
    expect(merged.map((r) => r.sha)).toEqual(["c", "b", "a"]);
    expect(merged[1]).toBe(next[1]);
    expect(merged[2]).toBe(prev[1]);
  });
});
