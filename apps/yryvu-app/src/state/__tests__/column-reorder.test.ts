// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from "vitest";

import {
  activeOrderedZones,
  ensureColumnWidthsFitContainer,
  graphColumns,
  moveGraphZone,
  resetColumnsToDefaultLayout,
} from "../columns";

describe("moveGraphZone (#38)", () => {
  beforeEach(() => {
    resetColumnsToDefaultLayout();
    ensureColumnWidthsFitContainer(1200);
  });

  it("reorders live and persists the new order", () => {
    const widthsBefore = JSON.stringify(
      Object.fromEntries(Object.entries(graphColumns()).map(([k, v]) => [k, v.width])),
    );
    moveGraphZone("commitSha", "commitMessage");
    expect(activeOrderedZones().slice(2, 4)).toEqual(["commitSha", "commitMessage"]);
    const stored = JSON.parse(localStorage.getItem("yryvu.graphColumnLayout")!);
    expect(stored.commitSha.order).toBeLessThan(stored.commitMessage.order);
    // Widths don't change on a reorder.
    expect(
      JSON.stringify(
        Object.fromEntries(Object.entries(graphColumns()).map(([k, v]) => [k, v.width])),
      ),
    ).toBe(widthsBefore);
  });

  it("ignores drops involving the graph zone", () => {
    const before = activeOrderedZones();
    moveGraphZone("graph", "commitSha");
    moveGraphZone("commitSha", "graph");
    expect(activeOrderedZones()).toEqual(before);
  });

  it("reset to default restores the stock order", () => {
    moveGraphZone("commitSha", "ref");
    resetColumnsToDefaultLayout();
    expect(activeOrderedZones()).toEqual([
      "ref",
      "graph",
      "commitMessage",
      "commitAuthor",
      "commitDateTime",
      "commitSha",
    ]);
  });
});
