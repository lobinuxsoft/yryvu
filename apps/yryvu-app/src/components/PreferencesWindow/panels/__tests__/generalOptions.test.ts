// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { AUTOCRLF_OPTIONS, isWindows } from "../generalOptions";

describe("General panel options", () => {
  it("offers every core.autocrlf value plus not set", () => {
    expect(AUTOCRLF_OPTIONS.map((o) => o.value)).toEqual(["", "true", "input", "false"]);
  });

  it("detects Windows from the user agent", () => {
    expect(isWindows("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(true);
    expect(isWindows("Mozilla/5.0 (X11; Linux x86_64)")).toBe(false);
    expect(isWindows("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe(false);
  });
});
