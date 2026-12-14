// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, onCleanup } from "solid-js";

import { fetchPrune } from "../../ipc";
import { refreshBranches, refreshGraph, repoPath } from "../../state";
import { pruneOnFetch } from "../../state/fetchPrefs";
import { preferences } from "../../state/preferences";
import { autoFetchDelayMs } from "./autoFetchSchedule";

/**
 * Preferences > General > Fetch automatically: fetch every remote of
 * the open repository every N minutes, like GitKraken. It's quiet: no
 * toast, and no SSH prompt (a remote that needs a passphrase or a new
 * host key is skipped until you fetch by hand). Branches and the graph
 * refresh only when a remote was fetched.
 */
export function wireAutoFetch(): void {
  let inFlight = false;

  createEffect(() => {
    const path = repoPath();
    const delay = autoFetchDelayMs(preferences()?.general, path !== undefined);
    if (!path || delay === null) return;

    const tick = async () => {
      if (inFlight || repoPath() !== path) return;
      inFlight = true;
      try {
        const report = await fetchPrune(path, undefined, {
          prune: pruneOnFetch(),
          background: true,
        });
        if (report.succeeded.length > 0 && repoPath() === path) {
          refreshBranches();
          refreshGraph();
        }
      } catch (err) {
        console.warn("auto-fetch failed", err);
      } finally {
        inFlight = false;
      }
    };

    const id = window.setInterval(() => void tick(), delay);
    onCleanup(() => window.clearInterval(id));
  });
}
