// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Activity timeline (#23): everything that happened in the repository,
 * newest first — commits on any branch plus checkouts, pulls, fetches,
 * pushes, fast-forwards, rebases, resets and new branches from Git's
 * reflogs. Filter by author and kind, narrow the dates with the presets
 * or the scrub bar, or merge every open repository into one stream.
 * Clicking an entry with a commit shows it in the graph.
 */

import { createVirtualizer } from "@tanstack/solid-virtual";
import { createMemo, createResource, createSignal, For, type JSX, Show } from "solid-js";

import { getActivity } from "../../ipc/activity";
import { repoPath } from "../../state";
import {
  activityAuthors,
  activityCustomRange,
  activityKinds,
  activityPreset,
  activityScope,
  closeActivity,
  setActivityAuthors,
  setActivityCustomRange,
  setActivityKinds,
  setActivityPreset,
  setActivityScope,
  toggleInSet,
} from "../../state/activity";
import { selectWhenLoaded } from "../../state/deepLink";
import { switchToRepoTabIfItExists } from "../../tabs/ops";
import { tabs } from "../../tabs/state";
import { ActivityRowView, DayHeader } from "./Row";
import {
  ALL_KINDS,
  applyFilter,
  authorsOf,
  dayBuckets,
  itemIndexForDay,
  KIND_LABELS,
  mergeRows,
  PRESET_DAYS,
  rangeForColumns,
  rangeForPreset,
  type ActivityRow,
  type RangePreset,
  toRows,
  withDayHeaders,
} from "./model";
import { ScrubBar } from "./ScrubBar";

/// Most entries loaded per repository.
const PER_REPO_LIMIT = 5000;
const ROW_PX = 44;
const HEADER_PX = 30;

const PRESETS: readonly { id: Exclude<RangePreset, "custom">; label: string }[] = [
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "1y", label: "1 year" },
];

