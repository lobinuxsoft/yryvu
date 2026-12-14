// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ConflictCheck } from "../../ipc/conflictCheck";

/// Branch patterns typed as "main, release/*" or one per line.
export function parseBranchList(raw: string): string[] {
  const seen = new Set<string>();
  for (const part of raw.split(/[,\n]/)) {
    const name = part.trim();
    if (name) seen.add(name);
  }
  return [...seen];
}

export function formatBranchList(list: readonly string[]): string {
  return list.join(", ");
}

/// Status bar text, or `null` when there is nothing to warn about.
export function conflictSummary(check: ConflictCheck | null | undefined): string | null {
  if (!check || check.paths.length === 0) return null;
  const n = check.paths.length;
  return n === 1
    ? `1 file conflicts with ${check.target}`
    : `${n} files conflict with ${check.target}`;
}

/// The files, for the tooltip and the toast. Long lists are cut.
export function conflictFileList(check: ConflictCheck, max = 10): string {
  const shown = check.paths.slice(0, max);
  const rest = check.paths.length - shown.length;
  return rest > 0 ? [...shown, `and ${rest} more`].join("\n") : shown.join("\n");
}
