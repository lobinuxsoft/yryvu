// SPDX-License-Identifier: AGPL-3.0-or-later

import { open as openPicker } from "@tauri-apps/plugin-dialog";
import {
  For,
  Show,
  Suspense,
  createResource,
  createSignal,
  type JSX,
} from "solid-js";

import {
  hooksOverview,
  installHookTemplate,
  makeHookExecutable,
  openHookScript,
  setHookEnabled,
  setHooksPath,
  type HookStatus,
  type HooksOverview,
} from "../../../../ipc";
import { repoPath } from "../../../../state";
import { HookRow } from "./HookRow";
import { activeCount } from "./model";

/**
 * Git hooks panel (issue #192). Shows every hook Git runs for the
 * active repo and whether a script exists for it. "Add template" writes
 * an editable starter script with examples and opens it; existing ones
 * can be turned off (renamed to `<name>.disabled`), opened, or given
 * the exec bit they lack. The hooks folder (`core.hooksPath`) can be
 * changed per repo, like GitKraken's "Git Hooks folder" option.
 */
export function GitHooksPanel(): JSX.Element {
  const [overview, { refetch }] = createResource<HooksOverview | null, string>(
    () => repoPath(),
    async (path) => {
      try {
        return await hooksOverview(path);
      } catch (err) {
        setError(String(err));
        return null;
      }
    },
  );
  const [pending, setPending] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  /** Run one change for `key`, then reload the list. */
  const run = async (key: string, change: (path: string) => Promise<void>) => {
    const path = repoPath();
    if (!path || pending()) return;
    setPending(key);
    setError(null);
    try {
      await change(path);
    } catch (err) {
      setError(String(err));
    } finally {
      setPending(null);
      await refetch();
    }
  };

  const pickFolder = async () => {
    const path = repoPath();
    const picked = await openPicker({
      directory: true,
      multiple: false,
      defaultPath: overview()?.dir ?? path,
      title: "Choose the Git hooks folder",
    });
    if (typeof picked === "string") {
      await run("@folder", (repo) => setHooksPath(repo, picked));
    }
  };

  const known = (o: HooksOverview) => o.hooks.filter((h) => h.known);
  const extra = (o: HooksOverview) => o.hooks.filter((h) => !h.known);

  const row = (hook: HookStatus) => (
    <HookRow
      hook={hook}
      pending={pending() === hook.name}
      onAdd={() => void run(hook.name, (p) => installHookTemplate(p, hook.name))}
      onToggle={(on) => void run(hook.name, (p) => setHookEnabled(p, hook.name, on))}
      onMakeExecutable={() =>
        void run(hook.name, (p) => makeHookExecutable(p, hook.name))
      }
      onOpen={() => void run(hook.name, (p) => openHookScript(p, hook.name))}
    />
  );

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Git hooks</h3>
      <p class="ui-panel__helper">
        Scripts Git runs at points like commit and push. Add a template to
        start from an example, then edit it in your editor. Turning a hook
        off renames it to <code>&lt;name&gt;.disabled</code> so the script
        is kept.
      </p>
      <p class="ui-panel__helper githooks-panel__note">
        Yryvu runs them like Git does: pre-commit, prepare-commit-msg,
        commit-msg and post-commit when you commit, pre-push when you push.
        On Windows they run with Git for Windows' shell.
      </p>

      <Show
        when={repoPath() !== undefined}
        fallback={
          <p class="ui-panel__helper">Open a repository to see its hooks.</p>
        }
      >
        <Suspense fallback={<p class="ui-panel__helper">Loading hooks…</p>}>
          <Show when={overview()}>
            {(o) => (
              <>
                <div class="githooks-panel__folder">
                  <span class="githooks-panel__folder-label">Hooks folder</span>
                  <code class="githooks-panel__folder-path" title={o().dir}>
                    {o().dir}
                  </code>
                  <button
                    type="button"
                    class="ui-panel__btn ui-panel__btn--secondary"
                    disabled={pending() !== null}
                    onClick={() => void pickFolder()}
                  >
                    Change…
                  </button>
                  <Show when={o().customDir}>
                    <button
                      type="button"
                      class="ui-panel__btn ui-panel__btn--secondary"
                      disabled={pending() !== null}
                      onClick={() => void run("@folder", (p) => setHooksPath(p, null))}
                    >
                      Use default
                    </button>
                  </Show>
                </div>
                <Show when={o().manager}>
                  {(manager) => (
                    <p class="ui-panel__helper githooks-panel__note">
                      These hooks are managed by {manager()}. It may rewrite
                      them, so change them in its own config.
                    </p>
                  )}
                </Show>
                <p class="ui-panel__helper">
                  {activeCount(o().hooks)} of {o().hooks.length} active.
                </p>
                <ul class="githooks-panel__list">
                  <For each={known(o())}>{row}</For>
                </ul>
                <Show when={extra(o()).length > 0}>
                  <h4 class="githooks-panel__subtitle">Other scripts</h4>
                  <ul class="githooks-panel__list">
                    <For each={extra(o())}>{row}</For>
                  </ul>
                </Show>
              </>
            )}
          </Show>
        </Suspense>
        <Show when={error()}>
          {(msg) => <p class="githooks-panel__error">{msg()}</p>}
        </Show>
      </Show>
    </div>
  );
}
