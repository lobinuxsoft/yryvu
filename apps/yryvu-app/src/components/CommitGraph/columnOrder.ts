// SPDX-License-Identifier: AGPL-3.0-or-later

import { ALL_ZONES, type ColumnSettings, type GraphZoneId } from "./columns";

/// Column reorder by header drag (#38). GK pins the graph zone
/// (`isCustomizable: false`): it can't be dragged or dropped on, and it
/// keeps its slot while the other zones move around it.

/** Whether a zone's header can be dragged or dropped on. */
export function isReorderableZone(id: GraphZoneId): boolean {
  return id !== "graph";
}

/// Move `src` into `tgt`'s slot, shifting the zones in between by one.
/// The graph zone keeps its slot, hidden zones keep theirs relative to
/// the rest, and orders are renumbered 0..n-1. Returns `null` when the
/// move is a no-op or not allowed (same zone, or either side is graph).
export function reorderZones(
  layout: Record<GraphZoneId, ColumnSettings>,
  src: GraphZoneId,
  tgt: GraphZoneId,
): Record<GraphZoneId, ColumnSettings> | null {
  if (src === tgt || !isReorderableZone(src) || !isReorderableZone(tgt)) {
    return null;
  }
  const ordered = [...ALL_ZONES].sort(
    (a, b) =>
      layout[a].order - layout[b].order ||
      ALL_ZONES.indexOf(a) - ALL_ZONES.indexOf(b),
  );
  const graphSlot = ordered.indexOf("graph");
  const movable = ordered.filter(isReorderableZone);
  const from = movable.indexOf(src);
  const to = movable.indexOf(tgt);
  movable.splice(from, 1);
  movable.splice(to, 0, src);
  movable.splice(graphSlot, 0, "graph");

  const next = { ...layout };
  movable.forEach((id, order) => {
    next[id] = { ...layout[id], order };
  });
  return next;
}
