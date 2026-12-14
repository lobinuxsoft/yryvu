// SPDX-License-Identifier: AGPL-3.0-or-later

import { createResource } from "solid-js";

import { lfsTrackedPaths } from "../../ipc";
import type { FileDiffMeta } from "../../ipc/diff";
import { lfsInfo, repoPath } from "../../state";

/// Which listed files are stored with Git LFS, for the row's LFS badge
/// (#21). Asked only when the repository tracks anything with LFS, and
/// again when the list or the tracked patterns change.
export function createLfsPaths(files: () => FileDiffMeta[]): (path: string) => boolean {
  const [tracked] = createResource(
    () => {
      const repo = repoPath();
      const patterns = lfsInfo.latest?.patterns ?? [];
      const list = files();
      if (!repo || patterns.length === 0 || list.length === 0) return undefined;
      return { repo, patterns: patterns.join("\n"), list };
    },
    async ({ repo, list }) => {
      try {
        return new Set(await lfsTrackedPaths(repo, list.map((f) => f.path)));
      } catch (err) {
        console.error("lfsTrackedPaths failed:", err);
        return new Set<string>();
      }
    },
  );
  return (path) => tracked.latest?.has(path) ?? false;
}
