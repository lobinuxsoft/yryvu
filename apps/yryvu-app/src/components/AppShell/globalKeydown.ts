// SPDX-License-Identifier: AGPL-3.0-or-later

import { matchWindowCommand } from "../../keybindings/bindings";
import { runWindowCommand } from "../../keybindings/dispatch";
import { recordingShortcut, windowBindings } from "../../state/keybindings";
import { undoDirtyPrompt } from "../../undoOps";

/// True when the keyboard event target is a text-editing element. The
/// global listener bails on those so the user's typing-level undo
/// (browser default) survives intact.
function isInsideEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return true;
  return target.isContentEditable;
}

/// Window-level keyboard dispatch for the shell. Which combo runs which
/// command comes from the shortcuts table (`keybindings/commands.ts`)
/// plus the user's overrides from Preferences → Keyboard shortcuts
/// (#108). Skips editable targets so the commit-message editor and
/// dialog inputs keep native Ctrl+Z.
export function handleGlobalKeyDown(e: KeyboardEvent): void {
  if (isInsideEditable(e.target)) return;
  // The shortcuts editor is listening for a new combo; it owns the key.
  if (recordingShortcut()) return;
  // The dirty dialog is modal, and the parked op lives in a single signal
  // — a second Ctrl+Z / Ctrl+Shift+Z would overwrite it, mutating the
  // dialog's text under the cursor so "Discard & Undo" runs the op the
  // user never read (#473). Shell keybinds stay off until it is answered.
  if (undoDirtyPrompt() !== null) return;

  const id = matchWindowCommand(e, windowBindings());
  if (!id) return;
  e.preventDefault();
  runWindowCommand(id, e.repeat);
}
