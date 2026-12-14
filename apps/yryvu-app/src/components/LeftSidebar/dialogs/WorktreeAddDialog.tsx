// SPDX-License-Identifier: AGPL-3.0-or-later

import { createResource, For, Show } from "solid-js";
import { open as openPicker } from "@tauri-apps/plugin-dialog";

import { Dialog } from "../../Dialog";
import type { BranchOps } from "../../../branchOps";
import { listBranches, listWorktrees } from "../../../ipc";
import { repoPath } from "../../../state";
import { checkoutableBranches, suggestWorktreeDir } from "./worktreeSuggest";

export function WorktreeAddDialog(props: { ops: BranchOps }) {
  const { ops } = props;
  const open = () => ops.dialog()?.kind === "worktree-add";
  const create = () => ops.worktreeCreateBranch();
  const canSubmit = () =>
    !!ops.dialogPathInput().trim() && !!ops.dialogNameInput().trim();

  // Branches offered when checking out an existing one. Fetched only
  // while the dialog is open in that mode.
  const [existing] = createResource(
    () => (open() && !create() ? repoPath() : null),
    async (repo) => {
      const [branches, worktrees] = await Promise.all([
        listBranches(repo),
        listWorktrees(repo),
      ]);
      return checkoutableBranches(branches, worktrees);
    },
  );
  // A branch pre-filled from the branch menu stays selectable even if
  // the list hasn't loaded yet or Git would refuse it (the error then
  // explains why).
  const options = () => {
    const list = existing() ?? [];
    const cur = ops.dialogNameInput();
    return cur && !list.includes(cur) ? [cur, ...list] : list;
  };

  const browse = async () => {
    const picked = await openPicker({
      directory: true,
      multiple: false,
      title: "Choose the folder that will contain the new worktree",
    });
    const parent = Array.isArray(picked) ? picked[0] : picked;
    const repo = repoPath();
    if (!parent || !repo) return;
    ops.setDialogPathInput(suggestWorktreeDir(parent, repo, ops.dialogNameInput()));
  };

  return (
    <Dialog
      open={open()}
      title="Add worktree"
      onClose={ops.closeDialog}
      footer={
        <>
          <button
            class="dialog__btn"
            type="button"
            data-dismiss
            onClick={ops.closeDialog}
          >
            Cancel
          </button>
          <button
            class="dialog__btn dialog__btn--primary"
            type="button"
            disabled={!canSubmit()}
            onClick={ops.submitWorktreeAdd}
          >
            Add
          </button>
        </>
      }
    >
      <div class="dialog__field">
        <label for="worktree-path">Path</label>
        <div class="dialog__row">
          <input
            id="worktree-path"
            type="text"
            value={ops.dialogPathInput()}
            placeholder="/path/to/new-worktree"
            onInput={(e) => ops.setDialogPathInput(e.currentTarget.value)}
          />
          <button class="dialog__btn" type="button" onClick={() => void browse()}>
            Browse
          </button>
        </div>
        <p class="dialog__field-hint">
          The folder must not exist yet. Browse picks the parent folder.
        </p>
      </div>

      <label class="dialog__field" style={{ "flex-direction": "row", gap: "8px" }}>
        <input
          type="checkbox"
          checked={create()}
          onChange={(e) => {
            ops.setWorktreeCreateBranch(e.currentTarget.checked);
            ops.setDialogNameInput("");
          }}
        />
        Create a new branch
      </label>

      <Show
        when={create()}
        fallback={
          <div class="dialog__field">
            <label for="worktree-branch">Existing branch</label>
            <select
              id="worktree-branch"
              value={ops.dialogNameInput()}
              onChange={(e) => ops.setDialogNameInput(e.currentTarget.value)}
            >
              <option value="" disabled>
                {existing.loading ? "Loading branches…" : "Choose a branch"}
              </option>
              <For each={options()}>{(name) => <option value={name}>{name}</option>}</For>
            </select>
            <Show when={!existing.loading && options().length === 0}>
              <p class="dialog__field-hint">
                Every local branch is already checked out in a worktree.
              </p>
            </Show>
          </div>
        }
      >
        <div class="dialog__field">
          <label for="worktree-branch">New branch name</label>
          <input
            id="worktree-branch"
            type="text"
            value={ops.dialogNameInput()}
            placeholder="feature/x"
            onInput={(e) => ops.setDialogNameInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && canSubmit()) ops.submitWorktreeAdd();
            }}
          />
        </div>
        <div class="dialog__field">
          <label for="worktree-base">Base (optional)</label>
          <input
            id="worktree-base"
            type="text"
            value={ops.worktreeBase()}
            placeholder="HEAD"
            onInput={(e) => ops.setWorktreeBase(e.currentTarget.value)}
          />
        </div>
      </Show>

      <Show when={ops.dialogError()}>
        <p class="dialog__error">{ops.dialogError()}</p>
      </Show>
    </Dialog>
  );
}
