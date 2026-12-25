// SPDX-License-Identifier: AGPL-3.0-or-later

import { createComponent, createRoot, createSignal } from "solid-js";
import { createVirtualizer } from "@tanstack/solid-virtual";
import { afterEach, describe, expect, it } from "vitest";

import type { GraphRow, WorkingTreeStatus } from "../../../ipc";
import { mutateWorkingTreeStatus } from "../../../state/refresh";
import { createIncrementalEdgeStates, type RowEdges } from "../edgeStates";
import { ROW_HEIGHT } from "../RowRenderer/geometry";
import { useGraphLayout } from "../useGraphLayout";
import { VirtualRows } from "../VirtualRows";
import { buildWorkDirRow, pickWipLane, wipConnectorPath } from "../wipRow";

const DIMS = {
  laneWidth: 22,
  gutter: 28,
  commitRadius: 11,
  mergeRadius: 6,
  edgeArcApproach: 11,
  edgeArcPadding: 3,
  arcRadius: 8,
  lineWidth: 2,
};

function commit(sha: string, lane: number, over: Partial<GraphRow> = {}): GraphRow {
  return {
    ...buildWorkDirRow({ sha: "", lane, color_idx: lane } as GraphRow),
    sha,
    parent_lanes: [],
    parent_shas: [],
    node_type: "Commit",
    ...over,
  };
}

/**
 * The reported case: HEAD (`main`) sits on lane 0 under `above` newer
 * commits from remote branches on lane 1, with plenty of history below.
 */
function history(above: number, below = 60): GraphRow[] {
  const newer = Array.from({ length: above }, (_, i) =>
    commit(`remote-${i}`, 1, {
      parent_shas: [i + 1 < above ? `remote-${i + 1}` : "head"],
      parent_lanes: [i + 1 < above ? 1 : 0],
    }),
  );
  const head = commit("head", 0, {
    refs: [{ name: "HEAD", kind: "Head", upstream: null, ahead: 0, behind: 0 }],
    parent_shas: ["old-0"],
    parent_lanes: [0],
  });
  const older = Array.from({ length: below }, (_, i) =>
    commit(`old-${i}`, 0, {
      parent_shas: i + 1 < below ? [`old-${i + 1}`] : [],
      parent_lanes: i + 1 < below ? [0] : [],
    }),
  );
  return [...newer, head, ...older];
}

function edgesOf(rows: GraphRow[]): RowEdges[] {
  return createIncrementalEdgeStates()(rows);
}

function changedFiles(count: number): WorkingTreeStatus {
  const unstaged = Array.from({ length: count }, (_, i) => ({ path: `f${i}` }));
  return { unstaged, staged: [] } as unknown as WorkingTreeStatus;
}

/** Unwrap Solid's nested accessors into what the slots currently paint. */
function painted(node: unknown): unknown[] {
  if (typeof node === "function") return painted((node as () => unknown)());
  if (Array.isArray(node)) return node.flatMap(painted);
  return node === undefined || node === null ? [] : [node];
}

/** Mount the layout, the real virtualizer and one zone, without a DOM. */
function mountGraph(initial: GraphRow[]) {
  return createRoot((dispose) => {
    const [rows, setRows] = createSignal(initial);
    const layout = useGraphLayout({
      rows,
      edgeStates: () => edgesOf(rows()),
      virtualSize: () => 0,
      rootRef: () => undefined,
    });
    const virtualizer = createVirtualizer<HTMLDivElement, Element>({
      get count() {
        return layout.displayRows().length;
      },
      getScrollElement: () => null,
      estimateSize: () => ROW_HEIGHT,
      initialRect: { width: 800, height: 20 * ROW_HEIGHT },
    });
    let mounts = 0;
    const zone = createComponent(VirtualRows, {
      get items() {
        return virtualizer.getVirtualItems();
      },
      rows: layout.displayRows,
      children: (row) => {
        mounts += 1;
        return row.node_type === "WorkDir" ? "WIP" : row.sha;
      },
    });
    return {
      layout,
      setRows,
      slots: () => painted(zone),
      mounts: () => mounts,
      dispose,
    };
  });
}

