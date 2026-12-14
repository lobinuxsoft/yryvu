// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Keyboard shortcut overrides (#108), kept in the backend preferences
 * file. The window keydown listener reads `windowBindings()`; the native
 * menu is rebuilt with `menuAccelerators` whenever an override changes.
 */

import { createSignal } from "solid-js";

import { setMenuAccelerators } from "../ipc/keybindings";
import {
  compileWindowBindings,
  menuAccelerators,
  type Overrides,
} from "../keybindings/bindings";
import { findCommand } from "../keybindings/commands";
import { mutatePreferences, preferences, preferencesReady } from "./preferences";

const NONE: Overrides = {};

export function keybindingOverrides(): Overrides {
  return preferences()?.keybindings ?? NONE;
}

let compiledFor: Overrides | undefined;
let compiled: ReturnType<typeof compileWindowBindings> = [];

/// The keydown table, rebuilt only when the overrides change.
export function windowBindings(): ReturnType<typeof compileWindowBindings> {
  const current = keybindingOverrides();
  if (current !== compiledFor) {
    compiledFor = current;
    compiled = compileWindowBindings(current);
  }
  return compiled;
}

/// True while the editor waits for a new combo, so the shell doesn't run
/// the command that combo currently belongs to.
export const [recordingShortcut, setRecordingShortcut] = createSignal(false);

async function saveOverrides(next: Record<string, readonly string[]>): Promise<void> {
  await mutatePreferences((current) => ({
    ...current,
    keybindings: Object.fromEntries(
      Object.entries(next).map(([id, combos]) => [id, [...combos]]),
    ),
  }));
  await syncMenuAccelerators();
}

export function setCommandBindings(id: string, combos: readonly string[]): Promise<void> {
  return saveOverrides({ ...keybindingOverrides(), [id]: combos });
}

export function resetCommandBindings(id: string): Promise<void> {
  const next = { ...keybindingOverrides() };
  delete next[id];
  return saveOverrides(next);
}

export function resetAllBindings(): Promise<void> {
  return saveOverrides({});
}

export function replaceAllBindings(next: Record<string, readonly string[]>): Promise<void> {
  return saveOverrides(next);
}

let terminalFocused = false;

/// Push the current shortcuts to the native menu.
export async function syncMenuAccelerators(): Promise<void> {
  const prefs = await preferencesReady();
  await setMenuAccelerators(menuAccelerators(prefs.keybindings ?? NONE), terminalFocused);
}

/// The embedded terminal gained or lost focus (#25). On Linux and
/// Windows the menu drops its Ctrl shortcuts meanwhile, so Ctrl+K,
/// Ctrl+W and the rest reach the shell; the panel toggle stays.
export async function setTerminalMenuFocus(focused: boolean): Promise<void> {
  if (focused === terminalFocused) return;
  terminalFocused = focused;
  await syncMenuAccelerators();
}

/// At startup the menu is built with the defaults; rebuild it only when
/// an override touches one of its items.
export async function applySavedMenuAccelerators(): Promise<void> {
  const prefs = await preferencesReady();
  const touchesMenu = Object.keys(prefs.keybindings ?? NONE).some(
    (id) => findCommand(id)?.menuId !== undefined,
  );
  if (touchesMenu) await syncMenuAccelerators();
}
