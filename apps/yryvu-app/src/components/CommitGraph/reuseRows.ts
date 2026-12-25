// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GraphRow } from "../../ipc";

/** Deep equality for plain JSON data, which is all a `GraphRow` holds. */
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) =>
    sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

/**
 * `next`, with every row that did not change replaced by the object already
 * on screen, or `prev` itself when nothing changed. Rows are re-rendered by
 * identity, so this keeps a refresh from repainting commits it didn't touch.
 */
export function reuseRows(prev: GraphRow[], next: GraphRow[]): GraphRow[] {
  if (prev.length === 0) return next;
  const known = new Map(prev.map((r) => [r.sha, r]));
  const merged = next.map((row) => {
    const old = known.get(row.sha);
    return old && sameData(old, row) ? old : row;
  });
  return merged.length === prev.length && merged.every((r, i) => r === prev[i])
    ? prev
    : merged;
}
