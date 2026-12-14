// SPDX-License-Identifier: AGPL-3.0-or-later

/** The backend's error when Preferences > Tools has no terminal set
 *  (`TerminalSpawnError::NotConfigured`). */
export function isNotConfigured(err: unknown): boolean {
  return String(err).includes("external terminal path is not configured");
}
