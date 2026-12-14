// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Header strip above the commit graph: column labels, resize handles
 * between them, and the column-settings ⚙ button (1:1 with GK's column
 * header chrome). Iterates `activeOrderedZones()` so the bundle's
 * compact-mode reordering (author left of message) falls out
 * automatically. Each header column reads its width from the active
 * slice of the column state. Right-click on any header opens the
 * same settings popover as the gear button (mirrors GK's column header
 * context menu).
 *
 * Headers other than GRAPH can be dragged onto each other to reorder
 * the columns (#38), with the native drag layer and no custom preview.
 */

/// Drag payload type, so a stray drag (a ref pill, a file) is ignored.
const ZONE_DRAG_TYPE = "application/x-yryvu-graph-zone";

import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";

import {
  activeColumnSettings,
  activeOrderedZones,
  ensureColumnWidthsFitContainer,
  moveGraphZone,
} from "../../state";
import {
  ColumnSettingsMenu,
  createMenuState,
} from "./ColumnSettingsButton";
import { GraphColumnResizer } from "./GraphColumnResizer";
import { HiddenRefsButton } from "./HiddenRefsButton";
import { isReorderableZone } from "./columnOrder";
import { ZONE_SPECS, type GraphZoneId } from "./columns";

function HeaderLabel(props: { id: GraphZoneId }) {
  if (props.id === "ref") {
    return (
      <span class="main__graph-column-header-branch">
        <span>{ZONE_SPECS.ref.label}</span>
        <HiddenRefsButton />
      </span>
    );
  }
  return <span class="main__graph-column-label">{ZONE_SPECS[props.id].label}</span>;
}

export function GraphColumnHeaders() {
  const visible = createMemo(() => activeOrderedZones());
  const menu = createMenuState();
  let containerEl: HTMLDivElement | undefined;
  let observer: ResizeObserver | undefined;

  // Watch the live container width — the column cascade math assumes
  // `sum(widths) === containerWidth`, so any change to the parent (window
  // resize, panel toggles, font-zoom) needs to re-balance the visible
  // zones. Mirrors GK's `onGraphResized → ensureZoneWidthsMatchGraphWidth`.
  onMount(() => {
    if (!containerEl || typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) ensureColumnWidthsFitContainer(w);
      }
    });
    observer.observe(containerEl);
  });

  onCleanup(() => observer?.disconnect());

  // Header drag-to-reorder. `dragSrc` is the zone being dragged;
  // `dropTarget` the header currently under the pointer, highlighted.
  const [dragSrc, setDragSrc] = createSignal<GraphZoneId | null>(null);
  const [dropTarget, setDropTarget] = createSignal<GraphZoneId | null>(null);
  const canDropOn = (id: GraphZoneId) => {
    const src = dragSrc();
    return src !== null && src !== id && isReorderableZone(id);
  };
  const onDragStart = (id: GraphZoneId, e: DragEvent) => {
    // A press on the resize handle must resize, not reorder.
    if ((e.target as HTMLElement).closest(".graph-column-resizer")) {
      e.preventDefault();
      return;
    }
    e.dataTransfer?.setData(ZONE_DRAG_TYPE, id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    setDragSrc(id);
  };
  const onDragOver = (id: GraphZoneId, e: DragEvent) => {
    if (!canDropOn(id)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    setDropTarget(id);
  };
  const onDrop = (id: GraphZoneId, e: DragEvent) => {
    const src = dragSrc();
    if (src === null || !canDropOn(id)) return;
    e.preventDefault();
    moveGraphZone(src, id);
    endDrag();
  };
  const endDrag = () => {
    setDragSrc(null);
    setDropTarget(null);
  };

  // Open the menu near the cursor on right-click. `right` is computed
  // from the click X so the popover stays anchored to the click point
  // without overflowing the viewport.
  const openFromContext = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const right = Math.max(8, window.innerWidth - e.clientX);
    menu.open({ top: e.clientY + 4, right });
  };

  return (
    <div class="main__graph-column-headers" ref={containerEl}>
      <For each={visible()}>
        {(id, idx) => (
          <span
            class="main__graph-column-header"
            classList={{
              "is-draggable": isReorderableZone(id),
              "is-drag-source": dragSrc() === id,
              "is-drop-target": dropTarget() === id,
            }}
            data-zone={id}
            style={{ order: activeColumnSettings(id).order }}
            draggable={isReorderableZone(id)}
            onDragStart={(e) => onDragStart(id, e)}
            onDragOver={(e) => onDragOver(id, e)}
            onDragLeave={() => {
              if (dropTarget() === id) setDropTarget(null);
            }}
            onDrop={(e) => onDrop(id, e)}
            onDragEnd={endDrag}
            onContextMenu={openFromContext}
          >
            <HeaderLabel id={id} />
            {/* No resizer at the left edge of the first column —
                there's no left neighbour to redistribute width with. */}
            <Show when={idx() > 0}>
              <GraphColumnResizer
                leftZone={visible()[idx() - 1]}
                rightZone={id}
              />
            </Show>
          </span>
        )}
      </For>
      <Show when={menu.pos()}>
        <ColumnSettingsMenu pos={menu.pos()!} onClose={menu.close} />
      </Show>
    </div>
  );
}
