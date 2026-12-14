// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect } from "solid-js";

import { preferences } from "../../state/preferences";

/** Root attributes the diff CSS reads (`styles/diff.css`). */
export function diffDisplayAttrs(
  editor: { tabSize: number; wordWrap: boolean } | undefined,
): { wrap: "on" | "off"; tabSize: string } {
  const size = editor?.tabSize ?? 4;
  return {
    wrap: editor?.wordWrap === false ? "off" : "on",
    tabSize: String(Number.isFinite(size) && size > 0 ? Math.min(size, 16) : 4),
  };
}

/** Apply Preferences > Editor tab size and word wrap to every diff. */
export function wireDiffDisplay(): void {
  createEffect(() => {
    const attrs = diffDisplayAttrs(preferences()?.editor);
    const root = document.documentElement;
    root.dataset.diffWrap = attrs.wrap;
    root.style.setProperty("--diff-tab-size", attrs.tabSize);
  });
}
