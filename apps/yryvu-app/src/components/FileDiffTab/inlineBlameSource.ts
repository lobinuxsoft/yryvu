// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Accessor, createResource } from "solid-js";

import { getFileBlame, getWorkingTreeStatus } from "../../ipc";
import {
  fileViewMode,
  repoPath,
  selectedDiffFile,
  workingTreeNonce,
} from "../../state";
import { inlineBlameOn } from "../../state/inline-blame";
import { indexBlame, type InlineBlameSource } from "../DiffView/inlineBlameIndex";

type DiffSource = [string, NonNullable<ReturnType<typeof selectedDiffFile>>, number];

export function createInlineBlame(): Accessor<InlineBlameSource | undefined> {
  /// Inline blame for the diff modes (#24). A commit's diff is blamed at
  /// that commit (new side). A working-tree diff is blamed at HEAD (old
  /// side), which only matches the old side of an unstaged diff when the
  /// file has nothing staged; otherwise only the added lines are marked.
  const [inlineBlameData] = createResource<InlineBlameSource | null, DiffSource>(
    (): DiffSource | undefined => {
      const p = repoPath();
      const sel = selectedDiffFile();
      const mode = fileViewMode();
      if (!p || !sel || !inlineBlameOn(p)) return undefined;
      if (mode !== "hunk" && mode !== "inline" && mode !== "split") return undefined;
      return [p, sel, workingTreeNonce()];
    },
    async ([p, sel]): Promise<InlineBlameSource | null> => {
      try {
        if (sel.kind === "commit") {
          const b = await getFileBlame(p, sel.path, sel.sha);
          return { side: "new", byLine: indexBlame(b.lines) };
        }
        if (sel.side === "unstaged") {
          const status = await getWorkingTreeStatus(p);
          if (status.staged.some((c) => c.path === sel.path)) {
            return { side: "old", byLine: new Map() };
          }
        }
        const b = await getFileBlame(p, sel.path, undefined);
        return { side: "old", byLine: indexBlame(b.lines) };
      } catch {
        // New file, deleted file, unborn HEAD: nothing to blame. Added
        // lines in a working-tree diff still read "Not committed yet".
        return sel.kind === "commit" ? null : { side: "old", byLine: new Map() };
      }
    },
  );

  /// While inline blame is on, every line keeps its slot from the first
  /// render, empty until the blame arrives, so nothing reflows.
  const inlineBlame = (): InlineBlameSource | undefined => {
    const p = repoPath();
    const sel = selectedDiffFile();
    if (!p || !sel || !inlineBlameOn(p)) return undefined;
    const loaded = inlineBlameData.loading ? undefined : inlineBlameData();
    if (loaded) return loaded;
    return { side: sel.kind === "commit" ? "new" : "old", byLine: new Map() };
  };

  return inlineBlame;
}
