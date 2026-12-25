// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * One shell per open repo tab (#25). The xterm instance and its DOM node
 * outlive the panel, so hiding the panel or switching tabs keeps the
 * shell, its scrollback and anything still running. A session ends when
 * its repo tab closes or the user restarts it.
 */

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { createSignal, type Accessor } from "solid-js";

import {
  killTerminal,
  resizeTerminal,
  spawnTerminal,
  writeTerminal,
} from "../../ipc/terminal";
import { setTerminalMenuFocus } from "../../state/keybindings";
import { detectPlatform, terminalKeyAction } from "./keys";
import { terminalTheme } from "./theme";

export interface TerminalSession {
  repoPath: string;
  term: Terminal;
  fit: FitAddon;
  /// Detached `div` the terminal renders into; the panel adopts it.
  host: HTMLDivElement;
  shell: Accessor<string>;
  /// Exit code once the shell ended; `undefined` while it runs.
  exitCode: Accessor<number | null | undefined>;
  /// The spawn failed; the message is shown in the terminal too.
  failed: Accessor<boolean>;
}

interface Internal extends TerminalSession {
  id: number | null;
  opened: boolean;
  disposed: boolean;
  setShell: (s: string) => void;
  setExitCode: (c: number | null | undefined) => void;
  setFailed: (f: boolean) => void;
}

const sessions = new Map<string, Internal>();

const platform = detectPlatform(
  typeof navigator === "undefined" ? "" : navigator.userAgent,
);

function readThemeVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name);
}

function fontFamily(): string {
  const mono = readThemeVar("--font-mono").trim();
  return mono === "" ? "monospace" : mono;
}

function copySelection(term: Terminal): void {
  const text = term.getSelection();
  if (text === "") return;
  void navigator.clipboard.writeText(text);
  if (platform === "windows") term.clearSelection();
}

function pasteClipboard(term: Terminal): void {
  navigator.clipboard
    .readText()
    .then((text) => {
      if (text !== "") term.paste(text);
    })
    .catch(() => {
      // The webview refused clipboard access; Ctrl+V still pastes.
    });
}

