// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Every shortcut the shortcuts editor (#108) lists, with its default.
 *
 * A command reaches the app one of two ways:
 * - `menuId`: through the native menu's accelerator. WebKitGTK keeps some
 *   combos (Ctrl+T, Ctrl+W) from the page, and a menu accelerator sees
 *   them first, so those commands must live there.
 * - `window`: through the window keydown listener (`globalKeydown.ts`).
 *
 * A few commands have both, as before this editor existed: the menu item
 * shows the combo and the keydown listener runs it.
 *
 * Defaults use `CmdOrCtrl`, which is Cmd on macOS and Ctrl on Linux and
 * Windows, so one table serves every platform. The menu items that are
 * still disabled (Clone, Init, Preferences) keep their fixed shortcuts
 * and are listed in `RESERVED` instead.
 */

export type CommandCategory = "General" | "Edit" | "View" | "Tabs";

export interface CommandDef {
  id: string;
  label: string;
  category: CommandCategory;
  defaults: readonly string[];
  /// Native menu item that carries the shortcut.
  menuId?: string;
  /// Handled by the window keydown listener.
  window: boolean;
}

const tabSelect: CommandDef[] = Array.from({ length: 9 }, (_, i) => ({
  id: `tabs.select${i + 1}`,
  label: `Go to tab ${i + 1}`,
  category: "Tabs" as const,
  defaults: [`CmdOrCtrl+${i + 1}`],
  window: true,
}));

export const COMMANDS: readonly CommandDef[] = [
  {
    id: "commandPalette.open",
    label: "Open command palette",
    category: "General",
    defaults: ["CmdOrCtrl+P"],
    menuId: "help_command_palette",
    window: true,
  },
  {
    id: "repo.open",
    label: "Open repository",
    category: "General",
    defaults: ["CmdOrCtrl+O"],
    menuId: "file_open_repo",
    window: false,
  },
  {
    id: "keybindings.open",
    label: "Keyboard shortcuts",
    category: "General",
    defaults: ["CmdOrCtrl+Slash"],
    menuId: "help_shortcuts",
    window: false,
  },
  {
    id: "edit.undo",
    label: "Undo",
    category: "Edit",
    defaults: ["CmdOrCtrl+Z"],
    window: true,
  },
  {
    id: "edit.redo",
    label: "Redo",
    category: "Edit",
    defaults: ["CmdOrCtrl+Shift+Z", "CmdOrCtrl+Y"],
    window: true,
  },
  {
    id: "view.toggleLeftPanel",
    label: "Show or hide the left panel",
    category: "View",
    defaults: ["CmdOrCtrl+J"],
    menuId: "view_toggle_left",
    window: false,
  },
  {
    id: "view.toggleDetailPanel",
    label: "Show or hide the commit details panel",
    category: "View",
    defaults: ["CmdOrCtrl+K"],
    menuId: "view_toggle_right",
    window: true,
  },
  {
    id: "view.toggleTerminal",
    label: "Show or hide the terminal panel",
    category: "View",
    defaults: ["CmdOrCtrl+Backquote"],
    menuId: "view_toggle_terminal",
    window: false,
  },
  {
    id: "view.activity",
    label: "Activity timeline",
    category: "View",
    defaults: ["CmdOrCtrl+Shift+A"],
    menuId: "view_activity",
    window: false,
  },
  {
    id: "tabs.new",
    label: "New tab",
    category: "Tabs",
    defaults: ["CmdOrCtrl+T"],
    menuId: "file_new_tab",
    window: false,
  },
  {
    id: "tabs.close",
    label: "Close tab",
    category: "Tabs",
    defaults: ["CmdOrCtrl+W"],
    menuId: "file_close_tab",
    window: false,
  },
  {
    id: "tabs.reopenClosed",
    label: "Reopen closed tab",
    category: "Tabs",
    defaults: ["CmdOrCtrl+Shift+T"],
    window: true,
  },
  {
    id: "tabs.next",
    label: "Next tab",
    category: "Tabs",
    defaults: ["CmdOrCtrl+Tab"],
    window: true,
  },
  {
    id: "tabs.previous",
    label: "Previous tab",
    category: "Tabs",
    defaults: ["CmdOrCtrl+Shift+Tab"],
    window: true,
  },
  ...tabSelect,
];

export const CATEGORIES: readonly CommandCategory[] = [
  "General",
  "Edit",
  "View",
  "Tabs",
];

/// Combos the editor won't hand out: the system's own editing shortcuts
/// and menu items that keep a fixed shortcut.
export const RESERVED: Readonly<Record<string, string>> = {
  "CmdOrCtrl+X": "Cut",
  "CmdOrCtrl+C": "Copy",
  "CmdOrCtrl+V": "Paste",
  "CmdOrCtrl+A": "Select all",
  "CmdOrCtrl+Q": "Quit",
  "CmdOrCtrl+N": "Clone repository",
  "CmdOrCtrl+I": "Init repository",
  "CmdOrCtrl+Comma": "Preferences",
};

const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));

export function findCommand(id: string): CommandDef | undefined {
  return BY_ID.get(id);
}
