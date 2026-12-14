// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import type { ActivityEntry } from "../../../ipc/activity";
import {
  addDays,
  applyFilter,
  authorsOf,
  columnAt,
  dayBuckets,
  dayCount,
  dayKey,
  itemIndexForDay,
  mergeRows,
  rangeForColumns,
  rangeForPreset,
  repoNameOf,
  startOfDay,
  toRows,
  withDayHeaders,
} from "../model";

/// Noon on 2026-03-10, local time, in unix seconds.
const NOON = Math.floor(new Date(2026, 2, 10, 12, 0, 0).getTime() / 1000);
const H = 3600;

function entry(time: number, over: Partial<ActivityEntry> = {}): ActivityEntry {
  return {
    kind: "commit",
    time,
    authorName: "Ana",
    authorEmail: "ana@example.com",
    sha: "a".repeat(40),
    refs: [],
    summary: "x",
    ...over,
  };
}

describe("days", () => {
  it("finds midnight and moves by calendar days", () => {
    const mid = startOfDay(NOON);
    expect(new Date(mid * 1000).getHours()).toBe(0);
    expect(dayKey(addDays(NOON, 1))).toBe("2026-03-11");
    expect(dayKey(addDays(NOON, -10))).toBe("2026-02-28");
  });

  it("presets start at the first day's midnight", () => {
    const r = rangeForPreset(7, NOON);
    expect(r.until).toBe(NOON);
    expect(dayKey(r.since)).toBe("2026-03-04");
    expect(r.since).toBe(startOfDay(r.since));
  });

  it("counts the days a range touches", () => {
    expect(dayCount(startOfDay(NOON), NOON)).toBe(1);
    expect(dayCount(addDays(NOON, -6), NOON)).toBe(7);
  });
});

describe("rows", () => {
  it("names the repository by its folder", () => {
    expect(repoNameOf("/home/me/code/yryvu")).toBe("yryvu");
    expect(repoNameOf("C:\\code\\app\\")).toBe("app");
  });

  it("merges repositories newest first and keeps keys unique", () => {
    const a = toRows("/r/a", [entry(NOON), entry(NOON - 2 * H)]);
    const b = toRows("/r/b", [entry(NOON - H), entry(NOON - 2 * H)]);
    const merged = mergeRows([a, b]);
    expect(merged.map((r) => [r.repoName, r.time])).toEqual([
      ["a", NOON],
      ["b", NOON - H],
      ["a", NOON - 2 * H],
      ["b", NOON - 2 * H],
    ]);
    expect(new Set(merged.map((r) => r.key)).size).toBe(4);
  });

  it("filters by author and kind, empty meaning everything", () => {
    const rows = toRows("/r", [
      entry(NOON, { authorName: "Ana", kind: "commit" }),
      entry(NOON - 1, { authorName: "Bo", kind: "push", sha: null }),
      entry(NOON - 2, { authorName: "Bo", kind: "commit" }),
    ]);
    expect(applyFilter(rows, { authors: new Set(), kinds: new Set() })).toHaveLength(3);
    expect(applyFilter(rows, { authors: new Set(["Bo"]), kinds: new Set() })).toHaveLength(2);
    const both = applyFilter(rows, { authors: new Set(["Bo"]), kinds: new Set(["commit"]) });
    expect(both.map((r) => r.time)).toEqual([NOON - 2]);
    expect(authorsOf(rows)).toEqual(["Bo", "Ana"]);
  });
});

describe("day grouping and scrub bar", () => {
  const rows = toRows("/r", [entry(NOON), entry(NOON - H), entry(addDays(NOON, -2) + 10 * H)]);

  it("puts a header before each day", () => {
    const items = withDayHeaders(rows);
    expect(items.map((i) => i.type)).toEqual(["day", "entry", "entry", "day", "entry"]);
    const first = items[0];
    expect(first.type === "day" && first.count).toBe(2);
    expect(itemIndexForDay(items, "2026-03-10")).toBe(0);
    // Nothing on the 9th: the next older day.
    expect(itemIndexForDay(items, "2026-03-09")).toBe(3);
    expect(itemIndexForDay(items, "2026-01-01")).toBe(-1);
  });

  it("counts entries per day, oldest first", () => {
    const since = addDays(NOON, -3);
    expect(dayBuckets(rows, since, NOON)).toEqual([0, 1, 0, 2]);
  });

  it("maps pointer position to a column and columns to a range", () => {
    expect(columnAt(0, 100, 4)).toBe(0);
    expect(columnAt(99, 100, 4)).toBe(3);
    expect(columnAt(150, 100, 4)).toBe(3);
    expect(columnAt(-5, 100, 4)).toBe(0);
    expect(columnAt(10, 0, 4)).toBe(0);
    const since = addDays(NOON, -3);
    const r = rangeForColumns(since, 2, 1);
    expect(dayKey(r.since)).toBe("2026-03-08");
    expect(dayKey(r.until)).toBe("2026-03-09");
    expect(r.until).toBe(addDays(since, 3) - 1);
  });
});
