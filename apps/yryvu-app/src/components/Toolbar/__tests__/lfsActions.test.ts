// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { LFS_ACTIONS, lfsActionById } from "../lfsActions";

describe("LFS_ACTIONS", () => {
  it("has GitKraken's five commands in order", () => {
    expect(LFS_ACTIONS.map((a) => a.label)).toEqual([
      "Fetch",
      "Checkout",
      "Pull",
      "Push",
      "Prune",
    ]);
  });

  it("finds an action by id", () => {
    expect(lfsActionById("pull")?.done).toBe("LFS pulled successfully");
    expect(lfsActionById("nope")).toBeUndefined();
  });
});
