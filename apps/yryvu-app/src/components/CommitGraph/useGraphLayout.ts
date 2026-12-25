// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  createEffect,
  createMemo,
  onCleanup,
  onMount,
  untrack,
  type Accessor,
} from "solid-js";

import type { GraphRow } from "../../ipc";
import {
  activeColumnSettings,
  applyGraphContentWidth,
  commitZoneMode,
  pinnedSha,
} from "../../state";
import type { RowEdges } from "./edgeStates";
import { getRenderDims, ROW_HEIGHT } from "./RowRenderer";
import { buildWorkDirRow, pickWipLane, wipConnectorPath } from "./wipRow";

interface LayoutOptions {
  rows: Accessor<GraphRow[]>;
  /** Per-row drawn edges, index-aligned with `rows`. */
  edgeStates: Accessor<RowEdges[]>;
  /** Files with uncommitted changes. */
  changedFiles: Accessor<number>;
  /** Total scroll content height from the virtualizer — supplied by caller. */
  virtualSize: Accessor<number>;
  /** Root DOM ref so we can write column-width CSS variables onto `.main`. */
  rootRef: () => HTMLDivElement | undefined;
}

/**
 * Layout-derived state for the commit graph: the WIP-aware display list,
 * total scroll height, max-lane / content-width, the HEAD-row resolution
 * chain, the WIP-node geometry, and the column-width CSS effects.
 *
 * Lives in its own hook so `index.tsx` doesn't sprawl with the (mostly
 * mechanical) memos and DOM-side effects that don't talk to the JSX
 * directly.
 */
