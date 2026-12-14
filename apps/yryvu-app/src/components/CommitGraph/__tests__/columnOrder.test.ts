// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { isReorderableZone, reorderZones } from "../columnOrder";
import {
  compactColumnLayout,
  defaultColumnLayout,
  orderedVisibleZones,
  type GraphZoneId,
} from "../columns";

function orderOf(layout: ReturnType<typeof defaultColumnLayout>): GraphZoneId[] {
  return orderedVisibleZones(layout);
}

describe("reorderZones", () => {
  it("moves a zone right into the target's slot", () => {
    const next = reorderZones(defaultColumnLayout(), "commitMessage", "commitDateTime")!;
    expect(orderOf(next)).toEqual([
      "ref",
      "graph",
      "commitAuthor",
      "commitDateTime",
      "commitMessage",
      "commitSha",
    ]);
  });

  it("moves a zone left into the target's slot", () => {
    const next = reorderZones(defaultColumnLayout(), "commitSha", "commitMessage")!;
    expect(orderOf(next)).toEqual([
      "ref",
      "graph",
      "commitSha",
      "commitMessage",
      "commitAuthor",
      "commitDateTime",
    ]);
  });

  it("keeps the graph zone in its slot when a zone crosses it", () => {
    const next = reorderZones(defaultColumnLayout(), "ref", "commitMessage")!;
    expect(orderOf(next)).toEqual([
      "commitMessage",
      "graph",
      "ref",
      "commitAuthor",
      "commitDateTime",
      "commitSha",
    ]);
  });

  it("refuses the graph zone and same-zone drops", () => {
    expect(isReorderableZone("graph")).toBe(false);
    expect(reorderZones(defaultColumnLayout(), "graph", "ref")).toBeNull();
    expect(reorderZones(defaultColumnLayout(), "ref", "graph")).toBeNull();
    expect(reorderZones(defaultColumnLayout(), "ref", "ref")).toBeNull();
  });

  it("keeps widths and visibility, and hidden zones keep their place", () => {
    const compact = compactColumnLayout(); // dateTime hidden
    const next = reorderZones(compact, "commitSha", "commitAuthor")!;
    expect(next.commitDateTime.visible).toBe(false);
    expect(next.commitSha.width).toBe(compact.commitSha.width);
    expect(orderOf(next)).toEqual([
      "ref",
      "graph",
      "commitSha",
      "commitAuthor",
      "commitMessage",
    ]);
    const orders = Object.values(next).map((s) => s.order).sort();
    expect(orders).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
