// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal } from "solid-js";

import { STORAGE_PREFIX } from "./storage";

/// Branch pinned to the leftmost graph lane, per repo (#233). Stores the
/// full ref name (`refs/heads/x` or `refs/remotes/origin/x`) so a local
/// and a remote branch with the same short name never collide. One pin
/// per repo: pinning another branch replaces the previous one. The
/// backend falls back to HEAD when the stored ref no longer resolves
/// (deleted or renamed branch), so a stale entry is harmless.
const PINNED_BRANCH_KEY = `${STORAGE_PREFIX}pinnedBranch`;

type PinnedByRepo = Record<string, string>;

function loadPinnedByRepo(): PinnedByRepo {
  const raw = localStorage.getItem(PINNED_BRANCH_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
      return {};
    const result: PinnedByRepo = {};
    for (const [repo, ref] of Object.entries(parsed)) {
      if (typeof ref === "string" && ref.length > 0) result[repo] = ref;
    }
    return result;
  } catch {
    return {};
  }
}

const [pinnedByRepo, setPinnedByRepo] =
  createSignal<PinnedByRepo>(loadPinnedByRepo());

/// Full ref name pinned in `repo`, or `undefined` when the graph follows
/// HEAD (the default).
export function pinnedBranch(repo: string | undefined): string | undefined {
  if (!repo) return undefined;
  return pinnedByRepo()[repo];
}

/// Pin `fullName` in `repo`, or clear the pin when `fullName` is null.
export function setPinnedBranch(repo: string, fullName: string | null): void {
  const all = { ...pinnedByRepo() };
  if (fullName) all[repo] = fullName;
  else delete all[repo];
  localStorage.setItem(PINNED_BRANCH_KEY, JSON.stringify(all));
  setPinnedByRepo(all);
}
