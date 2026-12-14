// SPDX-License-Identifier: AGPL-3.0-or-later

import { createResource, createSignal } from "solid-js";

import { lfsStatus, type LfsStatus } from "../ipc";
import { repoPath } from "./repo-base";

/// Bumped after anything that changes the open repo's LFS setup
/// (Initialize, Track, Untrack), so the toolbar button and the file
/// menu follow.
const [lfsNonce, setLfsNonce] = createSignal(0);
export function refreshLfsStatus() {
  setLfsNonce((n) => n + 1);
}

/// git-lfs version and the open repository's LFS setup. `undefined`
/// with no repo open or when the check fails.
export const [lfsInfo] = createResource<LfsStatus | undefined, [string, number]>(
  () => {
    const path = repoPath();
    return path ? ([path, lfsNonce()] as [string, number]) : undefined;
  },
  async ([path]) => {
    try {
      return await lfsStatus(path);
    } catch (err) {
      console.error("lfsStatus failed:", err);
      return undefined;
    }
  },
);

/// git-lfs is installed and the open repository is initialized for it:
/// the toolbar LFS button and the file menu's Track entries show.
export const lfsReady = () => {
  const info = lfsInfo.latest;
  return !!info?.version && info.initialized;
};
