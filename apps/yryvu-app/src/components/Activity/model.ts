// SPDX-License-Identifier: AGPL-3.0-or-later

/// Pure helpers for the activity timeline (#23): merging repositories,
/// filtering, day grouping and the scrub bar's per-day counts.

import type { ActivityEntry, ActivityKind } from "../../ipc/activity";

export interface ActivityRow extends ActivityEntry {
  repoPath: string;
  repoName: string;
  /// Stable across reloads, for list keys.
  key: string;
}

export type RangePreset = "7d" | "30d" | "90d" | "1y" | "custom";

export const PRESET_DAYS: Readonly<Record<Exclude<RangePreset, "custom">, number>> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
};

export const KIND_LABELS: Readonly<Record<ActivityKind, string>> = {
  commit: "Commit",
  merge: "Merge",
  checkout: "Checkout",
  pull: "Pull",
  fetch: "Fetch",
  push: "Push",
  rebase: "Rebase",
  reset: "Reset",
  branchCreated: "New branch",
  clone: "Clone",
};

export const ALL_KINDS = Object.keys(KIND_LABELS) as ActivityKind[];

/// Local midnight of the day holding `sec`, in unix seconds.
export function startOfDay(sec: number): number {
  const d = new Date(sec * 1000);
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

/// Local midnight `n` days after the midnight of `sec`'s day. Calendar
/// arithmetic, so a daylight-saving change doesn't shift the day.
export function addDays(sec: number, n: number): number {
  const d = new Date(startOfDay(sec) * 1000);
  d.setDate(d.getDate() + n);
  return Math.floor(d.getTime() / 1000);
}

/// The last `days` days up to now, from the first day's midnight.
export function rangeForPreset(days: number, nowSec: number): { since: number; until: number } {
  return { since: addDays(nowSec, -(days - 1)), until: nowSec };
}

export function dayKey(sec: number): string {
  const d = new Date(sec * 1000);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function repoNameOf(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function toRows(repoPath: string, entries: readonly ActivityEntry[]): ActivityRow[] {
  const repoName = repoNameOf(repoPath);
  return entries.map((e, i) => ({
    ...e,
    repoPath,
    repoName,
    key: `${repoPath}|${e.kind}|${e.time}|${e.sha ?? ""}|${i}`,
  }));
}

/// Newest first; ties keep each list's own order, then list order.
export function mergeRows(lists: readonly (readonly ActivityRow[])[]): ActivityRow[] {
  const all = lists.flatMap((list, li) => list.map((row, ri) => ({ row, li, ri })));
  all.sort((a, b) => b.row.time - a.row.time || a.li - b.li || a.ri - b.ri);
  return all.map((x) => x.row);
}

export interface ActivityFilter {
  /// Author names to show; empty shows everyone.
  authors: ReadonlySet<string>;
  /// Kinds to show; empty shows every kind.
  kinds: ReadonlySet<ActivityKind>;
}

export function applyFilter(rows: readonly ActivityRow[], f: ActivityFilter): ActivityRow[] {
  return rows.filter(
    (r) =>
      (f.authors.size === 0 || f.authors.has(r.authorName)) &&
      (f.kinds.size === 0 || f.kinds.has(r.kind)),
  );
}

/// Authors by how much they did, most active first.
export function authorsOf(rows: readonly ActivityRow[]): string[] {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.authorName, (counts.get(r.authorName) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
}

export type ListItem =
  | { type: "day"; day: string; time: number; count: number }
  | { type: "entry"; row: ActivityRow };

/// Rows (newest first) with a header before each day.
export function withDayHeaders(rows: readonly ActivityRow[]): ListItem[] {
  const out: ListItem[] = [];
  let header: { type: "day"; day: string; time: number; count: number } | undefined;
  for (const row of rows) {
    const day = dayKey(row.time);
    if (!header || header.day !== day) {
      header = { type: "day", day, time: row.time, count: 0 };
      out.push(header);
    }
    header.count += 1;
    out.push({ type: "entry", row });
  }
  return out;
}

/// How many days the range spans, counting partial days.
export function dayCount(since: number, until: number): number {
  let n = 1;
  while (addDays(since, n) <= until && n < 3660) n += 1;
  return n;
}

/// Entries per day from `since`'s day to `until`'s day, oldest first.
export function dayBuckets(rows: readonly ActivityRow[], since: number, until: number): number[] {
  const n = dayCount(since, until);
  const index = new Map<string, number>();
  for (let i = 0; i < n; i++) index.set(dayKey(addDays(since, i)), i);
  const counts = new Array<number>(n).fill(0);
  for (const r of rows) {
    const i = index.get(dayKey(r.time));
    if (i !== undefined) counts[i] += 1;
  }
  return counts;
}

/// Which day column of `count` sits under `x` in a bar `width` wide.
export function columnAt(x: number, width: number, count: number): number {
  if (width <= 0 || count <= 0) return 0;
  const i = Math.floor((x / width) * count);
  return Math.min(count - 1, Math.max(0, i));
}

/// Range covering day columns `a`..`b` (either order) of a bar that
/// starts at `since`'s day.
export function rangeForColumns(
  since: number,
  a: number,
  b: number,
): { since: number; until: number } {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return { since: addDays(since, lo), until: addDays(since, hi + 1) - 1 };
}

/// Index in `items` of the header for `day`, or of the first day older
/// than it when that day has nothing.
export function itemIndexForDay(items: readonly ListItem[], day: string): number {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.type === "day" && it.day <= day) return i;
  }
  return -1;
}