export function useGraphLayout(opts: LayoutOptions) {
  const totalHeight = () => opts.virtualSize();

  /* Graph-column intrinsic width (#141 follow-up) — when the repo fans out
   * beyond the GRAPH cell's viewport width, lanes disappear off the right
   * edge. GitKraken's commitZone carries no `maximumWidth` constant —
   * instead it assigns one at runtime from this same natural content
   * width (`maxColumns * COMMIT_COLUMN_WIDTH + gutters`), and the zone's
   * list scrolls horizontally when the cell is narrower than that. We get
   * the same effect by sizing an inner wrapper to the natural content
   * width with `overflow-x: auto` on the cell, and by publishing the
   * number as the zone's resize ceiling (see below).
   *
   * `maxLane` walks rows + parent_lanes only (O(n·k)). Pass-through edges
   * never visit a lane that didn't start as a `row.lane` or `parent_lane`
   * somewhere in the walk, so this upper-bounds the active-lane set
   * correctly without touching edgeStates. */
  const maxLane = createMemo(() => {
    let max = 0;
    const all = opts.rows();
    for (const r of all) {
      if (r.lane > max) max = r.lane;
      for (const pl of r.parent_lanes) if (pl > max) max = pl;
    }
    return max;
  });

  // Push the user-controlled column widths to CSS custom properties on
  // `.main` so both the header strip and the zones below pick them up
  // through the same inheritance chain. Driven by the persisted
  // `graphColumnWidths` signal — column-resize handles write to it,
  // settings-menu presets reset it, and we just react.
  onMount(() => {
    const main = opts.rootRef()?.closest(".main") as HTMLElement | null;
    if (!main) return;
    createEffect(() => {
      // Active settings come from the current mode's slice — toggling
      // Compact / Default rebinds widths in one shot.
      main.style.setProperty(
        "--graph-col-branch",
        `${activeColumnSettings("ref").width}px`,
      );
      main.style.setProperty(
        "--graph-col-graph",
        `${activeColumnSettings("graph").width}px`,
      );
      main.style.setProperty(
        "--graph-col-message",
        `${activeColumnSettings("commitMessage").width}px`,
      );
      main.style.setProperty(
        "--graph-col-author",
        `${activeColumnSettings("commitAuthor").width}px`,
      );
      main.style.setProperty(
        "--graph-col-date-time",
        `${activeColumnSettings("commitDateTime").width}px`,
      );
      main.style.setProperty(
        "--graph-col-sha",
        `${activeColumnSettings("commitSha").width}px`,
      );
    });
    onCleanup(() => {
      main.style.removeProperty("--graph-col-branch");
      main.style.removeProperty("--graph-col-graph");
      main.style.removeProperty("--graph-col-message");
      main.style.removeProperty("--graph-col-author");
      main.style.removeProperty("--graph-col-date-time");
      main.style.removeProperty("--graph-col-sha");
    });
  });

  // HEAD row drives the WIP pseudo-row: its lane pins the dashed node
  // horizontally, its color tints the connector + borders, and its
  // `kind: "Head"` ref surfaces the current branch name for the
  // placeholder label.
  //
  // The previous heuristic (`rows()[0]`) was wrong on repos where the
  // youngest commit by committer-time belongs to a different branch
  // than HEAD — the WIP node anchored to the topmost row's lane
  // instead of the checked-out branch's lane. Eggscape repro: HEAD on
  // `4236-fix-frameo-en-casco` (lane = green column), top row is
  // `prueba loca` on `origin/feature-visu…` (lane 0 = blue). WIP cell
  // used to land on lane 0 instead of green.
  //
  // Resolution priority — matches the spirit of `pick_pinned_head`
  // backend-side: explicit `Head` ref → pinned trunk fallback →
  // topmost row as last resort (detached HEAD with no resolvable pin).
  const headRow = createMemo(() => {
    const all = opts.rows();
    const withHead = all.find((r) =>
      r.refs.some((ref) => ref.kind === "Head"),
    );
    if (withHead) return withHead;
    const pin = pinnedSha();
    if (pin) {
      const pinned = all.find((r) => r.sha === pin);
      if (pinned) return pinned;
    }
    return all[0];
  });
  const headColorIdx = createMemo(() => (headRow()?.color_idx ?? 0) % 10);
  const headBranchName = createMemo(
    () => headRow()?.refs.find((r) => r.kind === "Head")?.name,
  );

  /**
   * Index of the HEAD commit inside `rows()`, or `-1` while it isn't
   * loaded. Unlike `headRow` there is no fallback: the connector must never
   * point at a commit that isn't checked out.
   */
  const headRowIndex = createMemo(() =>
    opts.rows().findIndex((r) => r.refs.some((ref) => ref.kind === "Head")),
  );
  const wipLane = createMemo(() => {
    const idx = headRowIndex();
    if (idx < 0) return headRow()?.lane ?? 0;
    return pickWipLane(opts.rows(), opts.edgeStates(), idx);
  });

  // The synthetic `WorkDir` row, or `undefined` on a clean tree. Gated by a
  // boolean memo so its identity survives a change in the file count —
  // a new object would re-mount the row and drop the focus of its input.
  const hasChanges = createMemo(() => opts.changedFiles() > 0);
  const workDirRow = createMemo(() => {
    const head = headRow();
    return hasChanges() && head ? buildWorkDirRow(head, wipLane()) : undefined;
  });
  // Number of synthetic rows prepended ahead of the real commit stream —
  // 0 or 1. Zones subtract this from a virtual item's index to recover the
  // matching `edgeStates()` entry (which is keyed by real-commit index).
  const wipOffset = () => (workDirRow() ? 1 : 0);

  const wipNodeX = () => {
    const dims = getRenderDims(commitZoneMode() === "compact");
    return dims.gutter + wipLane() * dims.laneWidth + dims.laneWidth / 2;
  };
  /** Dashed WIP-to-HEAD line; `undefined` when there is nothing to join. */
  const wipConnector = createMemo(() => {
    const idx = headRowIndex();
    const head = opts.rows()[idx];
    if (!workDirRow() || !head) return undefined;
    const dims = getRenderDims(commitZoneMode() === "compact");
    return {
      path: wipConnectorPath(wipLane(), head, idx, dims),
      height: (idx + 2) * ROW_HEIGHT,
    };
  });

  // GK's `getCommitOrderWithWipNode = compact(concat(wip, order))` selector,
  // ported reactively: prepend the synthetic row when the tree is dirty so
  // the WIP flows through the same virtualized list as commits.
  // `opts.rows()` stays commit-only, so the edge builder never sees it.
  const displayRows = createMemo<GraphRow[]>(() => {
    const wip = workDirRow();
    return wip ? [wip, ...opts.rows()] : opts.rows();
  });

  const graphContentWidth = createMemo(() => {
    const dims = getRenderDims(commitZoneMode() === "compact");
    const lanes = Math.max(maxLane(), workDirRow()?.lane ?? 0) + 1;
    return dims.gutter + lanes * dims.laneWidth + 8;
  });

  // The same number is the graph zone's resize ceiling: dragging it wider
  // than its own lanes would only buy empty space. Republished on every
  // change (new rows fanning out, compact-mode swap) so the clamp never
  // runs against a stale content width.
  //
  // `untrack` because the callee reads — and writes — the column layout
  // and container-width signals. Tracking those would subscribe this
  // effect to its own output: harmless today (a repeat call short-circuits
  // on the unchanged width) but a feedback loop waiting for the first
  // caller that isn't idempotent.
  //
  // Skipped while no rows are loaded. On a webview reload the graph mounts
  // against an empty `rows()` before the backend answers, and an empty
  // graph's "content width" is one lane — publishing it would clamp the
  // user's column down to the minimum and persist that as their choice.
  // An unmeasured graph must not be mistaken for a narrow one.
  createEffect(() => {
    if (opts.rows().length === 0) return;
    const width = graphContentWidth();
    untrack(() => applyGraphContentWidth(width));
  });

  return {
    changedFiles: opts.changedFiles,
    wipOffset,
    displayRows,
    totalHeight,
    graphContentWidth,
    headColorIdx,
    headBranchName,
    wipNodeX,
    wipConnector,
  };
}

export type GraphLayout = ReturnType<typeof useGraphLayout>;
