// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DiffHunk } from "../../ipc";

/// Markers applied to each line of the modified-side full file when
/// projecting a diff onto it. Mirrors GitKraken's INLINE mode where the
/// gutter sigils flow over the entire file, not just hunk windows.
export type LineMarker = "added" | "context" | "removed";

export interface MarkedLine {
  content: string;
  marker: LineMarker;
  /// 1-based line number on the modified side; `null` for `removed`
  /// lines (they don't exist in the modified file).
  newLineNo: number | null;
  /// 1-based line number on the original side; `null` for `added`.
  oldLineNo: number | null;
}

/// Project the diff hunks onto the modified-side full file so every
/// line carries a marker. Lines outside any hunk are `context`; added /
/// removed lines come from the hunk metadata directly.
///
/// We walk the modified file once; whenever a hunk starts at the
/// current new-line cursor we splice the hunk's `+` / `-` / ` ` lines
/// in. Removed lines are inserted *between* full-file lines (they have
/// no modified-side position), preserving GK's visual order.
export function buildInlineMarkedLines(
  fullModified: string,
  hunks: DiffHunk[],
): MarkedLine[] {
  const fileLines = fullModified.split("\n");
  // Trailing newline yields a final empty element; drop it so we don't
  // render a phantom line at the bottom.
  if (fileLines.length > 0 && fileLines[fileLines.length - 1] === "") {
    fileLines.pop();
  }

  const byStart = new Map<number, DiffHunk>();
  for (const h of hunks) byStart.set(h.new_start, h);

  const out: MarkedLine[] = [];
  let i = 0; // 0-based index into fileLines
  // Old-side line number minus new-side line number for the lines
  // between hunks: each hunk shifts it by what it removed minus what it
  // added.
  let oldShift = 0;
  while (i < fileLines.length) {
    const newLineNo = i + 1;
    const hunk = byStart.get(newLineNo);
    if (hunk) {
      for (const line of hunk.lines) {
        out.push({
          content: line.content,
          marker: line.kind,
          newLineNo: line.new_line_no,
          oldLineNo: line.old_line_no,
        });
      }
      // Skip over the hunk's modified-side window in the full file
      // since we've already emitted those lines from the hunk.
      i += hunk.new_count;
      oldShift += hunk.old_count - hunk.new_count;
      continue;
    }
    out.push({
      content: fileLines[i],
      marker: "context",
      newLineNo,
      oldLineNo: newLineNo + oldShift,
    });
    i++;
  }

  // Append trailing hunks past EOF (rare — pure-addition trailers).
  for (const h of hunks) {
    if (h.new_start > fileLines.length) {
      for (const line of h.lines) {
        out.push({
          content: line.content,
          marker: line.kind,
          newLineNo: line.new_line_no,
          oldLineNo: line.old_line_no,
        });
      }
    }
  }

  return out;
}