function create(repoPath: string): Internal {
  const term = new Terminal({
    allowProposedApi: false,
    cursorBlink: true,
    convertEol: false,
    fontFamily: fontFamily(),
    fontSize: 13,
    scrollback: 5000,
    theme: terminalTheme(readThemeVar),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const host = document.createElement("div");
  host.className = "terminal-panel__host";

  const [shell, setShell] = createSignal("");
  const [exitCode, setExitCode] = createSignal<number | null | undefined>(undefined);
  const [failed, setFailed] = createSignal(false);

  const s: Internal = {
    repoPath,
    term,
    fit,
    host,
    shell,
    exitCode,
    failed,
    id: null,
    opened: false,
    disposed: false,
    setShell,
    setExitCode,
    setFailed,
  };

  term.attachCustomKeyEventHandler((e) => {
    const action = terminalKeyAction(e, platform, term.hasSelection());
    if (action === "shell") return true;
    if (action === "copy") {
      e.preventDefault();
      copySelection(term);
    } else if (action === "paste") {
      e.preventDefault();
      pasteClipboard(term);
    }
    return false;
  });
  term.onData((data) => {
    if (s.id !== null) void writeTerminal(s.id, data).catch(() => {});
  });
  term.onResize(({ cols, rows }) => {
    if (s.id !== null) void resizeTerminal(s.id, cols, rows).catch(() => {});
  });

  return s;
}

/// The session for `repoPath`, created on first use. The shell starts
/// when the panel first shows it.
export function sessionFor(repoPath: string): TerminalSession {
  let s = sessions.get(repoPath);
  if (!s) {
    s = create(repoPath);
    sessions.set(repoPath, s);
  }
  return s;
}

function internal(session: TerminalSession): Internal | undefined {
  const s = sessions.get(session.repoPath);
  return s === session ? s : undefined;
}

/// Put the session into `container`, fit it and start its shell if it
/// has none yet. Returns the cleanup that takes it out again.
export function attachSession(session: TerminalSession, container: HTMLElement): () => void {
  const s = internal(session);
  if (!s) return () => {};
  container.appendChild(s.host);
  if (!s.opened) {
    s.term.open(s.host);
    s.opened = true;
    s.term.textarea?.addEventListener("focus", () => void setTerminalMenuFocus(true));
    s.term.textarea?.addEventListener("blur", () => void setTerminalMenuFocus(false));
  }
  s.term.options.theme = terminalTheme(readThemeVar);
  safeFit(s);
  // Moving the host back into the page leaves a stale frame until the
  // next write; repaint the whole viewport now.
  s.term.refresh(0, s.term.rows - 1);
  if (s.id === null && s.exitCode() === undefined && !s.failed()) void startShell(s);
  s.term.focus();
  return () => {
    s.term.blur();
    void setTerminalMenuFocus(false);
    s.host.remove();
  };
}

/// Fit to the container; skipped while it has no size (hidden, or
/// mid-layout), which would otherwise shrink the shell to 1×1.
export function fitSession(session: TerminalSession): void {
  const s = internal(session);
  if (s) safeFit(s);
}

function safeFit(s: Internal): void {
  if (!s.host.isConnected || s.host.clientWidth === 0 || s.host.clientHeight === 0) return;
  try {
    s.fit.fit();
  } catch {
    // The renderer is not measured yet; the next resize fits it.
  }
}

function markExited(s: Internal, code: number | null): void {
  s.id = null;
  s.setExitCode(code);
  const suffix = code === null ? "" : ` with code ${code}`;
  s.term.write(`\r\n\x1b[2m[Process exited${suffix}]\x1b[0m\r\n`);
}

async function startShell(s: Internal): Promise<void> {
  s.setExitCode(undefined);
  s.setFailed(false);
  // The exit event can arrive before `spawnTerminal` resolves (a shell
  // that fails at once). Reading `spawned` there threw, and the session
  // was left looking alive; hold the exit until the id is known.
  let spawnedId: number | undefined;
  const early: { exit?: { code: number | null } } = {};
  try {
    const spawned = await spawnTerminal(s.repoPath, s.term.cols, s.term.rows, (e) => {
      if (s.disposed) return;
      if (e.kind === "data") {
        s.term.write(e.data);
      } else if (spawnedId === undefined) {
        early.exit = { code: e.code };
      } else if (s.id === spawnedId) {
        markExited(s, e.code);
      }
    });
    spawnedId = spawned.id;
    if (s.disposed) {
      void killTerminal(spawned.id);
      return;
    }
    s.id = spawned.id;
    s.setShell(spawned.shell);
    if (early.exit) {
      markExited(s, early.exit.code);
      return;
    }
    // The panel may have been resized while the shell was starting.
    void resizeTerminal(spawned.id, s.term.cols, s.term.rows).catch(() => {});
  } catch (err) {
    s.setFailed(true);
    s.term.write(`\x1b[31mCould not start the shell: ${String(err)}\x1b[0m\r\n`);
  }
}

/// Start a fresh shell in the same panel after the old one ended or
/// when the user asks for a clean one.
export function restartSession(session: TerminalSession): void {
  const s = internal(session);
  if (!s) return;
  if (s.id !== null) {
    void killTerminal(s.id);
    s.id = null;
  }
  s.term.reset();
  void startShell(s);
  s.term.focus();
}

/// End the shell and drop the session.
export function closeSession(repoPath: string): void {
  const s = sessions.get(repoPath);
  if (!s) return;
  sessions.delete(repoPath);
  s.disposed = true;
  if (s.id !== null) void killTerminal(s.id);
  s.term.dispose();
  s.host.remove();
}

export function runningSessionPaths(): string[] {
  return [...sessions.keys()];
}
