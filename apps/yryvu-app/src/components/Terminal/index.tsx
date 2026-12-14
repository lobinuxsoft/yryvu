// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Integrated terminal panel (#25). Sits under the main view, opens a
 * shell in the current repository and keeps one shell per repo tab, so
 * switching tabs or hiding the panel leaves running commands alone.
 * Toggled from the toolbar, View > Toggle Terminal or Ctrl+` (Cmd+` on
 * macOS).
 */

import { createEffect, createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";

import { repoPath, setShowTerminalPanel, showTerminalPanel } from "../../state";
import { STORAGE_PREFIX } from "../../state/storage";
import { currentTabType, tabs } from "../../tabs/state";
import { ResizableEdge } from "../ResizableEdge";
import {
  attachSession,
  closeSession,
  fitSession,
  restartSession,
  runningSessionPaths,
  sessionFor,
  type TerminalSession,
} from "./sessions";
import { clampTerminalHeight, sessionsToClose, shellLabel } from "./theme";

const HEIGHT_KEY = `${STORAGE_PREFIX}terminalHeight`;
const DEFAULT_HEIGHT = 240;

function storedHeight(): number {
  const raw = Number(localStorage.getItem(HEIGHT_KEY));
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_HEIGHT;
}

const [height, setHeightSignal] = createSignal(storedHeight());

function setHeight(next: number, persist = true): void {
  setHeightSignal(next);
  if (persist) localStorage.setItem(HEIGHT_KEY, String(Math.round(next)));
}

function openRepoPaths(): string[] {
  return tabs().flatMap((t) => (t.type === "REPO" ? [t.repoPath] : []));
}

export function TerminalPanel(): JSX.Element {
  // A repo tab that closes takes its shell with it.
  createEffect(() => {
    for (const path of sessionsToClose(runningSessionPaths(), openRepoPaths())) {
      closeSession(path);
    }
  });

  const activePath = () =>
    showTerminalPanel() && currentTabType() === "REPO" ? repoPath() : undefined;

  return (
    <Show when={activePath()} keyed>
      {(path) => <TerminalPane session={sessionFor(path)} />}
    </Show>
  );
}

function TerminalPane(props: { session: TerminalSession }): JSX.Element {
  let panel!: HTMLDivElement;
  let body!: HTMLDivElement;

  onMount(() => {
    const detach = attachSession(props.session, body);
    const observer = new ResizeObserver(() => fitSession(props.session));
    observer.observe(body);
    onCleanup(() => {
      observer.disconnect();
      detach();
    });
  });

  const maxHeight = () => {
    const parent = panel?.parentElement;
    const available = parent ? parent.clientHeight : window.innerHeight;
    return Math.max(0, available - 120);
  };

  const status = () => {
    if (props.session.failed()) return "could not start";
    const code = props.session.exitCode();
    if (code === undefined) return shellLabel(props.session.shell());
    return code === null ? "exited" : `exited (${code})`;
  };

  return (
    <div
      ref={panel}
      class="terminal-panel"
      style={{ height: `${height()}px` }}
      data-testid="terminal-panel"
    >
      <ResizableEdge
        edge="top"
        size={height}
        setSize={setHeight}
        clamp={clampTerminalHeight}
        viewportMaxSize={maxHeight}
        commit={() => setHeight(height(), true)}
        ariaLabel="Resize terminal panel"
      />
      <div class="terminal-panel__header">
        <span class="terminal-panel__title">Terminal</span>
        <span class="terminal-panel__shell">{status()}</span>
        <span class="terminal-panel__spacer" />
        <button
          type="button"
          class="terminal-panel__btn"
          title="Start a new shell in this repository"
          onClick={() => restartSession(props.session)}
        >
          Restart
        </button>
        <button
          type="button"
          class="terminal-panel__btn"
          title="Hide the terminal (the shell keeps running)"
          aria-label="Hide terminal"
          onClick={() => setShowTerminalPanel(false)}
        >
          ✕
        </button>
      </div>
      <div ref={body} class="terminal-panel__body" />
    </div>
  );
}
