// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, Show, createResource, type JSX } from "solid-js";

import { getRepoEncoding, setRepoEncoding, textEncodings } from "../../../ipc";
import { repoPath } from "../../../state";
import { refreshWorkingTree } from "../../../state/refresh";
import { notify } from "../../Notifications";

/**
 * Encoding panel: which encoding the open repository's files are shown
 * in. Stored per repository as `gui.encoding` in its `.git/config` (the
 * key `git gui` uses too). Display only: diffs, the file view and blame
 * change, the files on disk never do.
 */
export function EncodingPanel(): JSX.Element {
  const [options] = createResource(async () => {
    try {
      return await textEncodings();
    } catch (err) {
      console.error("textEncodings failed:", err);
      return [];
    }
  });
  const [current, { refetch }] = createResource(
    () => repoPath(),
    async (path) => {
      try {
        return await getRepoEncoding(path);
      } catch (err) {
        console.error("getRepoEncoding failed:", err);
        return "UTF-8";
      }
    },
  );

  const save = async (name: string) => {
    const path = repoPath();
    if (!path) return;
    try {
      await setRepoEncoding(path, name);
      refreshWorkingTree();
    } catch (err) {
      notify.error("Could not change the encoding", {
        message: String(err),
        category: "repoObject",
      });
    }
    await refetch();
  };

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Encoding</h3>
      <p class="ui-panel__helper">
        The encoding this repository's files are shown in, in diffs, the file
        view and blame. Files on disk are never changed. Saved in the
        repository's <code>.git/config</code> as <code>gui.encoding</code>.
      </p>

      <Show
        when={repoPath() !== undefined}
        fallback={
          <p class="ui-panel__helper">Open a repository to choose its encoding.</p>
        }
      >
        <div class="tools-panel__field">
          <label class="ui-panel__label" for="encoding-select">
            Show files as
          </label>
          <select
            id="encoding-select"
            class="editor-panel__select"
            disabled={current.loading || options.loading}
            value={current() ?? "UTF-8"}
            onChange={(e) => void save(e.currentTarget.value)}
          >
            <For each={options() ?? []}>
              {(o) => (
                <option value={o.name} selected={o.name === current()}>
                  {o.label}
                </option>
              )}
            </For>
          </select>
        </div>
      </Show>
    </div>
  );
}
