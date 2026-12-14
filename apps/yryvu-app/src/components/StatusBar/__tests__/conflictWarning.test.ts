// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import {
  conflictFileList,
  conflictSummary,
  formatBranchList,
  parseBranchList,
} from "../conflictWarning";

const check = (paths: string[]) => ({ branch: "feature", target: "origin/main", paths });

describe("parseBranchList", () => {
  it("splits on commas and newlines, trims and drops blanks and repeats", () => {
    expect(parseBranchList(" development, main\nrelease/* ,, main\n")).toEqual([
      "development",
      "main",
      "release/*",
    ]);
    expect(parseBranchList("   ")).toEqual([]);
  });

  it("formats back to one line", () => {
    expect(formatBranchList(["development", "main"])).toBe("development, main");
  });
});

describe("conflictSummary", () => {
  it("is null when nothing was checked or the merge is clean", () => {
    expect(conflictSummary(null)).toBeNull();
    expect(conflictSummary(undefined)).toBeNull();
    expect(conflictSummary(check([]))).toBeNull();
  });

  it("counts files", () => {
    expect(conflictSummary(check(["a.txt"]))).toBe("1 file conflicts with origin/main");
    expect(conflictSummary(check(["a.txt", "b.txt"]))).toBe(
      "2 files conflict with origin/main",
    );
  });
});

describe("conflictFileList", () => {
  it("cuts long lists", () => {
    const paths = Array.from({ length: 12 }, (_, i) => `f${i}.txt`);
    const text = conflictFileList(check(paths), 10);
    expect(text.split("\n")).toHaveLength(11);
    expect(text.endsWith("and 2 more")).toBe(true);
    expect(conflictFileList(check(["a.txt", "b.txt"]))).toBe("a.txt\nb.txt");
  });
});
