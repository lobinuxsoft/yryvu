// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { inlineBlameOn, setInlineBlameOn } from "../inline-blame";

describe("inline blame toggle", () => {
  it("is off by default", () => {
    expect(inlineBlameOn("/repos/fresh")).toBe(false);
    expect(inlineBlameOn(undefined)).toBe(false);
  });

  it("is kept per repo and persisted", () => {
    setInlineBlameOn("/repos/a", true);
    expect(inlineBlameOn("/repos/a")).toBe(true);
    expect(inlineBlameOn("/repos/b")).toBe(false);
    expect(JSON.parse(localStorage.getItem("yryvu.inlineBlame")!)).toEqual(["/repos/a"]);
    setInlineBlameOn("/repos/a", true);
    expect(JSON.parse(localStorage.getItem("yryvu.inlineBlame")!)).toEqual(["/repos/a"]);
    setInlineBlameOn("/repos/a", false);
    expect(inlineBlameOn("/repos/a")).toBe(false);
    expect(JSON.parse(localStorage.getItem("yryvu.inlineBlame")!)).toEqual([]);
  });
});
