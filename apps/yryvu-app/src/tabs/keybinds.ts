// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Tab keyboard shortcut intents and their dispatcher. Which combo maps to
 * which intent lives in the shortcuts table (`keybindings/commands.ts`,
 * #108), so the user can change it.
 *
 * Defaults inferred from cross-app convention (audit doc 05). The only
 * keybind hardcoded in the GK bundle is Cmd+Shift+T (bundle:283046,
 * `CommandOrControl+Shift+T` accelerator on the reopen-closed-tab
 * context-menu entry). Everything else inferred from VS Code / browser
 * convention.
 */

export type TabKeybind =
  | { op: "selectNextTab" }
  | { op: "selectPreviousTab" }
  | { op: "selectTabIndex"; index: number }
  | { op: "reopenMostRecentlyClosedTab" };

/// Dispatch the matched intent. Static-imports ops — an earlier draft used
/// `await import("./ops")` to keep the matcher tree-shakeable from tests,
/// but the async fence introduced a measurable latency between Cmd+T and
/// the new pill landing (the import promise resolves on a microtask after
/// preventDefault runs). The matcher is already pure; the dispatcher
/// pulls in ops directly.
import * as ops from "./ops";

export function runTabKeybind(intent: TabKeybind): Promise<void> {
  switch (intent.op) {
    case "selectNextTab":
      return ops.selectNextTab();
    case "selectPreviousTab":
      return ops.selectPreviousTab();
    case "selectTabIndex":
      return ops.selectTabIndex(intent.index);
    case "reopenMostRecentlyClosedTab":
      return ops.reopenMostRecentlyClosedTab();
  }
}
