// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/// Rebuild the native menu with these accelerators (#108). Menu item id
/// → combo, or null to remove it. `terminalFocus` frees the Ctrl keys
/// the shell needs while the embedded terminal has focus (#25).
export function setMenuAccelerators(
  accelerators: Record<string, string | null>,
  terminalFocus = false,
): Promise<void> {
  return invoke("set_menu_accelerators", { accelerators, terminalFocus });
}

export function exportKeybindings(path: string, contents: string): Promise<void> {
  return invoke("export_keybindings", { path, contents });
}

export function importKeybindings(path: string): Promise<string> {
  return invoke<string>("import_keybindings", { path });
}
