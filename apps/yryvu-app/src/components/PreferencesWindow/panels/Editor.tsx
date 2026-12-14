// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createSignal, type JSX } from "solid-js";

import type { EditorPreferences } from "../../../ipc";
import { preferences, updatePreferences } from "../../../state/preferences";

const TAB_SIZE_MIN = 1;
const TAB_SIZE_MAX = 16;

function clampInt(raw: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

/**
 * Editor preferences (issue #342, trimmed by #344). Yryvu has no file
 * editor, so only the two options GitKraken also applies to the hunk
 * diff are shown: tab size and word wrap. `AppShell/diffDisplay.ts`
 * applies them. Line numbers, line endings and the syntax toggle were
 * dropped from the UI: in GitKraken they only affect its editor, and
 * the diff always highlights. Their stored values are kept so older
 * preference files still load.
 *
 * Tab-size keeps its local signal as a string so the input can be
 * momentarily empty during editing; persistence parses + clamps and
 * falls back to the currently-persisted value on a typo.
 */
export function EditorPanel(): JSX.Element {
  const [tabSizeLocal, setTabSizeLocal] = createSignal("");

  createEffect(() => {
    const prefs = preferences();
    if (!prefs) return;
    setTabSizeLocal(String(prefs.editor.tabSize));
  });

  const persist = (patch: Partial<EditorPreferences>) => {
    if (!preferences()) return;
    void updatePreferences({ editor: patch });
  };

  const ready = () => preferences() !== undefined;

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Diff</h3>
      <p class="ui-panel__helper">
        How code is laid out in diffs. The font and its size come from
        your theme and the global zoom (UI section).
      </p>

      <div class="editor-panel__field editor-panel__field--narrow">
        <label class="ui-panel__label" for="editor-panel-tab-size">
          Tab size
        </label>
        <input
          id="editor-panel-tab-size"
          class="editor-panel__input editor-panel__input--numeric"
          type="number"
          min={TAB_SIZE_MIN}
          max={TAB_SIZE_MAX}
          step={1}
          value={tabSizeLocal()}
          disabled={!ready()}
          onInput={(e) => setTabSizeLocal(e.currentTarget.value)}
          onChange={(e) => {
            const fallback = preferences()?.editor.tabSize ?? TAB_SIZE_MIN;
            persist({
              tabSize: clampInt(
                e.currentTarget.value,
                fallback,
                TAB_SIZE_MIN,
                TAB_SIZE_MAX,
              ),
            });
          }}
        />
      </div>

      <label class="notifications-panel__row">
        <input
          type="checkbox"
          class="notifications-panel__toggle"
          checked={preferences()?.editor.wordWrap ?? true}
          disabled={!ready()}
          onChange={(e) => persist({ wordWrap: e.currentTarget.checked })}
        />
        <span class="notifications-panel__label">
          <span class="notifications-panel__label-text">Word wrap</span>
          <span class="notifications-panel__hint">
            Wrap long lines in the diff. Off scrolls sideways instead
            (unified and full-file views; split view always wraps).
          </span>
        </span>
      </label>
    </div>
  );
}
