// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Effective shortcuts = defaults with the user's overrides on top (#108).
 * Pure, so the matcher and the editor's checks are testable in node.
 *
 * Overrides map a command id to its full list of combos; an empty list
 * means the user removed the shortcut. Ids with no entry keep their
 * defaults.
 */

import {
  type Combo,
  eventMatches,
  type KeyEventLike,
  normalizeCombo,
  parseCombo,
} from "./combo";
import { COMMANDS, type CommandDef, findCommand, RESERVED } from "./commands";

export type Overrides = Readonly<Record<string, readonly string[]>>;

export function bindingsFor(id: string, overrides: Overrides): readonly string[] {
  const own = overrides[id];
  if (own) return own;
  return findCommand(id)?.defaults ?? [];
}

export function isOverridden(id: string, overrides: Overrides): boolean {
  return Object.prototype.hasOwnProperty.call(overrides, id);
}

interface Compiled {
  command: CommandDef;
  combo: Combo;
}

/// The window keydown table for one set of overrides.
export function compileWindowBindings(overrides: Overrides): Compiled[] {
  const out: Compiled[] = [];
  for (const command of COMMANDS) {
    if (!command.window) continue;
    for (const text of bindingsFor(command.id, overrides)) {
      const combo = parseCombo(text);
      if (combo) out.push({ command, combo });
    }
  }
  return out;
}

export function matchWindowCommand(
  e: KeyEventLike,
  table: readonly Compiled[],
): string | null {
  for (const entry of table) {
    if (eventMatches(entry.combo, e)) return entry.command.id;
  }
  return null;
}

/// What already uses `combo`, other than `exceptId`: a command's label or
/// a reserved shortcut's name. Null when it's free.
export function conflictFor(
  combo: string,
  exceptId: string,
  overrides: Overrides,
): string | null {
  const wanted = normalizeCombo(combo);
  if (!wanted) return null;
  if (RESERVED[wanted]) return RESERVED[wanted];
  for (const command of COMMANDS) {
    if (command.id === exceptId) continue;
    for (const text of bindingsFor(command.id, overrides)) {
      if (normalizeCombo(text) === wanted) return command.label;
    }
  }
  return null;
}

/// Command ids that share a combo with another command. An imported file
/// can contain these; the editor flags them.
export function conflictingIds(overrides: Overrides): Set<string> {
  const owners = new Map<string, string[]>();
  for (const command of COMMANDS) {
    for (const text of bindingsFor(command.id, overrides)) {
      const key = normalizeCombo(text);
      if (!key) continue;
      owners.set(key, [...(owners.get(key) ?? []), command.id]);
    }
  }
  const out = new Set<string>();
  for (const [combo, ids] of owners) {
    if (ids.length > 1 || RESERVED[combo]) for (const id of ids) out.add(id);
  }
  return out;
}

/// The accelerator for every menu item that carries a command, first
/// combo wins; null removes it. Sent whole so a reset reverts the menu.
export function menuAccelerators(
  overrides: Overrides,
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const command of COMMANDS) {
    if (!command.menuId) continue;
    const first = bindingsFor(command.id, overrides)
      .map(normalizeCombo)
      .find((c): c is string => c !== null);
    out[command.menuId] = first ?? null;
  }
  return out;
}

export const EXPORT_VERSION = 1;

export function exportOverrides(overrides: Overrides): string {
  const sorted: Record<string, readonly string[]> = {};
  for (const id of Object.keys(overrides).sort()) sorted[id] = overrides[id];
  return `${JSON.stringify({ version: EXPORT_VERSION, keybindings: sorted }, null, 2)}\n`;
}

export interface ImportResult {
  overrides: Record<string, string[]>;
  /// Entries that were left out, with the reason, to show the user.
  skipped: string[];
}

/// Read an exported profile. Unknown commands and combos that don't
/// parse are dropped and reported; everything else is kept as written.
export function importOverrides(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (typeof data !== "object" || data === null) {
    throw new Error("The file is not a keyboard shortcuts profile.");
  }
  const { version, keybindings } = data as {
    version?: unknown;
    keybindings?: unknown;
  };
  if (typeof version === "number" && version > EXPORT_VERSION) {
    throw new Error("The file comes from a newer version of Yryvu.");
  }
  if (typeof keybindings !== "object" || keybindings === null || Array.isArray(keybindings)) {
    throw new Error("The file is not a keyboard shortcuts profile.");
  }
  const overrides: Record<string, string[]> = {};
  const skipped: string[] = [];
  for (const [id, value] of Object.entries(keybindings as Record<string, unknown>)) {
    if (!findCommand(id)) {
      skipped.push(`${id}: unknown command`);
      continue;
    }
    if (!Array.isArray(value)) {
      skipped.push(`${id}: not a list of shortcuts`);
      continue;
    }
    const combos: string[] = [];
    for (const v of value) {
      const norm = typeof v === "string" ? normalizeCombo(v) : null;
      if (norm) combos.push(norm);
      else skipped.push(`${id}: ${String(v)} is not a shortcut`);
    }
    overrides[id] = combos;
  }
  return { overrides, skipped };
}
