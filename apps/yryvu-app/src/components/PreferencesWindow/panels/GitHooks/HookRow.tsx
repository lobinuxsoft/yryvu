// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, Show, type JSX } from "solid-js";

import type { HookStatus } from "../../../../ipc";
import { HOOK_DESCRIPTIONS, STATE_LABELS, actionsFor } from "./model";

export interface HookRowProps {
  hook: HookStatus;
  pending: boolean;
  onAdd: () => void;
  onToggle: (enabled: boolean) => void;
  onMakeExecutable: () => void;
  onOpen: () => void;
}

const PILL_CLASS: Record<HookStatus["state"], string> = {
  active: "githooks-panel__pill--on",
  disabled: "githooks-panel__pill--off",
  notExecutable: "githooks-panel__pill--warn",
  missing: "githooks-panel__pill--off",
};

/** One hook: name, what it does, its state and the buttons for it. */
export function HookRow(props: HookRowProps): JSX.Element {
  const actions = () => actionsFor(props.hook);
  const description = () =>
    HOOK_DESCRIPTIONS[props.hook.name] ?? "Script in the hooks folder.";

  return (
    <li
      class="githooks-panel__row"
      classList={{ "githooks-panel__row--missing": props.hook.state === "missing" }}
      data-hook={props.hook.name}
    >
      <Show
        when={actions().includes("toggle")}
        fallback={<span class="githooks-panel__toggle-spacer" />}
      >
        <input
          type="checkbox"
          class="githooks-panel__toggle"
          aria-label={`Enable ${props.hook.name}`}
          checked={props.hook.state === "active"}
          disabled={props.pending}
          onChange={(e) => props.onToggle(e.currentTarget.checked)}
        />
      </Show>
      <div class="githooks-panel__text">
        <span class="githooks-panel__name">{props.hook.name}</span>
        <span class="githooks-panel__desc">{description()}</span>
      </div>
      <span class={`githooks-panel__pill ${PILL_CLASS[props.hook.state]}`}>
        {STATE_LABELS[props.hook.state]}
      </span>
      <For each={actions().filter((a) => a !== "toggle")}>
        {(action) => (
          <button
            type="button"
            class="ui-panel__btn ui-panel__btn--secondary"
            disabled={props.pending}
            onClick={() => {
              if (action === "add") props.onAdd();
              else if (action === "makeExecutable") props.onMakeExecutable();
              else props.onOpen();
            }}
          >
            {action === "add"
              ? "Add template"
              : action === "makeExecutable"
                ? "Make executable"
                : "Open"}
          </button>
        )}
      </For>
    </li>
  );
}
