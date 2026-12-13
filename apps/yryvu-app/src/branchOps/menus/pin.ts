// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BranchInfo } from "../../ipc";
import type { ContextMenuItem } from "../../components/ContextMenu";
import { repoPath } from "../../state/repo-base";
import { pinnedBranch, setPinnedBranch } from "../../state/pinned-branch";

/// "Pin to left" toggle shared by the local and remote branch menus
/// (#233). Pinning makes the branch's first-parent chain own the leftmost
/// graph lane instead of HEAD; the graph re-streams because the pin is
/// part of its reload key.
export function pinMenuItem(b: BranchInfo): ContextMenuItem {
  const pinned = pinnedBranch(repoPath()) === b.full_name;
  return {
    label: pinned ? `Unpin '${b.name}' from left` : `Pin '${b.name}' to left`,
    onSelect: () => {
      const path = repoPath();
      if (path) setPinnedBranch(path, pinned ? null : b.full_name);
    },
  };
}
