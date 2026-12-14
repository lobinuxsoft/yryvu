// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ITheme } from "@xterm/xterm";

const HEX6 = /^#[0-9a-f]{6}$/i;

/// Selection tint: the accent at about one third opacity when it is a
/// plain hex colour, the accent itself otherwise.
function translucent(color: string): string {
  return HEX6.test(color) ? `${color}55` : color;
}

/// Terminal colours from the active Yryvu theme's tokens, so the panel
/// follows dark, light and custom themes. `cssVar` reads one token; an
/// empty answer leaves xterm's default for that slot.
export function terminalTheme(cssVar: (name: string) => string): ITheme {
  const v = (name: string): string | undefined => {
    const value = cssVar(name).trim();
    return value === "" ? undefined : value;
  };
  const accent = v("--accent");
  const theme: ITheme = {
    background: v("--bg-0"),
    foreground: v("--fg-0"),
    cursor: accent,
    cursorAccent: v("--bg-0"),
    selectionBackground: accent ? translucent(accent) : undefined,
    red: v("--danger"),
    green: v("--success"),
    yellow: v("--warning"),
    blue: accent,
  };
  return Object.fromEntries(
    Object.entries(theme).filter(([, value]) => value !== undefined),
  ) as ITheme;
}

/// `/usr/bin/zsh` → `zsh`, `C:\x\pwsh.exe` → `pwsh`.
export function shellLabel(program: string): string {
  const base = program.split(/[\\/]/).pop() ?? program;
  return base.replace(/\.exe$/i, "");
}

/// Repos whose terminal should end: their tab is gone.
export function sessionsToClose(
  running: Iterable<string>,
  openRepoPaths: Iterable<string>,
): string[] {
  const open = new Set(openRepoPaths);
  return [...running].filter((path) => !open.has(path));
}

export const TERMINAL_MIN_HEIGHT = 120;

/// Keep the panel tall enough for a few lines and short enough that the
/// view above it stays usable.
export function clampTerminalHeight(size: number, maxSize: number): number {
  const ceiling = Math.max(TERMINAL_MIN_HEIGHT, maxSize);
  return Math.min(Math.max(size, TERMINAL_MIN_HEIGHT), ceiling);
}
