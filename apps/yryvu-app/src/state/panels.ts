// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal } from "solid-js";

import { persistedBool } from "./storage";

export const [showLeftPanel, setShowLeftPanel] = persistedBool("showLeftPanel", true);
/// Right-panel open state migrated to `preferences.json` under
/// `layout.detailPanel.open` (issue #134, PR1). Use
/// `detailPanelOpen()` / `toggleDetailPanelOpen()` from
/// `state/detail-panel-layout.ts` instead. The legacy
/// `yryvu.showRightPanel` localStorage key is consumed once during
/// `AppShell` boot for migration, then removed.
export const [showTerminalPanel, setShowTerminalPanel] = persistedBool(
  "showTerminalPanel",
  false,
);

/// Collapse state for the Unstaged / Staged sections in the commit panel.
/// Persisted globally (not per-repo) — GK persists per-repo but the extra
/// bookkeeping is overkill until users ask for it.
export const [unstagedFilesCollapsed, setUnstagedFilesCollapsed] = persistedBool(
  "unstagedFilesCollapsed",
  false,
);
export const [stagedFilesCollapsed, setStagedFilesCollapsed] = persistedBool(
  "stagedFilesCollapsed",
  false,
);

/// `Commit Options` collapsible (skip hooks / GPG sign) below the message
/// box. Matches GK's `getPendingCommitOptionsExpanded`.
export const [pendingCommitOptionsExpanded, setPendingCommitOptionsExpanded] =
  persistedBool("pendingCommitOptionsExpanded", false);

/// "Skip Git hooks" for the next commit (pre-commit and commit-msg,
/// like `git commit --no-verify`). Starts from Preferences > Commit >
/// Skip Git hooks and goes back to it after each commit, so a one-off
/// skip never sticks.
export const [skipHooksEnabled, setSkipHooksEnabled] = createSignal(false);
