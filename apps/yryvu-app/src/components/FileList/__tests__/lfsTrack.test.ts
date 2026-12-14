// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { lfsTrackEntries } from "../lfsTrack";

describe("lfsTrackEntries", () => {
  it("offers the file, its extension and its folder", () => {
    expect(lfsTrackEntries("art/design.psd")).toEqual([
      { label: "Track 'art/design.psd' with LFS", pattern: "art/design.psd" },
      { label: "Track all '.psd' files with LFS", pattern: "*.psd" },
      { label: "Track all files in 'art/' with LFS", pattern: "art/**" },
    ]);
  });

  it("leaves out the folder entry at the repo root", () => {
    expect(lfsTrackEntries("logo.png").map((e) => e.pattern)).toEqual([
      "logo.png",
      "*.png",
    ]);
  });

  it("leaves out the extension entry without an extension", () => {
    expect(lfsTrackEntries("bin/tool").map((e) => e.pattern)).toEqual([
      "bin/tool",
      "bin/**",
    ]);
    expect(lfsTrackEntries(".env").map((e) => e.pattern)).toEqual([".env"]);
  });

  it("offers nothing for Git's own files", () => {
    expect(lfsTrackEntries(".gitattributes")).toEqual([]);
    expect(lfsTrackEntries("sub/.gitignore")).toEqual([]);
  });
});
