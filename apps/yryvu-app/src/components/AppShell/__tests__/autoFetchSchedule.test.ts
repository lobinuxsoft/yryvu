// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { autoFetchDelayMs, intervalMinutes } from "../autoFetchSchedule";

describe("autoFetchDelayMs", () => {
  it("is off without a repository, preferences, or when disabled", () => {
    const on = { autoFetchEnabled: true, autoFetchIntervalSecs: 600 };
    expect(autoFetchDelayMs(on, false)).toBeNull();
    expect(autoFetchDelayMs(undefined, true)).toBeNull();
    expect(autoFetchDelayMs({ ...on, autoFetchEnabled: false }, true)).toBeNull();
  });

  it("uses the stored interval", () => {
    expect(autoFetchDelayMs({ autoFetchEnabled: true, autoFetchIntervalSecs: 300 }, true)).toBe(
      300_000,
    );
  });

  it("clamps silly intervals instead of fetching in a loop", () => {
    expect(autoFetchDelayMs({ autoFetchEnabled: true, autoFetchIntervalSecs: 1 }, true)).toBe(
      60_000,
    );
    expect(autoFetchDelayMs({ autoFetchEnabled: true, autoFetchIntervalSecs: 99_999 }, true)).toBe(
      3_600_000,
    );
    expect(autoFetchDelayMs({ autoFetchEnabled: true, autoFetchIntervalSecs: 0 }, true)).toBe(
      600_000,
    );
  });

  it("shows the interval in whole minutes", () => {
    expect(intervalMinutes(600)).toBe(10);
    expect(intervalMinutes(90)).toBe(2);
    expect(intervalMinutes(undefined)).toBe(10);
  });
});
