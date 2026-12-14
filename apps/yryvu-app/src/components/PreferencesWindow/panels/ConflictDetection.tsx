// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createSignal, type JSX } from "solid-js";

import { preferences, updatePreferences } from "../../../state/preferences";
import { formatBranchList, parseBranchList } from "../../StatusBar/conflictWarning";

/**
 * Conflict detection panel. While it is on, the status bar warns when
 * merging the checked-out branch into its target branch would conflict,
 * and names the files. The check is an in-memory merge of the two branch
 * tips: committed work only, nothing in the repo changes.
 */
export function ConflictDetectionPanel(): JSX.Element {
  const general = () => preferences()?.general;
  const [targetsLocal, setTargetsLocal] = createSignal("");
  const [excludedLocal, setExcludedLocal] = createSignal("");

  createEffect(() => {
    const g = general();
    if (!g) return;
    setTargetsLocal(formatBranchList(g.conflictDetectionTargets ?? []));
    setExcludedLocal(formatBranchList(g.conflictDetectionExcluded ?? []));
  });

  const saveTargets = (raw: string) => {
    const list = parseBranchList(raw);
    setTargetsLocal(formatBranchList(list));
    void updatePreferences({ general: { conflictDetectionTargets: list } });
  };
  const saveExcluded = (raw: string) => {
    const list = parseBranchList(raw);
    setExcludedLocal(formatBranchList(list));
    void updatePreferences({ general: { conflictDetectionExcluded: list } });
  };

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Conflict detection</h3>
      <p class="ui-panel__helper">
        Warns in the status bar when merging your current branch into its
        target branch would conflict, and lists the files. It compares the
        commits on both branches; your repository is not changed.
      </p>

      <label class="notifications-panel__row">
        <input
          type="checkbox"
          class="notifications-panel__toggle"
          checked={general()?.conflictDetectionEnabled ?? true}
          disabled={!preferences()}
          onChange={(e) =>
            void updatePreferences({
              general: { conflictDetectionEnabled: e.currentTarget.checked },
            })
          }
        />
        <span class="notifications-panel__label">
          <span class="notifications-panel__label-text">Detect conflicts</span>
        </span>
      </label>

      <div class="tools-panel__field">
        <label class="ui-panel__label" for="conflict-targets">
          Target branches
        </label>
        <input
          id="conflict-targets"
          class="tools-panel__input"
          type="text"
          placeholder="development, main"
          value={targetsLocal()}
          disabled={!preferences()}
          onInput={(e) => setTargetsLocal(e.currentTarget.value)}
          onChange={(e) => saveTargets(e.currentTarget.value)}
        />
        <p class="ui-panel__helper">
          Comma separated, <code>*</code> allowed. The first one that exists is
          used, preferring the remote's copy. Empty: the remote's default
          branch, then main, then master.
        </p>
      </div>

      <div class="tools-panel__field">
        <label class="ui-panel__label" for="conflict-excluded">
          Excluded branches
        </label>
        <input
          id="conflict-excluded"
          class="tools-panel__input"
          type="text"
          placeholder="wip/*, experiments"
          value={excludedLocal()}
          disabled={!preferences()}
          onInput={(e) => setExcludedLocal(e.currentTarget.value)}
          onChange={(e) => saveExcluded(e.currentTarget.value)}
        />
        <p class="ui-panel__helper">
          No warning while one of these is checked out.
        </p>
      </div>
    </div>
  );
}
