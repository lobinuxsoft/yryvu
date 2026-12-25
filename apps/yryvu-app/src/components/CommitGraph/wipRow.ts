// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GraphRow } from "../../ipc";
import type { RowEdges } from "./edgeStates";
import type { RenderDims } from "./RowRenderer/dims";
import { laneCenterX, ROW_HEIGHT } from "./RowRenderer/geometry";

/**
 * Sentinel sha for the synthetic working-directory row. Forty zeroes —
 * never a real Git object — so any sha-keyed lookup (selection, ref-nav,
 * edge target) naturally misses it. Exported so click handlers can detect
 * the WIP row by identity when a `node_type` check isn't in scope.
 */
export const WIP_SENTINEL_SHA = "0".repeat(40);

/** Radius of `.commit-graph__wip-node` (22 px wide in both densities). */
const WIP_NODE_RADIUS = 11;

/**
 * Assemble the synthetic `WorkDir` row from the resolved HEAD row. Color
 * and the single parent edge are borrowed from HEAD; the lane is HEAD's
 * too unless the caller passes another (see [`pickWipLane`]). All identity
 * / author / committer fields are blank — the renderer special-cases this
 * row and never reads them.
 */
export function buildWorkDirRow(head: GraphRow, lane = head.lane): GraphRow {
  return {
    sha: WIP_SENTINEL_SHA,
    short_sha: "",
    summary: "",
    body: "",
    author_name: "",
    author_email: "",
    author_initials: "",
    gravatar_hash: "",
    author_date: 0,
    committer_name: null,
    committer_email: null,
    committer_date: null,
    committer_initials: null,
    committer_gravatar_hash: null,
    lane,
    parent_lanes: [head.lane],
    parent_shas: [head.sha],
    color_idx: head.color_idx,
    refs: [],
    is_merge: false,
    node_type: "WorkDir",
    child_refs: { heads: [], remotes: [], tags: [] },
    active_lanes: [lane],
  };
}

/**
 * Lane for the WIP node. HEAD's own lane when nothing is drawn in it above
 * HEAD; otherwise the first lane to its right that is empty all the way
 * down, so the dashed connector never runs through other commits.
 */
export function pickWipLane(
  rows: GraphRow[],
  edges: RowEdges[],
  headIndex: number,
): number {
  const head = rows[headIndex];
  if (!head) return 0;
  const taken = new Set<number>();
  for (let i = 0; i < headIndex; i += 1) {
    taken.add(rows[i].lane);
    edges[i]?.forEach((_cell, lane) => taken.add(lane));
  }
  let lane = head.lane;
  while (taken.has(lane)) lane += 1;
  return lane;
}

/**
 * SVG path of the dashed connector: from the bottom of the WIP node (display
 * row 0) to the edge of HEAD's node. Straight down when both share a lane,
 * with a rounded turn into HEAD's row when the WIP sits to its right.
 * `headIndex` is HEAD's index in the commit list, without the WIP row.
 */
export function wipConnectorPath(
  wipLane: number,
  head: GraphRow,
  headIndex: number,
  dims: RenderDims,
): string {
  const x = laneCenterX(wipLane, dims);
  const headX = laneCenterX(head.lane, dims);
  const headY = (headIndex + 1) * ROW_HEIGHT + ROW_HEIGHT / 2;
  const headRadius = head.is_merge ? dims.mergeRadius : dims.commitRadius;
  const start = `M ${x} ${ROW_HEIGHT / 2 + WIP_NODE_RADIUS}`;
  if (x === headX) return `${start} V ${headY - headRadius}`;
  const r = Math.min(dims.arcRadius, x - headX - headRadius);
  return `${start} V ${headY - r} A ${r} ${r} 0 0 1 ${x - r} ${headY} H ${headX + headRadius}`;
}
