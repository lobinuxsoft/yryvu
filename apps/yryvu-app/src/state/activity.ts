// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Activity timeline (#23) view state. The view replaces the graph in the
 * main area, like file history does; filters live here so they survive
 * switching back to the graph and in again.
 */

import { createSignal } from "solid-js";

import type { ActivityKind } from "../ipc/activity";
import type { RangePreset } from "../components/Activity/model";
import { mainView, setMainView } from "./diff";

export type ActivityScope = "repo" | "workspace";

export const [activityScope, setActivityScope] = createSignal<ActivityScope>("repo");
export const [activityPreset, setActivityPreset] = createSignal<RangePreset>("30d");
/// Only used while the preset is "custom" (unix seconds).
export const [activityCustomRange, setActivityCustomRange] = createSignal<{
  since: number;
  until: number;
} | null>(null);
export const [activityAuthors, setActivityAuthors] = createSignal<ReadonlySet<string>>(new Set());
export const [activityKinds, setActivityKinds] = createSignal<ReadonlySet<ActivityKind>>(new Set());

export function openActivity(): void {
  setMainView("activity");
}

export function closeActivity(): void {
  if (mainView() === "activity") setMainView("graph");
}

export function toggleActivity(): void {
  if (mainView() === "activity") closeActivity();
  else openActivity();
}

export function toggleInSet<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}
