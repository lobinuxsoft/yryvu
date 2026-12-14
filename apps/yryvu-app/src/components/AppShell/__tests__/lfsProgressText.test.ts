// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { lfsProgressText } from "../lfsProgressText";

describe("lfsProgressText", () => {
  it("reports bytes and files for a download", () => {
    expect(
      lfsProgressText({
        direction: "download",
        files: 5,
        filesDone: 2,
        bytes: 12 * 1024 * 1024,
        bytesSeen: 40 * 1024 * 1024,
        done: false,
      }),
    ).toEqual({
      title: "Downloading LFS files",
      message: "12.0 MB of 40.0 MB · 2 of 5 files",
    });
  });

  it("names uploads and a single file", () => {
    const t = lfsProgressText({
      direction: "upload",
      files: 1,
      filesDone: 0,
      bytes: 512,
      bytesSeen: 2048,
      done: false,
    });
    expect(t.title).toBe("Uploading LFS files");
    expect(t.message).toBe("512 B of 2.0 KB · 0 of 1 file");
  });
});
