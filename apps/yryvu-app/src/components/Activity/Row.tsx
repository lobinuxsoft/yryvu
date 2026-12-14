// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, type JSX, Show } from "solid-js";

import { KIND_LABELS, type ActivityRow, type ListItem } from "./model";

function timeOf(sec: number): string {
  return new Date(sec * 1000).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dayLabel(sec: number): string {
  return new Date(sec * 1000).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function DayHeader(props: { item: ListItem | undefined }): JSX.Element {
  return (
    <Show when={props.item?.type === "day" ? props.item : undefined}>
      {(day) => (
        <div class="activity-day">
          <span>{dayLabel(day().time)}</span>
          <span class="activity-day__count">{day().count}</span>
        </div>
      )}
    </Show>
  );
}

export function ActivityRowView(props: {
  row: ActivityRow;
  showRepo: boolean;
  onOpen: () => void;
}): JSX.Element {
  const clickable = () => props.row.sha !== null;
  return (
    <button
      type="button"
      class="activity-row"
      disabled={!clickable()}
      title={clickable() ? "Show in the graph" : undefined}
      onClick={() => props.onOpen()}
    >
      <span class="activity-row__time">{timeOf(props.row.time)}</span>
      <span class="activity-row__kind" data-kind={props.row.kind}>
        {KIND_LABELS[props.row.kind]}
      </span>
      <span class="activity-row__main">
        <span class="activity-row__summary">{props.row.summary}</span>
        <For each={props.row.refs}>{(r) => <span class="activity-row__ref">{r}</span>}</For>
      </span>
      <Show when={props.showRepo}>
        <span class="activity-row__repo">{props.row.repoName}</span>
      </Show>
      <span class="activity-row__author">{props.row.authorName}</span>
      <Show when={props.row.sha}>
        {(sha) => <code class="activity-row__sha">{sha().slice(0, 7)}</code>}
      </Show>
    </button>
  );
}
