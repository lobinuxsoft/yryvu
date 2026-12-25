// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  batch,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  onCleanup,
  type Accessor,
} from "solid-js";

import {
  getHostingService,
  smartVisibleRefs,
  streamGraph,
  type GraphRow,
  type HostingService,
} from "../../ipc";
import {
  dirtyFileCount,
  graphNonce,
  hasConflicts,
  markAppActivity,
  repoState,
  setHiddenBySmartFilter,
  setPinnedSha,
  smartBranchesEnabled,
  workingTreeLoading,
} from "../../state";
import { pinnedBranch } from "../../state/pinned-branch";
import { buildEdgeStates } from "./edgeStates";
import { reuseRows } from "./reuseRows";

/// Initial walk depth. A large repo lays out these newest commits fast
/// instead of paying for the whole history up front; older commits load on
/// demand (see `loadMore`). Sized to comfortably fill a tall viewport with
/// headroom so the common case never needs a second fetch.
const DEFAULT_GRAPH_LIMIT = 1000;
/// How many more commits each `loadMore` pulls in.
const LOAD_MORE_STEP = 1000;

const NO_ROWS: GraphRow[] = [];

/** A finished walk of the history. */
interface Walk {
  rows: GraphRow[];
  /** The walk filled its cap, so older commits probably exist. */
  hasMore: boolean;
  /** Commit that owns the leftmost lane. */
  pinnedSha: string | undefined;
}

/** Everything the graph draws, taken at one moment. */
interface GraphSnapshot extends Walk {
  changedFiles: number;
  conflicts: boolean;
  /** Provider of the primary remote; drives avatar URL resolution. */
  hostingService: HostingService;
  /** Smart Branch Visibility allowlist, `null` while the toggle is off. */
  smartAllowed: string[] | null;
}

/**
 * Load what the commit graph draws and hand it over in one piece.
 *
 * Nothing is drawn from partial data: commits with their refs, uncommitted
 * changes, conflicts, hosting service and the smart-branches allowlist are
 * requested in parallel, and the result is published as a single snapshot
 * once none of them is pending.
 *
 *   - First load / repo switch: `loading` until the snapshot is complete.
 *   - Refresh (commit, fetch, pull, watcher, `loadMore`): the previous
 *     snapshot stays on screen until the next one is complete.
 *   - A part that fails counts as answered, so the graph never waits for
 *     ever; the caller shows the error.
 *
 * Pull-request icons and avatar images come from the network and are not
 * waited for.
 */
