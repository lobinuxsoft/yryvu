// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { isNotConfigured } from "../externalTerminalError";

describe("external terminal errors", () => {
  it("recognises the backend's not-configured error", () => {
    expect(isNotConfigured("external terminal path is not configured")).toBe(true);
    expect(isNotConfigured(new Error("failed to spawn `wt.exe`: not found"))).toBe(false);
  });
});
