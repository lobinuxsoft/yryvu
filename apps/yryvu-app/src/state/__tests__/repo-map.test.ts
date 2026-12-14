// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from "vitest";

import { forgetRepos, knownRepos, rememberRepo } from "../repo-map";

describe("repo map (#520)", () => {
  beforeEach(() => localStorage.removeItem("yryvu.repoMap"));

  it("remembers repos most recent first, without duplicates", () => {
    rememberRepo("/a");
    rememberRepo("/b");
    rememberRepo("/a");
    expect(knownRepos()).toEqual(["/a", "/b"]);
  });

  it("keeps more than the ten recent repos", () => {
    for (let i = 0; i < 25; i++) rememberRepo(`/r${i}`);
    expect(knownRepos()).toHaveLength(25);
  });

  it("prunes paths reported gone", () => {
    rememberRepo("/a");
    rememberRepo("/b");
    forgetRepos(["/a", "/never-known"]);
    expect(knownRepos()).toEqual(["/b"]);
  });

  it("ignores a corrupt entry", () => {
    localStorage.setItem("yryvu.repoMap", "{not json");
    expect(knownRepos()).toEqual([]);
    localStorage.setItem("yryvu.repoMap", JSON.stringify(["/ok", 3, ""]));
    expect(knownRepos()).toEqual(["/ok"]);
  });
});
