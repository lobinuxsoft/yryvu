// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { planResolution } from "../deepLinkPlan";

describe("planResolution (#520)", () => {
  it("opens the single match", () => {
    expect(planResolution({ matches: ["/a"], missingRemote: ["/b"] })).toEqual({
      kind: "open",
      repo: "/a",
    });
  });

  it("asks to pick among several matches", () => {
    expect(
      planResolution({ matches: ["/a", "/b"], missingRemote: [] }),
    ).toEqual({
      kind: "pick",
      paths: ["/a", "/b"],
    });
  });

  it("offers to add the remote when only the history matches", () => {
    expect(planResolution({ matches: [], missingRemote: ["/c"] })).toEqual({
      kind: "addRemote",
      paths: ["/c"],
    });
  });

  it("reports not found when nothing matches", () => {
    expect(planResolution({ matches: [], missingRemote: [] })).toEqual({
      kind: "notFound",
    });
  });
});