export function useGraphData(repoPath: Accessor<string>) {
  const [snapshot, setSnapshot] = createSignal<GraphSnapshot>();
  const [walk, setWalk] = createSignal<Walk>();
  const [walking, setWalking] = createSignal(true);
  const [error, setError] = createSignal<string | undefined>(undefined);
  /// Newest-first walk cap. Only ever grows (via `loadMore`); never reset on
  /// repo switch or refresh, so an expanded view survives a commit landing.
  const [limit, setLimit] = createSignal(DEFAULT_GRAPH_LIMIT);

  const [hosting] = createResource(repoPath, (path) =>
    getHostingService(path).catch((): HostingService => "unknown"),
  );

  // Smart Branch Visibility — port of GK's `SmartBranchesService`. The
  // backend computes the deterministic 5-ref allowlist; an empty one
  // (detached / unborn HEAD, or a failure) means the filter doesn't apply.
  // The key is a tuple so each `graphNonce` bump re-runs the resolver.
  const [smartAllowed] = createResource(
    () =>
      smartBranchesEnabled()
        ? ([repoPath(), graphNonce()] as [string, number])
        : null,
    ([path]) => smartVisibleRefs(path).catch((): string[] => []),
  );

  let walkedPath: string | undefined;
  createEffect(() => {
    const path = repoPath();
    void graphNonce();
    const lim = limit();
    // A pin change re-lays every lane, so it walks again like a refresh.
    const pin = pinnedBranch(path);

    batch(() => {
      if (path !== walkedPath) {
        // Another repo: its predecessor must not stay on screen.
        walkedPath = path;
        setWalk(undefined);
        setSnapshot(undefined);
      }
      setWalking(true);
      setError(undefined);
    });

    // The revwalk reads across `.git` — arm the suppression window so its
    // atime churn doesn't loop back through the watcher.
    markAppActivity();

    const buffer: GraphRow[] = [];
    let pinnedSha: string | undefined;
    const handle = streamGraph(path, (rows) => buffer.push(...rows), {
      limit: lim,
      pinnedRef: pin,
      onPinned: (sha) => {
        pinnedSha = sha ?? undefined;
      },
    });
    handle.promise
      .then(() => {
        // Re-arm after the reads complete so the trailing echo is covered.
        markAppActivity();
        batch(() => {
          setWalk((prev) => ({
            rows: reuseRows(prev?.rows ?? NO_ROWS, buffer),
            hasMore: buffer.length >= lim,
            pinnedSha,
          }));
          setWalking(false);
        });
      })
      .catch((e) =>
        batch(() => {
          setError(String(e));
          setWalking(false);
        }),
      );
    onCleanup(() => handle.stop());
  });

  const busy = () =>
    walking() ||
    workingTreeLoading() ||
    repoState.loading ||
    hosting.loading ||
    smartAllowed.loading;

  createEffect(() => {
    if (busy()) return;
    const current = walk();
    if (!current) return; // the walk failed and there is nothing older to keep
    const next: GraphSnapshot = {
      ...current,
      changedFiles: dirtyFileCount(),
      conflicts: hasConflicts(),
      hostingService: hosting() ?? "unknown",
      smartAllowed: smartBranchesEnabled() ? (smartAllowed() ?? null) : null,
    };
    batch(() => {
      setSnapshot(next);
      setPinnedSha(next.pinnedSha);
    });
  });

  const rows = createMemo(() => snapshot()?.rows ?? NO_ROWS);
  const edgeStates = createMemo(() => buildEdgeStates(rows()));
  const allowedRefs = createMemo(() => snapshot()?.smartAllowed ?? null);

  // RefPills hide with O(1) lookups, so keep the *complement* of the
  // allowlist against `rows()`.
  createEffect(() => {
    const allowed = allowedRefs();
    if (!allowed || allowed.length === 0) {
      setHiddenBySmartFilter(new Set());
      return;
    }
    const allowedKeys = new Set<string>();
    for (const fullName of allowed) {
      if (fullName.startsWith("refs/heads/")) {
        const short = fullName.slice("refs/heads/".length);
        // Backend doesn't know whether a ref is the active HEAD or a plain
        // branch in chajá's RefTag taxonomy — accept either kind.
        allowedKeys.add(`Head/${short}`);
        allowedKeys.add(`Branch/${short}`);
      } else if (fullName.startsWith("refs/remotes/")) {
        const short = fullName.slice("refs/remotes/".length);
        allowedKeys.add(`RemoteBranch/${short}`);
      }
    }
    const hidden = new Set<string>();
    for (const row of rows()) {
      for (const ref of row.refs) {
        // Tags pass through Smart Branch Visibility — GK's `includeRef`
        // emits only branches and remotes, so tags are never in `allowed`,
        // but Smart Branches is not meant to hide them either.
        if (ref.kind === "Tag") continue;
        const key = `${ref.kind}/${ref.name}`;
        if (!allowedKeys.has(key)) hidden.add(key);
      }
    }
    setHiddenBySmartFilter(hidden);
  });

  const hasMore = () => snapshot()?.hasMore ?? false;
  /// Pull in the next page of older commits. No-op while anything is
  /// loading or when the last walk didn't fill the cap.
  const loadMore = () => {
    if (busy() || !hasMore()) return;
    setLimit((l) => l + LOAD_MORE_STEP);
  };

  return {
    rows,
    edgeStates,
    changedFiles: createMemo(() => snapshot()?.changedFiles ?? 0),
    hasConflicts: createMemo(() => snapshot()?.conflicts ?? false),
    hostingService: createMemo(
      (): HostingService => snapshot()?.hostingService ?? "unknown",
    ),
    /** Nothing to draw yet: the first snapshot is not complete. */
    loading: () => !snapshot() && !error(),
    /** Something is being fetched; the graph may already be on screen. */
    busy,
    hasMore,
    loadMore,
    error,
  };
}
