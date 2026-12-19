// SPDX-License-Identifier: AGPL-3.0-or-later

import { getVersion } from "@tauri-apps/api/app";
import { For, Show, createResource } from "solid-js";

import { checkBranchConflicts, type ConflictCheck } from "../../ipc";
import { branchesNonce, graphNonce, repoPath } from "../../state";
import { preferences, updatePreferences } from "../../state/preferences";
import { found, openUpdateDialog, updateAvailable } from "../../state/updater";
import { DEFAULT_ZOOM, ZOOM_FACTORS } from "../../zoom";
import { IconAlertCircle, IconArrowDown, IconSearch } from "../Icons";
import { notify } from "../Notifications";
import { Tooltip } from "../Tooltip";
import { conflictFileList, conflictSummary } from "./conflictWarning";

const ZOOM_FACTORS_DESC = [...ZOOM_FACTORS].reverse();

function onZoomChange(event: Event & { currentTarget: HTMLSelectElement }): void {
  const next = Number.parseFloat(event.currentTarget.value);
  if (!Number.isFinite(next)) return;
  void updatePreferences({ ui: { zoom: next } });
}

type ConflictSource = [string, string[], string[], number, number];

/// Conflict detection: re-checked whenever the graph or the branches
/// refresh (commits, checkouts, fetches, auto-fetch included).
function useConflictCheck() {
  const [check] = createResource<ConflictCheck | null, ConflictSource>(
    (): ConflictSource | undefined => {
      const path = repoPath();
      const general = preferences()?.general;
      if (!path || !general?.conflictDetectionEnabled) return undefined;
      return [
        path,
        general.conflictDetectionTargets ?? [],
        general.conflictDetectionExcluded ?? [],
        graphNonce(),
        branchesNonce(),
      ];
    },
    async ([path, targets, excluded]) => {
      try {
        return await checkBranchConflicts(path, targets, excluded);
      } catch (err) {
        console.warn("conflict check failed:", err);
        return null;
      }
    },
  );
  return () => (preferences()?.general.conflictDetectionEnabled ? check.latest : null);
}

export function StatusBar() {
  // The app version from tauri.conf.json, which release-please bumps on
  // every release. The segment stays hidden until it is known.
  const [version] = createResource(async () => {
    try {
      return await getVersion();
    } catch (err) {
      console.warn("getVersion failed:", err);
      return "";
    }
  });
  const zoom = () => preferences()?.ui.zoom ?? DEFAULT_ZOOM;
  const conflicts = useConflictCheck();
  const showConflictFiles = (c: ConflictCheck) =>
    notify.info(conflictSummary(c) ?? "", {
      message: `Merging ${c.branch} into ${c.target} would conflict in:\n${conflictFileList(c)}`,
    });

  return (
    <div class="statusbar">
      <Show when={repoPath()} fallback={<span class="statusbar__segment">No repository open</span>}>
        <Tooltip text={repoPath()!}>
          <span class="statusbar__segment">
            {repoPath()!.split("/").filter(Boolean).pop()}
          </span>
        </Tooltip>
      </Show>

      <Show when={conflictSummary(conflicts())}>
        {(summary) => (
          <Tooltip text={conflictFileList(conflicts()!)}>
            <button
              type="button"
              class="statusbar__segment statusbar__conflicts"
              onClick={() => showConflictFiles(conflicts()!)}
            >
              <IconAlertCircle width={12} height={12} />
              {summary()}
            </button>
          </Tooltip>
        )}
      </Show>

      <div class="statusbar__spacer" />

      <Show when={updateAvailable()}>
        <Tooltip text="Open the update dialog">
          <button
            type="button"
            class="statusbar__segment statusbar__update"
            onClick={openUpdateDialog}
          >
            <IconArrowDown width={12} height={12} />
            Update v{found()?.version} available
          </button>
        </Tooltip>
      </Show>

      <Tooltip text="UI zoom">
      <label class="statusbar__segment statusbar__zoom">
        <IconSearch width={12} height={12} />
        <select
          class="statusbar__zoom-select"
          onChange={onZoomChange}
          disabled={!preferences()}
          aria-label="UI zoom"
        >
          <For each={ZOOM_FACTORS_DESC}>
            {(factor) => (
              <option value={String(factor)} selected={zoom() === factor}>
                {Math.round(factor * 100)}%
              </option>
            )}
          </For>
        </select>
      </label>
      </Tooltip>
      <span class="statusbar__badge-pro">OSS</span>
      <Show when={version()}>
        <span class="statusbar__segment">v{version()}</span>
      </Show>
    </div>
  );
}
