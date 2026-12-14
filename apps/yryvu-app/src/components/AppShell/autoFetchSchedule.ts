// SPDX-License-Identifier: AGPL-3.0-or-later

/** Shortest and longest gap between background fetches, in seconds. */
export const AUTO_FETCH_MIN_SECS = 60;
export const AUTO_FETCH_MAX_SECS = 3600;

/**
 * Milliseconds between background fetches, or `null` when auto-fetch is
 * off or there's no repository open. Out-of-range intervals (an old or
 * hand-edited preferences file) are clamped instead of fetching in a
 * tight loop.
 */
export function autoFetchDelayMs(
  general: { autoFetchEnabled?: boolean; autoFetchIntervalSecs?: number } | undefined,
  repoOpen: boolean,
): number | null {
  if (!repoOpen || !general || general.autoFetchEnabled === false) return null;
  const raw = Number(general.autoFetchIntervalSecs);
  const secs = Number.isFinite(raw) && raw > 0 ? raw : 600;
  const clamped = Math.min(Math.max(secs, AUTO_FETCH_MIN_SECS), AUTO_FETCH_MAX_SECS);
  return clamped * 1000;
}

/** Minutes shown in Preferences for a stored interval in seconds. */
export function intervalMinutes(secs: number | undefined): number {
  const ms = autoFetchDelayMs({ autoFetchEnabled: true, autoFetchIntervalSecs: secs }, true);
  return Math.round((ms ?? 600_000) / 60_000);
}
