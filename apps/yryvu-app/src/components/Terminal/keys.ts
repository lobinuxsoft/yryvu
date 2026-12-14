// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Keyboard rules for the embedded terminal (#25). Shells need plain
 * Ctrl+C, so copy and paste follow each platform's terminal habit:
 *
 * - macOS: Cmd+C / Cmd+V go through the Edit menu like any text box.
 * - Linux: Ctrl+Shift+C / Ctrl+Shift+V; Ctrl+V also pastes.
 * - Windows: Ctrl+C copies when text is selected and interrupts
 *   otherwise, as in Windows Terminal; Ctrl+V and Ctrl+Shift+V paste.
 */

export type Platform = "mac" | "windows" | "linux";

/// - `shell`: xterm turns the key into input for the shell.
/// - `native`: xterm leaves it alone so the browser or menu handles it
///   (a native paste lands in xterm's own paste handler).
/// - `copy` / `paste`: the panel does it through the clipboard API.
export type KeyAction = "shell" | "native" | "copy" | "paste";

export interface KeyLike {
  type: string;
  key: string;
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

export function detectPlatform(userAgent: string): Platform {
  if (/Mac|iPhone|iPad/i.test(userAgent)) return "mac";
  if (/Windows/i.test(userAgent)) return "windows";
  return "linux";
}

export function terminalKeyAction(
  e: KeyLike,
  platform: Platform,
  hasSelection: boolean,
): KeyAction {
  if (e.type !== "keydown") return "shell";
  const letter = e.key.toLowerCase();

  // The panel toggle (Ctrl+` / Cmd+`) belongs to the app.
  if ((e.ctrlKey || e.metaKey) && e.code === "Backquote") return "native";

  if (platform === "mac") {
    // Cmd shortcuts are the app's (Edit menu copy/paste, menu items).
    return e.metaKey ? "native" : "shell";
  }

  if (!e.ctrlKey || e.altKey || e.metaKey) return "shell";

  if (e.shiftKey && letter === "c") return "copy";
  if (e.shiftKey && letter === "v") return "paste";
  if (!e.shiftKey && letter === "v") return "native";
  if (platform === "windows" && !e.shiftKey && letter === "c" && hasSelection) {
    return "copy";
  }
  return "shell";
}
