// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Key combos for the shortcuts editor (#108). One string format serves
 * the window keydown matcher, the native menu and the saved preferences:
 * Tauri's accelerator syntax, e.g. `CmdOrCtrl+Shift+T`.
 *
 * `CmdOrCtrl` is the platform's main modifier: Cmd on macOS, Ctrl
 * elsewhere. When matching a keydown it accepts either key, as the shell
 * always has, so a combo saved on one platform works on another.
 *
 * Pure: no DOM, so it runs in the node test environment.
 */

export interface Combo {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  /// Canonical key name: `A`–`Z`, `0`–`9`, `F1`–`F24`, or a name from
  /// `NAMED_KEYS`.
  key: string;
}

/// Non-letter keys, by `KeyboardEvent.code`, with the name the menu's
/// accelerator parser accepts.
const CODE_TO_KEY: Record<string, string> = {
  Backquote: "Backquote",
  Backslash: "Backslash",
  BracketLeft: "BracketLeft",
  BracketRight: "BracketRight",
  Comma: "Comma",
  Equal: "Equal",
  Minus: "Minus",
  Period: "Period",
  Quote: "Quote",
  Semicolon: "Semicolon",
  Slash: "Slash",
  Backspace: "Backspace",
  Delete: "Delete",
  End: "End",
  Enter: "Enter",
  Escape: "Escape",
  Home: "Home",
  Insert: "Insert",
  PageDown: "PageDown",
  PageUp: "PageUp",
  Space: "Space",
  Tab: "Tab",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};

/// `KeyboardEvent.key` values for the same keys, for events that carry
/// no `code` (synthetic events, some IMEs).
const EVENT_KEY_TO_KEY: Record<string, string> = {
  "`": "Backquote",
  "\\": "Backslash",
  "[": "BracketLeft",
  "]": "BracketRight",
  ",": "Comma",
  "=": "Equal",
  "-": "Minus",
  ".": "Period",
  "'": "Quote",
  ";": "Semicolon",
  "/": "Slash",
  " ": "Space",
  Backspace: "Backspace",
  Delete: "Delete",
  End: "End",
  Enter: "Enter",
  Escape: "Escape",
  Home: "Home",
  Insert: "Insert",
  PageDown: "PageDown",
  PageUp: "PageUp",
  Tab: "Tab",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};

const NAMED_KEYS = new Set(Object.values(CODE_TO_KEY));

/// Spellings accepted when reading a saved combo, mapped to the
/// canonical name.
const KEY_ALIASES: Record<string, string> = {
  "`": "Backquote",
  "/": "Slash",
  ",": "Comma",
  ".": "Period",
  ";": "Semicolon",
  "'": "Quote",
  "-": "Minus",
  "=": "Equal",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Esc: "Escape",
};

function canonicalKey(raw: string): string | null {
  const alias = KEY_ALIASES[raw];
  if (alias) return alias;
  if (/^[a-zA-Z]$/.test(raw)) return raw.toUpperCase();
  if (/^[0-9]$/.test(raw)) return raw;
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(raw)) return raw.toUpperCase();
  for (const name of NAMED_KEYS) {
    if (name.toLowerCase() === raw.toLowerCase()) return name;
  }
  return null;
}

export function isFunctionKey(key: string): boolean {
  return /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
}

/// Parse a saved combo. Returns null for anything the menu could not
/// take either, so a bad value never reaches it.
export function parseCombo(text: string): Combo | null {
  const parts = text.split("+").map((p) => p.trim());
  // "CmdOrCtrl++" would mean the plus key; not offered, so not parsed.
  if (parts.some((p) => p === "")) return null;
  const rawKey = parts.pop();
  if (!rawKey) return null;
  const combo: Combo = { mod: false, alt: false, shift: false, key: "" };
  for (const p of parts) {
    switch (p.toLowerCase()) {
      case "cmdorctrl":
      case "commandorcontrol":
      case "ctrl":
      case "control":
      case "cmd":
      case "command":
        if (combo.mod) return null;
        combo.mod = true;
        break;
      case "alt":
      case "option":
        if (combo.alt) return null;
        combo.alt = true;
        break;
      case "shift":
        if (combo.shift) return null;
        combo.shift = true;
        break;
      default:
        return null;
    }
  }
  const key = canonicalKey(rawKey);
  if (!key) return null;
  combo.key = key;
  return combo;
}

export function formatCombo(c: Combo): string {
  const parts: string[] = [];
  if (c.mod) parts.push("CmdOrCtrl");
  if (c.alt) parts.push("Alt");
  if (c.shift) parts.push("Shift");
  parts.push(c.key);
  return parts.join("+");
}

/// The canonical spelling of a saved combo, or null when it doesn't
/// parse. Two combos are the same shortcut exactly when these match.
export function normalizeCombo(text: string): string | null {
  const c = parseCombo(text);
  return c ? formatCombo(c) : null;
}

export interface KeyEventLike {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey?: boolean;
  shiftKey: boolean;
}

/// The key a keydown pressed, in canonical form, or null for a bare
/// modifier or a key the editor doesn't offer.
///
/// Letters come from `key`, so Ctrl+Z follows the keyboard layout the
/// way the menu's accelerators do. Everything else comes from `code`,
/// so Shift+1 is still `1` and Shift+/ is still `Slash`.
export function eventKey(e: KeyEventLike): string | null {
  if (/^[a-zA-Z]$/.test(e.key)) return e.key.toUpperCase();
  const code = e.code ?? "";
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (digit) return digit[1];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  if (CODE_TO_KEY[code]) return CODE_TO_KEY[code];
  if (/^[0-9]$/.test(e.key)) return e.key;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) return e.key;
  return EVENT_KEY_TO_KEY[e.key] ?? null;
}

export function comboFromEvent(e: KeyEventLike): Combo | null {
  const key = eventKey(e);
  if (!key) return null;
  return {
    mod: e.metaKey || e.ctrlKey,
    alt: e.altKey ?? false,
    shift: e.shiftKey,
    key,
  };
}

export function eventMatches(c: Combo, e: KeyEventLike): boolean {
  return (
    c.mod === (e.metaKey || e.ctrlKey) &&
    c.alt === (e.altKey ?? false) &&
    c.shift === e.shiftKey &&
    c.key === eventKey(e)
  );
}

/// A shortcut needs a modifier, or a function key, so it can't fire
/// while someone is typing in the graph or a list.
export function isUsableCombo(c: Combo): boolean {
  return c.mod || c.alt || isFunctionKey(c.key);
}

const DISPLAY_KEY: Record<string, string> = {
  Backquote: "`",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Equal: "=",
  Minus: "-",
  Period: ".",
  Quote: "'",
  Semicolon: ";",
  Slash: "/",
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
};

/// How a combo reads on screen: `Ctrl+Shift+T` on Linux and Windows,
/// `⌘⇧T` on macOS.
export function displayCombo(text: string, mac: boolean): string {
  const c = parseCombo(text);
  if (!c) return text;
  const key = DISPLAY_KEY[c.key] ?? c.key;
  if (mac) {
    return `${c.alt ? "⌥" : ""}${c.shift ? "⇧" : ""}${c.mod ? "⌘" : ""}${key}`;
  }
  const parts: string[] = [];
  if (c.mod) parts.push("Ctrl");
  if (c.alt) parts.push("Alt");
  if (c.shift) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}
