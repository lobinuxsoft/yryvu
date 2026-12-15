// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import type { BlameLine } from "../../../ipc";
import {
  annotationFor,
  annotationLabel,
  annotationTitle,
  indexBlame,
  type InlineBlameSource,
} from "../inlineBlameIndex";

function blame(lineNo: number, sha: string): BlameLine {
  return {
    lineNo,
    sha,
    shortSha: sha.slice(0, 7),
    authorName: "Ana",
    authorEmail: "ana@example.com",
    time: 1_700_000_000,
    summary: `commit ${sha}`,
    content: "",
    continuesRun: false,
  };
}

const lines = [blame(1, "aaaaaaaaaa"), blame(2, "bbbbbbbbbb"), blame(3, "cccccccccc")];

describe("annotationFor", () => {
  it("uses the new line number for a commit's diff", () => {
    const src: InlineBlameSource = { side: "new", byLine: indexBlame(lines) };
    expect(annotationFor(src, "added", null, 2)).toEqual(lines[1]);
    expect(annotationFor(src, "context", 9, 3)).toEqual(lines[2]);
    expect(annotationFor(src, "removed", 1, null)).toBeUndefined();
  });

  it("uses the old line number for a working-tree diff", () => {
    const src: InlineBlameSource = { side: "old", byLine: indexBlame(lines) };
    expect(annotationFor(src, "removed", 1, null)).toEqual(lines[0]);
    expect(annotationFor(src, "context", 3, 7)).toEqual(lines[2]);
    expect(annotationFor(src, "added", null, 2)).toBe("uncommitted");
  });

  it("shows nothing while the blame is loading", () => {
    const src: InlineBlameSource = { side: "new", byLine: indexBlame(undefined) };
    expect(annotationFor(src, "context", 1, 1)).toBeUndefined();
  });
});

describe("annotation text", () => {
  const date = () => "2023-11-14";

  it("labels author, date and short sha", () => {
    expect(annotationLabel(lines[0], date)).toBe("Ana · 2023-11-14 · aaaaaaa");
  });

  it("puts the summary first in the hover text", () => {
    expect(annotationTitle(lines[0], date)).toBe(
      "commit aaaaaaaaaa\nAna <ana@example.com>, 2023-11-14\naaaaaaaaaa",
    );
  });
});