function shortDate(sec: number): string {
  return new Date(sec * 1000).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

interface Loaded {
  rows: ActivityRow[];
  truncated: string[];
  failed: string[];
}

export function ActivityPanel(): JSX.Element {
  let listRef: HTMLDivElement | undefined;
  const [nowTick, setNowTick] = createSignal(Math.floor(Date.now() / 1000));

  const range = createMemo(() => {
    const custom = activityCustomRange();
    const preset = activityPreset();
    if (preset === "custom" && custom) return custom;
    const days = preset === "custom" ? PRESET_DAYS["30d"] : PRESET_DAYS[preset];
    return rangeForPreset(days, nowTick());
  });

  const repos = createMemo(() => {
    if (activityScope() === "repo") {
      const p = repoPath();
      return p ? [p] : [];
    }
    const paths = tabs().flatMap((t) => (t.type === "REPO" ? [t.repoPath] : []));
    return [...new Set(paths)];
  });

  const [loaded, { refetch }] = createResource(
    () => ({ repos: repos(), ...range() }),
    async ({ repos: paths, since, until }): Promise<Loaded> => {
      const results = await Promise.allSettled(
        paths.map((p) => getActivity(p, since, until, PER_REPO_LIMIT)),
      );
      const lists: ActivityRow[][] = [];
      const truncated: string[] = [];
      const failed: string[] = [];
      results.forEach((r, i) => {
        if (r.status === "fulfilled") {
          lists.push(toRows(paths[i], r.value.entries));
          if (r.value.truncated) truncated.push(paths[i]);
        } else {
          failed.push(paths[i]);
        }
      });
      return { rows: mergeRows(lists), truncated, failed };
    },
  );

  const allRows = () => loaded()?.rows ?? [];
  const authors = createMemo(() => authorsOf(allRows()));
  const rows = createMemo(() =>
    applyFilter(allRows(), { authors: activityAuthors(), kinds: activityKinds() }),
  );
  const items = createMemo(() => withDayHeaders(rows()));
  const buckets = createMemo(() => dayBuckets(rows(), range().since, range().until));

  const virtualizer = createVirtualizer({
    get count() {
      return items().length;
    },
    getScrollElement: () => listRef ?? null,
    estimateSize: (i) => (items()[i]?.type === "day" ? HEADER_PX : ROW_PX),
    overscan: 10,
  });

  const jumpToDay = (day: string) => {
    const i = itemIndexForDay(items(), day);
    if (i >= 0) virtualizer.scrollToIndex(i, { align: "start" });
  };

  const pickPreset = (id: Exclude<RangePreset, "custom">) => {
    setActivityCustomRange(null);
    setActivityPreset(id);
    setNowTick(Math.floor(Date.now() / 1000));
  };

  const pickColumns = (a: number, b: number) => {
    setActivityCustomRange(rangeForColumns(range().since, a, b));
    setActivityPreset("custom");
  };

  const openEntry = async (row: ActivityRow) => {
    if (!row.sha) return;
    if (row.repoPath !== repoPath()) {
      const switched = await switchToRepoTabIfItExists(row.repoPath);
      if (!switched) return;
    }
    closeActivity();
    selectWhenLoaded(row.sha);
  };

  const refresh = () => {
    setNowTick(Math.floor(Date.now() / 1000));
    void refetch();
  };

  return (
    <div class="activity">
      <header class="activity__header">
        <span class="activity__title">Activity</span>
        <div class="activity__segmented" role="group" aria-label="Which repositories">
          <button
            type="button"
            aria-pressed={activityScope() === "repo"}
            onClick={() => setActivityScope("repo")}
          >
            This repository
          </button>
          <button
            type="button"
            aria-pressed={activityScope() === "workspace"}
            onClick={() => setActivityScope("workspace")}
          >
            All open repositories
          </button>
        </div>
        <div class="activity__segmented" role="group" aria-label="Date range">
          <For each={PRESETS}>
            {(p) => (
              <button
                type="button"
                aria-pressed={activityPreset() === p.id}
                onClick={() => pickPreset(p.id)}
              >
                {p.label}
              </button>
            )}
          </For>
          <Show when={activityPreset() === "custom"}>
            <button type="button" aria-pressed="true" onClick={() => pickPreset("30d")}>
              {shortDate(range().since)} – {shortDate(range().until)} ×
            </button>
          </Show>
        </div>
        <select
          class="activity__author"
          aria-label="Author"
          value={[...activityAuthors()][0] ?? ""}
          onChange={(e) => {
            const v = e.currentTarget.value;
            setActivityAuthors(v ? new Set([v]) : new Set<string>());
          }}
        >
          <option value="">Everyone</option>
          <For each={authors()}>{(a) => <option value={a}>{a}</option>}</For>
        </select>
        <span class="activity__spacer" />
        <button type="button" class="activity__icon-btn" onClick={refresh} title="Reload">
          ⟳
        </button>
        <button
          type="button"
          class="activity__icon-btn"
          aria-label="Close activity"
          title="Back to the graph"
          onClick={closeActivity}
        >
          ×
        </button>
      </header>

      <div class="activity__kinds" role="group" aria-label="What to show">
        <For each={ALL_KINDS}>
          {(k) => (
            <button
              type="button"
              class="activity__kind-chip"
              data-kind={k}
              aria-pressed={activityKinds().has(k)}
              onClick={() => setActivityKinds(toggleInSet(activityKinds(), k))}
            >
              {KIND_LABELS[k]}
            </button>
          )}
        </For>
        <Show when={activityKinds().size > 0}>
          <button type="button" class="activity__clear" onClick={() => setActivityKinds(new Set())}>
            Show all
          </button>
        </Show>
      </div>

      <ScrubBar
        since={range().since}
        counts={buckets()}
        onPickDay={jumpToDay}
        onPickRange={pickColumns}
      />

      <div class="activity__status">
        <Show when={loaded.loading}>Loading activity…</Show>
        <Show when={!loaded.loading && loaded()}>
          {rows().length} {rows().length === 1 ? "entry" : "entries"} from{" "}
          {shortDate(range().since)} to {shortDate(range().until)}
          <Show when={(loaded()?.truncated.length ?? 0) > 0}>
            {" "}· only the newest {PER_REPO_LIMIT} per repository; pick a shorter range to see
            the rest
          </Show>
          <Show when={(loaded()?.failed.length ?? 0) > 0}>
            {" "}· could not read {loaded()!.failed.join(", ")}
          </Show>
        </Show>
        <Show when={loaded.error}>Could not load activity: {String(loaded.error)}</Show>
      </div>

      <div class="activity__list" ref={listRef}>
        <Show when={!loaded.loading && rows().length === 0}>
          <div class="activity__empty">Nothing happened in this range.</div>
        </Show>
        <div class="activity__sizer" style={{ height: `${virtualizer.getTotalSize()}px` }}>
          <For each={virtualizer.getVirtualItems()}>
            {(v) => {
              const item = () => items()[v.index];
              return (
                <div
                  class="activity__item"
                  style={{ transform: `translateY(${v.start}px)`, height: `${v.size}px` }}
                >
                  {(() => {
                    const it = item();
                    if (it?.type !== "entry") return <DayHeader item={it} />;
                    return (
                      <ActivityRowView
                        row={it.row}
                        showRepo={activityScope() === "workspace"}
                        onOpen={() => void openEntry(it.row)}
                      />
                    );
                  })()}
                </div>
              );
            }}
          </For>
        </div>
      </div>
    </div>
  );
}
