// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, Show, type Accessor, type JSX } from "solid-js";
import type { VirtualItem } from "@tanstack/solid-virtual";

import type { GraphRow } from "../../ipc";

interface VirtualRowsProps {
  /** Virtual slots in view — `virtualizer.getVirtualItems()`. */
  items: VirtualItem[];
  /** The full display list the slots index into. */
  rows: Accessor<GraphRow[]>;
  children: (row: GraphRow, item: VirtualItem) => JSX.Element;
}

/**
 * Renders the visible slice of `rows`, one child per virtual slot.
 *
 * The virtualizer reconciles its items by index, so slot 0 stays the same
 * object when the list behind it shifts, and `<For>` does not run its
 * callback again for it. Reading `rows()[item.index]` in that callback
 * froze each slot on the commit it first showed: when the working-tree
 * status arrived after the graph was drawn, the WIP row was prepended to
 * the list but slot 0 kept painting the newest commit. The keyed `<Show>`
 * re-renders a slot whenever a different row lands on it.
 */
export function VirtualRows(props: VirtualRowsProps) {
  return (
    <For each={props.items}>
      {(item) => (
        <Show when={props.rows()[item.index]} keyed>
          {(row) => props.children(row, item)}
        </Show>
      )}
    </For>
  );
}
