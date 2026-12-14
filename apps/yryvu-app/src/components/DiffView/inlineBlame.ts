// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BlameLine } from "../../ipc";

/// Blame data for the inline annotations in the diff modes (#24).
///
/// `side` says which side of the diff the blamed revision matches:
/// - `new`: a commit's diff, blamed at that commit. Added and context
///   lines carry the annotation by their new line number; removed lines
///   belong to the parent and get none.
/// - `old`: a working-tree diff, blamed at HEAD. Context and removed
///   lines carry the annotation by their old line number; added lines
///   aren't committed yet.
///
/// `byLine` is empty while the blame loads, or when the old side isn't
/// HEAD (an unstaged diff of a file that also has staged changes).
export interface InlineBlameSource {
  side: "new" | "old";
  byLine: Map<number, BlameLine>;
}

export type LineKindForBlame = "added" | "removed" | "context";

/// What to show at the end of one diff line: a blame entry, the
/// "not committed yet" marker, or nothing.
export type InlineAnnotation = BlameLine | "uncommitted" | undefined;

export function indexBlame(lines: BlameLine[] | undefined): Map<number, BlameLine> {
  const byLine = new Map<number, BlameLine>();
  for (const l of lines ?? []) byLine.set(l.lineNo, l);
  return byLine;
}

export function annotationFor(
  src: InlineBlameSource,
  kind: LineKindForBlame,
  oldNo: number | null | undefined,
  newNo: number | null | undefined,
): InlineAnnotation {
  if (src.side === "new") {
    if (kind === "removed" || newNo == null) return undefined;
    return src.byLine.get(newNo);
  }
  if (kind === "added") return "uncommitted";
  if (oldNo == null) return undefined;
  return src.byLine.get(oldNo);
}

/// One-line label: `author · date · short sha`.
export function annotationLabel(a: BlameLine, formatDate: (t: number) => string): string {
  return [a.authorName, formatDate(a.time), a.shortSha].filter(Boolean).join(" · ");
}

/// Hover text: the commit summary, then who and when, then the full sha.
export function annotationTitle(a: BlameLine, formatDate: (t: number) => string): string {
  const who = a.authorEmail ? `${a.authorName} <${a.authorEmail}>` : a.authorName;
  return [a.summary, `${who}, ${formatDate(a.time)}`, a.sha].filter(Boolean).join("\n");
}
