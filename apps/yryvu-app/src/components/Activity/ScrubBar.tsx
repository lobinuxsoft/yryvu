// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal, For, type JSX } from "solid-js";

import { addDays, columnAt, dayKey } from "./model";

interface ScrubBarProps {
  since: number;
  counts: readonly number[];
  /// Click on one day.
  onPickDay: (day: string) => void;
  /// Drag across several days.
  onPickRange: (fromColumn: number, toColumn: number) => void;
}

/**
 * Activity per day across the range (#23). Click a day to jump to it in
 * the list; drag across days to narrow the range to them.
 */
export function ScrubBar(props: ScrubBarProps): JSX.Element {
  let barEl: HTMLDivElement | undefined;
  const [drag, setDrag] = createSignal<{ from: number; to: number } | null>(null);

  const max = () => Math.max(1, ...props.counts);
  const columnFor = (e: PointerEvent) => {
    const rect = barEl?.getBoundingClientRect();
    if (!rect) return 0;
    return columnAt(e.clientX - rect.left, rect.width, props.counts.length);
  };
  const inDrag = (i: number) => {
    const d = drag();
    if (!d) return false;
    return i >= Math.min(d.from, d.to) && i <= Math.max(d.from, d.to);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const i = columnFor(e);
    setDrag({ from: i, to: i });
    barEl?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag();
    if (d) setDrag({ from: d.from, to: columnFor(e) });
  };
  const onUp = () => {
    const d = drag();
    setDrag(null);
    if (!d) return;
    if (d.from === d.to) props.onPickDay(dayKey(addDays(props.since, d.from)));
    else props.onPickRange(d.from, d.to);
  };

  return (
    <div
      class="activity-scrub"
      ref={barEl}
      role="presentation"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => setDrag(null)}
      title="Click a day to jump to it. Drag across days to show only those."
    >
      <For each={props.counts}>
        {(count, i) => (
          <div
            class="activity-scrub__day"
            classList={{ "activity-scrub__day--selected": inDrag(i()) }}
          >
            <div
              class="activity-scrub__fill"
              style={{ height: count === 0 ? "0" : `${Math.max(8, (count / max()) * 100)}%` }}
            />
          </div>
        )}
      </For>
    </div>
  );
}