describe("WIP row in the graph", () => {
  let graph: ReturnType<typeof mountGraph> | undefined;
  afterEach(() => {
    graph?.dispose();
    graph = undefined;
    mutateWorkingTreeStatus(undefined);
  });

  it("shows up when the status arrives after the graph was drawn", () => {
    graph = mountGraph(history(8));
    expect(graph.slots().slice(0, 2)).toEqual(["remote-0", "remote-1"]);
    expect(graph.layout.wipConnector()).toBeUndefined();

    mutateWorkingTreeStatus(changedFiles(10));
    expect(graph.slots().slice(0, 10)).toEqual([
      "WIP",
      ...Array.from({ length: 8 }, (_, i) => `remote-${i}`),
      "head",
    ]);
    expect(graph.layout.wipOffset()).toBe(1);
    expect(graph.layout.wipConnector()).toBeDefined();
  });

  it("goes away when the tree becomes clean, with every commit back in place", () => {
    mutateWorkingTreeStatus(changedFiles(1));
    graph = mountGraph(history(8));
    expect(graph.slots()[0]).toBe("WIP");

    mutateWorkingTreeStatus(changedFiles(0));
    expect(graph.slots().slice(0, 9)).toEqual([
      ...Array.from({ length: 8 }, (_, i) => `remote-${i}`),
      "head",
    ]);
    expect(graph.layout.wipOffset()).toBe(0);
    expect(graph.layout.wipConnector()).toBeUndefined();
  });

  it("is not mounted again when only the number of files changes", () => {
    mutateWorkingTreeStatus(changedFiles(1));
    graph = mountGraph(history(8));
    graph.slots();
    const before = graph.mounts();
    mutateWorkingTreeStatus(changedFiles(2));
    expect(graph.slots()[0]).toBe("WIP");
    expect(graph.mounts()).toBe(before);
  });

  it("does not draw the line while HEAD is not loaded", () => {
    mutateWorkingTreeStatus(changedFiles(1));
    graph = mountGraph(history(8).slice(0, 5));
    expect(graph.slots()[0]).toBe("WIP");
    expect(graph.layout.wipConnector()).toBeUndefined();
  });
});

describe("pickWipLane", () => {
  it("stays on HEAD's lane when nothing above HEAD uses it", () => {
    const rows = history(8);
    expect(pickWipLane(rows, edgesOf(rows), 8)).toBe(0);
  });

  it("moves right when a commit above HEAD sits on its lane", () => {
    const rows = [commit("a", 0), commit("b", 1), commit("head", 0)];
    expect(pickWipLane(rows, edgesOf(rows), 2)).toBe(2);
  });

  it("moves right when another branch's line reaches HEAD through its lane", () => {
    // `merge` merged HEAD into a branch: its second-parent edge runs down
    // HEAD's lane.
    const rows = [
      commit("merge", 1, { parent_shas: ["x", "head"], parent_lanes: [1, 0] }),
      commit("x", 1),
      commit("head", 0),
    ];
    expect(pickWipLane(rows, edgesOf(rows), 2)).toBe(2);
  });
});

describe("wipConnectorPath", () => {
  it("goes straight down to the edge of HEAD's node on the same lane", () => {
    expect(wipConnectorPath(0, commit("head", 0), 8, DIMS)).toBe("M 39 25 V 255");
  });

  it("stops at the smaller node when HEAD is a merge", () => {
    const head = commit("head", 0, { is_merge: true });
    expect(wipConnectorPath(0, head, 8, DIMS)).toBe("M 39 25 V 260");
  });

  it("turns into HEAD's row from a lane further right", () => {
    expect(wipConnectorPath(2, commit("head", 0), 2, DIMS)).toBe(
      "M 83 25 V 90 A 8 8 0 0 1 75 98 H 50",
    );
  });
});
