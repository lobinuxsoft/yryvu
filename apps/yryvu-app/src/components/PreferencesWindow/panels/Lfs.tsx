// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, Show, createResource, createSignal, type JSX } from "solid-js";

import { lfsInstall, lfsPull, lfsStatus, lfsTrack, lfsUntrack } from "../../../ipc";
import { refreshLfsStatus, repoPath } from "../../../state";
import { refreshWorkingTree } from "../../../state/refresh";
import { notify } from "../../Notifications";

/**
 * Git LFS panel. Everything goes through the `git-lfs` program the user
 * installed, the way GitKraken does it: set up the repository's hooks,
 * track and untrack patterns in `.gitattributes`, and download the LFS
 * files of the current checkout.
 */
export function LfsPanel(): JSX.Element {
  const [status, { refetch }] = createResource(
    () => repoPath(),
    async (path) => {
      try {
        return await lfsStatus(path);
      } catch (err) {
        console.error("lfsStatus failed:", err);
        return undefined;
      }
    },
  );
  const [pattern, setPattern] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const run = async (
    failTitle: string,
    action: (path: string) => Promise<void>,
    success?: string,
  ) => {
    const path = repoPath();
    if (!path || busy()) return;
    setBusy(true);
    try {
      await action(path);
      if (success) notify.success(success, { category: "repoObject" });
      refreshWorkingTree();
    } catch (err) {
      notify.error(failTitle, { message: String(err), category: "repoObject" });
    } finally {
      setBusy(false);
      refreshLfsStatus();
      await refetch();
    }
  };

  const track = async () => {
    const value = pattern().trim();
    if (!value) return;
    await run("Could not track the pattern", (path) => lfsTrack(path, value));
    setPattern("");
  };

  const installed = () => !!status()?.version;

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Git LFS</h3>
      <p class="ui-panel__helper">
        Large files are stored on the LFS server and the repository keeps a
        small pointer to each one. Yryvu uses the <code>git-lfs</code> program
        installed on this computer.
      </p>

      <Show
        when={repoPath() !== undefined}
        fallback={<p class="ui-panel__helper">Open a repository to set up LFS.</p>}
      >
        <Show
          when={!status.loading || status() !== undefined}
          fallback={<p class="ui-panel__helper">Checking git-lfs…</p>}
        >
          <Show
            when={installed()}
            fallback={
              <p class="ui-panel__helper">
                git-lfs isn't installed. Install it from{" "}
                <code>git-lfs.com</code> (or your package manager), then reopen
                this panel.
              </p>
            }
          >
            <p class="ui-panel__helper lfs-panel__version">{status()?.version}</p>

            <Show when={!status()?.initialized}>
              <div class="lfs-panel__actions">
                <button
                  type="button"
                  class="dialog__btn dialog__btn--primary"
                  disabled={busy()}
                  onClick={() =>
                    void run(
                      "Could not initialize LFS",
                      lfsInstall,
                      "LFS initialized in this repository",
                    )
                  }
                >
                  Initialize LFS
                </button>
                <span class="ui-panel__helper">
                  Installs the LFS hooks in this repository so pushes upload the
                  large files.
                </span>
              </div>
            </Show>

            <h4 class="ui-panel__label">Tracked patterns</h4>
            <Show
              when={(status()?.patterns ?? []).length > 0}
              fallback={
                <p class="ui-panel__helper">No files are tracked with LFS yet.</p>
              }
            >
              <ul class="lfs-panel__patterns">
                <For each={status()?.patterns ?? []}>
                  {(p) => (
                    <li class="lfs-panel__pattern">
                      <code>{p}</code>
                      <button
                        type="button"
                        class="dialog__btn"
                        disabled={busy()}
                        onClick={() =>
                          void run("Could not untrack the pattern", (path) =>
                            lfsUntrack(path, p),
                          )
                        }
                      >
                        Untrack
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>

            <div class="tools-panel__field">
              <label class="ui-panel__label" for="lfs-pattern">
                Track files with LFS
              </label>
              <div class="lfs-panel__track">
                <input
                  id="lfs-pattern"
                  class="tools-panel__input"
                  type="text"
                  placeholder="*.psd"
                  value={pattern()}
                  disabled={busy()}
                  onInput={(e) => setPattern(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void track();
                  }}
                />
                <button
                  type="button"
                  class="dialog__btn dialog__btn--primary"
                  disabled={busy() || pattern().trim() === ""}
                  onClick={() => void track()}
                >
                  Track
                </button>
              </div>
              <p class="ui-panel__helper">
                Saved in <code>.gitattributes</code>; commit it so others use LFS
                too. Files already committed stay as they are, only new changes
                go to LFS.
              </p>
            </div>

            <div class="lfs-panel__actions">
              <button
                type="button"
                class="dialog__btn"
                disabled={busy()}
                onClick={() =>
                  void run(
                    "Could not download the LFS files",
                    lfsPull,
                    "LFS files downloaded",
                  )
                }
              >
                Download LFS files
              </button>
              <span class="ui-panel__helper">
                Fetches the large files of the current checkout. Yryvu also does
                this after checkout and pull.
              </span>
            </div>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
