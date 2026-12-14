// SPDX-License-Identifier: AGPL-3.0-or-later

/// Where the tutorial card goes relative to the highlighted area (#101).
/// Pure, for tests.

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/// The smallest box around all of `boxes`, or null when there are none.
export function unionBox(boxes: readonly Box[]): Box | null {
  const visible = boxes.filter((b) => b.width > 0 && b.height > 0);
  if (visible.length === 0) return null;
  const left = Math.min(...visible.map((b) => b.left));
  const top = Math.min(...visible.map((b) => b.top));
  const right = Math.max(...visible.map((b) => b.left + b.width));
  const bottom = Math.max(...visible.map((b) => b.top + b.height));
  return { left, top, width: right - left, height: bottom - top };
}

/// Keep the highlight inside the window, so a target that scrolls off
/// screen still shows its visible part.
export function clipToViewport(b: Box, vw: number, vh: number): Box | null {
  const left = Math.max(0, b.left);
  const top = Math.max(0, b.top);
  const right = Math.min(vw, b.left + b.width);
  const bottom = Math.min(vh, b.top + b.height);
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

const GAP = 12;
const MARGIN = 8;

/// Top-left of the card: below the target if it fits, else above, else
/// beside it on whichever side has more room, else over the target's
/// centre. Always kept inside the window.
export function placeCard(
  target: Box | null,
  card: { width: number; height: number },
  vw: number,
  vh: number,
): { left: number; top: number } {
  const clamp = (v: number, max: number) => Math.min(Math.max(MARGIN, v), Math.max(MARGIN, max));
  const clampX = (x: number) => clamp(x, vw - card.width - MARGIN);
  const clampY = (y: number) => clamp(y, vh - card.height - MARGIN);
  if (!target) {
    return { left: clampX((vw - card.width) / 2), top: clampY((vh - card.height) / 2) };
  }
  const centreX = target.left + target.width / 2 - card.width / 2;
  const centreY = target.top + target.height / 2 - card.height / 2;
  const below = target.top + target.height + GAP;
  if (below + card.height + MARGIN <= vh) return { left: clampX(centreX), top: below };
  const above = target.top - GAP - card.height;
  if (above >= MARGIN) return { left: clampX(centreX), top: above };
  const roomRight = vw - (target.left + target.width);
  const roomLeft = target.left;
  if (Math.max(roomRight, roomLeft) >= card.width + GAP + MARGIN) {
    const left =
      roomRight >= roomLeft
        ? target.left + target.width + GAP
        : target.left - GAP - card.width;
    return { left, top: clampY(centreY) };
  }
  return { left: clampX(centreX), top: clampY(centreY) };
}
