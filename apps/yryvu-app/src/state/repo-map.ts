// SPDX-License-Identifier: AGPL-3.0-or-later

import { STORAGE_PREFIX } from "./storage";

/// Every repo path opened in this app, so a `yryvu://repolink` can
/// resolve repos from earlier sessions and not only the ten recent ones
/// (#520). GK keys its map by remote URL + root commit; here the backend
/// checks both against these paths at resolve time, so a path list is
/// enough and never goes stale when a remote changes. Paths that no
/// longer exist are pruned when a resolve reports them gone.
const REPO_MAP_KEY = `${STORAGE_PREFIX}repoMap`;

/// Upper bound so a long-lived install can't grow the list forever.
const MAX_REPOS = 500;

function load(): string[] {
  const raw = localStorage.getItem(REPO_MAP_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((p): p is string => typeof p === "string" && p !== "")
      : [];
  } catch {
    return [];
  }
}

function save(paths: string[]): void {
  localStorage.setItem(REPO_MAP_KEY, JSON.stringify(paths));
}

/// Known repo paths, most recently opened first.
export function knownRepos(): string[] {
  return load();
}

/// Record that `path` was opened.
export function rememberRepo(path: string): void {
  if (!path) return;
  save([path, ...load().filter((p) => p !== path)].slice(0, MAX_REPOS));
}

/// Drop paths that no longer exist.
export function forgetRepos(paths: string[]): void {
  if (paths.length === 0) return;
  const drop = new Set(paths);
  save(load().filter((p) => !drop.has(p)));
}
