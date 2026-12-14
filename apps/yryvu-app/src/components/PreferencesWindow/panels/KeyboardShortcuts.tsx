// SPDX-License-Identifier: AGPL-3.0-or-later

import { open as openPicker, save as savePicker } from "@tauri-apps/plugin-dialog";
import { createMemo, createSignal, For, onCleanup, Show, type JSX } from "solid-js";

import { exportKeybindings, importKeybindings } from "../../../ipc/keybindings";
import {
  bindingsFor,
  conflictFor,
  conflictingIds,
  exportOverrides,
  importOverrides,
  isOverridden,
} from "../../../keybindings/bindings";
import {
  comboFromEvent,
  displayCombo,
  formatCombo,
  isUsableCombo,
} from "../../../keybindings/combo";
import { CATEGORIES, COMMANDS, type CommandDef } from "../../../keybindings/commands";
import {
  keybindingOverrides,
  replaceAllBindings,
  resetAllBindings,
  resetCommandBindings,
  setCommandBindings,
  setRecordingShortcut,
} from "../../../state/keybindings";
import { preferences } from "../../../state/preferences";
import { notify } from "../../Notifications";

const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Keyboard shortcuts editor (#108). Lists every command in the shortcuts
 * table with its current combo; a row can record a new combo, remove it
 * or go back to the default. Profiles export to and import from JSON.
 *
 * GK lists its own command set; this one lists Yryvu's, so the rows
 * differ where the apps differ.
 */
export function KeyboardShortcutsPanel(): JSX.Element {
  const [recordingId, setRecordingId] = createSignal<string | null>(null);
  const [error, setError] = createSignal<{ id: string; text: string } | null>(null);
  const [filter, setFilter] = createSignal("");
  const [confirmReset, setConfirmReset] = createSignal(false);

  const ready = () => preferences() !== undefined;
  const overrides = keybindingOverrides;
  const conflicts = createMemo(() => conflictingIds(overrides()));

  const visible = (category: string): CommandDef[] => {
    const q = filter().trim().toLowerCase();
    return COMMANDS.filter(
      (c) =>
        c.category === category &&
        (q === "" ||
          c.label.toLowerCase().includes(q) ||
          bindingsFor(c.id, overrides()).some((b) =>
            displayCombo(b, IS_MAC).toLowerCase().includes(q),
          )),
    );
  };

  function stopRecording() {
    window.removeEventListener("keydown", onRecordKey, true);
    setRecordingId(null);
    setRecordingShortcut(false);
  }

  // Registered on window in the capture phase, ahead of the Preferences
  // window's own Escape handler on document, so Escape cancels the
  // recording instead of closing the window.
  function onRecordKey(e: KeyboardEvent) {
    const id = recordingId();
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (e.key === "Escape" && plain) {
      stopRecording();
      return;
    }
    const combo = comboFromEvent(e);
    if (!combo) return; // a modifier on its own; wait for the key
    if (!isUsableCombo(combo)) {
      setError({
        id,
        text: "Use Ctrl, Alt or a function key, so the shortcut can't fire while you type.",
      });
      return;
    }
    const text = formatCombo(combo);
    const taken = conflictFor(text, id, overrides());
    if (taken) {
      setError({ id, text: `${displayCombo(text, IS_MAC)} is already used by "${taken}".` });
      return;
    }
    stopRecording();
    setError(null);
    void persist(() => setCommandBindings(id, [text]));
  }

  function startRecording(id: string) {
    if (recordingId()) stopRecording();
    setError(null);
    setRecordingId(id);
    setRecordingShortcut(true);
    window.addEventListener("keydown", onRecordKey, true);
  }

  onCleanup(stopRecording);

  async function persist(run: () => Promise<void>) {
    try {
      await run();
    } catch (e) {
      notify.error("Could not save the shortcut", { message: String(e) });
    }
  }

  async function exportProfile() {
    const path = await savePicker({
      defaultPath: "yryvu-shortcuts.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!path) return;
    try {
      await exportKeybindings(path, exportOverrides(overrides()));
      notify.success("Shortcuts exported", { message: path });
    } catch (e) {
      notify.error("Could not export the shortcuts", { message: String(e) });
    }
  }

  async function importProfile() {
    const path = await openPicker({
      multiple: false,
      directory: false,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (typeof path !== "string") return;
    try {
      const { overrides: next, skipped } = importOverrides(await importKeybindings(path));
      await replaceAllBindings(next);
      if (skipped.length > 0) {
        notify.info("Shortcuts imported with some entries left out", {
          message: skipped.join("\n"),
        });
      } else {
        notify.success("Shortcuts imported");
      }
    } catch (e) {
      notify.error("Could not import the shortcuts", {
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  function onResetAll() {
    if (!confirmReset()) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    void persist(resetAllBindings);
  }

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Keyboard shortcuts</h3>
      <p class="ui-panel__helper">
        Choose Change, then press the new combination. Esc cancels.
      </p>
      <input
        class="keybindings-panel__filter"
        type="search"
        placeholder="Filter by command or shortcut"
        value={filter()}
        onInput={(e) => setFilter(e.currentTarget.value)}
      />

      <For each={CATEGORIES}>
        {(category) => (
          <Show when={visible(category).length > 0}>
            <h4 class="keybindings-panel__category">{category}</h4>
            <For each={visible(category)}>
              {(command) => {
                const combos = () => bindingsFor(command.id, overrides());
                const recording = () => recordingId() === command.id;
                const conflicted = () => conflicts().has(command.id);
                return (
                  <div
                    class="keybindings-panel__row"
                    data-recording={recording()}
                    data-testid={`keybinding-${command.id}`}
                  >
                    <span class="keybindings-panel__label">{command.label}</span>
                    <span class="keybindings-panel__combos">
                      <Show
                        when={!recording()}
                        fallback={
                          <span class="keybindings-panel__listening">
                            Press a combination…
                          </span>
                        }
                      >
                        <Show
                          when={combos().length > 0}
                          fallback={
                            <span class="keybindings-panel__none">No shortcut</span>
                          }
                        >
                          <For each={combos()}>
                            {(c) => (
                              <kbd class="keybindings-panel__kbd">
                                {displayCombo(c, IS_MAC)}
                              </kbd>
                            )}
                          </For>
                        </Show>
                      </Show>
                    </span>
                    <span class="keybindings-panel__actions">
                      <button
                        type="button"
                        class="dialog__btn"
                        disabled={!ready()}
                        onClick={() => (recording() ? stopRecording() : startRecording(command.id))}
                      >
                        {recording() ? "Cancel" : "Change"}
                      </button>
                      <button
                        type="button"
                        class="dialog__btn"
                        disabled={!ready() || combos().length === 0}
                        onClick={() => void persist(() => setCommandBindings(command.id, []))}
                      >
                        Remove
                      </button>
                      <Show when={isOverridden(command.id, overrides())}>
                        <button
                          type="button"
                          class="dialog__btn"
                          disabled={!ready()}
                          onClick={() => void persist(() => resetCommandBindings(command.id))}
                        >
                          Reset
                        </button>
                      </Show>
                    </span>
                    <Show when={error()?.id === command.id}>
                      <p class="dialog__warning keybindings-panel__message">{error()?.text}</p>
                    </Show>
                    <Show when={conflicted() && error()?.id !== command.id}>
                      <p class="dialog__warning keybindings-panel__message">
                        Shares its shortcut with another command or a fixed shortcut.
                      </p>
                    </Show>
                  </div>
                );
              }}
            </For>
          </Show>
        )}
      </For>

      <div class="gpg-panel__actions keybindings-panel__footer">
        <button
          type="button"
          class="dialog__btn"
          disabled={!ready()}
          onClick={() => void exportProfile()}
        >
          Export…
        </button>
        <button
          type="button"
          class="dialog__btn"
          disabled={!ready()}
          onClick={() => void importProfile()}
        >
          Import…
        </button>
        <button
          type="button"
          class="dialog__btn dialog__btn--danger"
          disabled={!ready() || Object.keys(overrides()).length === 0}
          onClick={onResetAll}
          onBlur={() => setConfirmReset(false)}
        >
          {confirmReset() ? "Click again to reset all" : "Reset all to defaults"}
        </button>
      </div>
    </div>
  );
}
