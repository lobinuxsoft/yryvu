// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal } from "solid-js";

import { STORAGE_PREFIX } from "./storage";

/// Inline blame on/off, per repo (#24). Stored as the list of repo paths
/// that have it on, so the default (off) costs nothing and a repo that
/// was removed leaves only a stale path behind.
const INLINE_BLAME_KEY = `${STORAGE_PREFIX}inlineBlame`;

function loadRepos(): string[] {
  const raw = localStorage.getItem(INLINE_BLAME_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is string => typeof p === "string" && p.length > 0);
  } catch {
    return [];
  }
}

const [reposOn, setReposOn] = createSignal<string[]>(loadRepos());

/// Whether inline blame is on in `repo`.
export function inlineBlameOn(repo: string | undefined): boolean {
  if (!repo) return false;
  return reposOn().includes(repo);
}

/// Turn inline blame on or off in `repo`.
export function setInlineBlameOn(repo: string, on: boolean): void {
  const rest = reposOn().filter((p) => p !== repo);
  const next = on ? [...rest, repo] : rest;
  localStorage.setItem(INLINE_BLAME_KEY, JSON.stringify(next));
  setReposOn(next);
}
