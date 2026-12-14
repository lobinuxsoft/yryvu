// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { diffDisplayAttrs } from "../diffDisplay";

describe("diff display from Preferences > Editor", () => {
  it("wraps unless word wrap is explicitly off", () => {
    expect(diffDisplayAttrs(undefined)).toEqual({ wrap: "on", tabSize: "4" });
    expect(diffDisplayAttrs({ tabSize: 2, wordWrap: true })).toEqual({
      wrap: "on",
      tabSize: "2",
    });
    expect(diffDisplayAttrs({ tabSize: 8, wordWrap: false }).wrap).toBe("off");
  });

  it("keeps the tab size in a sane range", () => {
    expect(diffDisplayAttrs({ tabSize: 0, wordWrap: true }).tabSize).toBe("4");
    expect(diffDisplayAttrs({ tabSize: 40, wordWrap: true }).tabSize).toBe("16");
  });
});
