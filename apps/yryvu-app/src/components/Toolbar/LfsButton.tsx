// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal, Show } from "solid-js";

import { lfsRun } from "../../ipc";
import { lfsReady, refreshWorkingTree, repoPath } from "../../state";
import { Icon } from "../Icon";
import { dismissToast, notify } from "../Notifications";
import { lfsActionById, LFS_ACTIONS } from "./lfsActions";
import { SplitButton } from "./SplitButton";

/// Toolbar LFS dropdown (GitKraken's "LFS Commands"): Fetch, Checkout,
/// Pull, Push and Prune over every LFS file. Shown only when git-lfs is
/// installed and the open repository is initialized for it.
export function LfsButton() {
  const [busy, setBusy] = createSignal(false);

  async function run(id: string) {
    const path = repoPath();
    const action = lfsActionById(id);
    if (!path || !action || busy()) return;
    setBusy(true);
    const loadingId = notify.loading(`${action.running}…`);
    try {
      await lfsRun(path, action.id);
      dismissToast(loadingId);
      notify.success(action.done, { category: "remoteSync" });
      if (action.id === "checkout" || action.id === "pull") refreshWorkingTree();
    } catch (err) {
      dismissToast(loadingId);
      notify.error(`LFS ${action.label} failed`, {
        message: String(err),
        category: "remoteSync",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Show when={lfsReady()}>
      <SplitButton
        icon={<Icon name="lfs" />}
        label="LFS"
        options={LFS_ACTIONS.map((a) => ({ id: a.id, label: a.label }))}
        header="LFS Commands"
        buttonDisabled={busy()}
        dropdownDisabled={busy()}
        onSelect={(id) => void run(id)}
      />
    </Show>
  );
}
