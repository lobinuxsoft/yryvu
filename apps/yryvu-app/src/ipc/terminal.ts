// SPDX-License-Identifier: AGPL-3.0-or-later

import { Channel, invoke } from "@tauri-apps/api/core";

/// What a running shell reports (#25). Mirrors `TerminalEvent` in
/// `crates/yryvu-bridge/src/terminal/mod.rs`.
export type TerminalEvent =
  | { kind: "data"; data: string }
  | { kind: "exit"; code: number | null };

export interface SpawnedTerminal {
  id: number;
  /// The program that is running, e.g. `/bin/zsh` or `pwsh.exe`.
  shell: string;
}

/// Start a shell in `cwd` sized `cols`×`rows`. Events arrive on
/// `onEvent` until the shell exits.
export async function spawnTerminal(
  cwd: string,
  cols: number,
  rows: number,
  onEvent: (e: TerminalEvent) => void,
): Promise<SpawnedTerminal> {
  const channel = new Channel<TerminalEvent>();
  channel.onmessage = onEvent;
  const [id, shell] = await invoke<[number, string]>("terminal_spawn", {
    cwd,
    cols,
    rows,
    onEvent: channel,
  });
  return { id, shell };
}

export function writeTerminal(id: number, data: string): Promise<void> {
  return invoke("terminal_write", { id, data });
}

export function resizeTerminal(id: number, cols: number, rows: number): Promise<void> {
  return invoke("terminal_resize", { id, cols, rows });
}

export function killTerminal(id: number): Promise<void> {
  return invoke("terminal_kill", { id });
}
