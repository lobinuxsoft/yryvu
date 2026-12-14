// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Runs the window-handled commands from `commands.ts` (#108). Commands
 * that live only in the native menu arrive through `menuListeners.ts`.
 */

import { openCommandPalette } from "../components/CommandPalette/state";
import { toggleDetailPanelOpen } from "../state/detail-panel-layout";
import { runTabKeybind } from "../tabs/keybinds";
import { runRedo, runUndo } from "../undoOps";

export function runWindowCommand(id: string, repeat: boolean): void {
  switch (id) {
    case "commandPalette.open":
      openCommandPalette();
      return;
    case "view.toggleDetailPanel":
      toggleDetailPanelOpen();
      return;
    // Holding the combo must not fire a burst of overlapping undos: each
    // is a fresh deliberate keypress or nothing (#472).
    case "edit.undo":
      if (!repeat) void runUndo();
      return;
    case "edit.redo":
      if (!repeat) void runRedo();
      return;
    case "tabs.next":
      void runTabKeybind({ op: "selectNextTab" });
      return;
    case "tabs.previous":
      void runTabKeybind({ op: "selectPreviousTab" });
      return;
    case "tabs.reopenClosed":
      void runTabKeybind({ op: "reopenMostRecentlyClosedTab" });
      return;
  }
  const tab = /^tabs\.select([1-9])$/.exec(id);
  if (tab) void runTabKeybind({ op: "selectTabIndex", index: Number(tab[1]) - 1 });
}
