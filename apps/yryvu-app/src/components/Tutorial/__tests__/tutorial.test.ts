// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { clipToViewport, placeCard, unionBox } from "../placement";
import { STEPS } from "../steps";

describe("tutorial steps", () => {
  it("has unique ids and something to point at", () => {
    const ids = STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of STEPS) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.body.length).toBeGreaterThan(0);
      expect(s.targets.length).toBeGreaterThan(0);
    }
  });

  it("covers the areas #101 asks for", () => {
    const ids = STEPS.map((s) => s.id);
    const wanted = ["graph", "refs", "context-menu", "sidebar", "staging", "commit", "sync", "diff"];
    for (const id of wanted) {
      expect(ids).toContain(id);
    }
  });
});

describe("unionBox", () => {
  it("returns null with nothing visible", () => {
    expect(unionBox([])).toBeNull();
    expect(unionBox([{ left: 5, top: 5, width: 0, height: 10 }])).toBeNull();
  });

  it("wraps every box", () => {
    expect(
      unionBox([
        { left: 10, top: 20, width: 30, height: 10 },
        { left: 50, top: 15, width: 10, height: 10 },
      ]),
    ).toEqual({ left: 10, top: 15, width: 50, height: 15 });
  });
});

describe("clipToViewport", () => {
  it("cuts off what is outside the window", () => {
    expect(clipToViewport({ left: -10, top: 900, width: 100, height: 200 }, 800, 1000)).toEqual({
      left: 0,
      top: 900,
      width: 90,
      height: 100,
    });
  });

  it("returns null when fully off screen", () => {
    expect(clipToViewport({ left: 900, top: 0, width: 50, height: 50 }, 800, 600)).toBeNull();
  });
});

describe("placeCard", () => {
  const card = { width: 300, height: 150 };

  it("centres the card when there is no target", () => {
    expect(placeCard(null, card, 1000, 800)).toEqual({ left: 350, top: 325 });
  });

  it("goes below the target when it fits", () => {
    const pos = placeCard({ left: 100, top: 50, width: 200, height: 40 }, card, 1000, 800);
    expect(pos).toEqual({ left: 50, top: 102 });
  });

  it("goes above when there is no room below", () => {
    const pos = placeCard({ left: 400, top: 700, width: 100, height: 40 }, card, 1000, 800);
    expect(pos.top).toBe(700 - 12 - 150);
  });

  it("goes beside a target that fills the height", () => {
    const pos = placeCard({ left: 0, top: 0, width: 250, height: 800 }, card, 1000, 800);
    expect(pos.left).toBe(262);
  });

  it("stays inside the window over a target that fills it", () => {
    const pos = placeCard({ left: 0, top: 0, width: 1000, height: 800 }, card, 1000, 800);
    expect(pos).toEqual({ left: 350, top: 325 });
  });

  it("never pushes the card off the left edge", () => {
    const pos = placeCard({ left: 0, top: 10, width: 20, height: 20 }, card, 1000, 800);
    expect(pos.left).toBe(8);
  });
});
