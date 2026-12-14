// SPDX-License-Identifier: AGPL-3.0-or-later

import type { LfsAction } from "../../ipc/lfs";

/// The toolbar LFS button's entries, in GitKraken's order, with the
/// toast each one ends in.
export const LFS_ACTIONS: readonly {
  id: LfsAction;
  label: string;
  running: string;
  done: string;
}[] = [
  { id: "fetch", label: "Fetch", running: "Fetching LFS files", done: "LFS fetched successfully" },
  { id: "checkout", label: "Checkout", running: "Checking out LFS files", done: "LFS checked out successfully" },
  { id: "pull", label: "Pull", running: "Pulling LFS files", done: "LFS pulled successfully" },
  { id: "push", label: "Push", running: "Pushing LFS files", done: "LFS pushed successfully" },
  { id: "prune", label: "Prune", running: "Pruning LFS files", done: "LFS pruned successfully" },
];

export function lfsActionById(id: string) {
  return LFS_ACTIONS.find((a) => a.id === id);
}
