// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createSignal, on, onCleanup, onMount, Show } from "solid-js";

import {
  commitAndPush,
  createCommit,
  discardAll,
  discardPaths,
  stageAll,
  stageFiles,
  unstageAll,
  unstageFiles,
  type CommitOptions,
} from "../../ipc";
import {
  amendEnabled,
  commitDescription,
  commitMessage,
  dirtyFileCount,
  flashCommitCreated,
  inspectorMode,
  refreshBranches,
  refreshGraph,
  refreshWorkingTree,
  repoPath,
  selectedCommit,
  selectedShas,
  setAmendEnabled,
  setInspectorMode,
  setSelectedCommit,
  setSignCommitEnabled,
  setSkipHooksEnabled,
  signCommitEnabled,
  skipHooksEnabled,
  stashByCommitSha,
  workdirSelected,
  workingTreeStatus,
} from "../../state";
import { preferences } from "../../state/preferences";
import { resetCommitDraft } from "../../state/commit-draft";
import { CommitDetails } from "./CommitDetails";
import { cleanMessage, templateToApply } from "./commitMessagePrefs";
import { CommitPanel } from "./CommitPanel";
import { DiscardDialog } from "./DiscardDialog";
import { StashDetails } from "./StashDetails";
import { notify } from "../Notifications";

export function RightPanel() {
  // Paths queued for destructive discard; rendered by <DiscardDialog/>.
  // `null` = no dialog open; empty array is never used.
  const [pendingDiscard, setPendingDiscard] = createSignal<string[] | null>(
    null,
  );
  // True when the pending discard originated from "Discard All" — signals
  // confirmDiscard to unstage everything before wiping the working tree,
  // so staged changes are also destroyed.
  const [pendingDiscardIsAll, setPendingDiscardIsAll] = createSignal(false);

  // Leaving staging mode whenever the user picks a different commit keeps the
  // inspector in sync with the graph selection.
  createEffect(
    on(
      selectedCommit,
      (sha) => {
        if (sha) setInspectorMode("details");
      },
      { defer: true }
    )
  );

  // Auto-retreat to details when the working tree becomes clean and the
  // user isn't composing an amend. Without this, external `git reset` /
  // discard-all / successful commit-of-everything would leave the commit
  // panel visible with all-zero sections — which reads as "changes
  // exist" to the user. Amend keeps staging alive because the user is
  // mid-reword even with a clean index.
  createEffect(() => {
    if (
      inspectorMode() === "staging" &&
      dirtyFileCount() === 0 &&
      !amendEnabled()
    ) {
      setInspectorMode("details");
    }
  });

  // Refresh working-tree status whenever the window regains focus or becomes
  // visible — covers the common flow where the user edits files in an external
  // editor and alt-tabs back to Yryvu.
  onMount(() => {
    const refresh = () => refreshWorkingTree();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    onCleanup(() => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    });
  });

  async function handleStage(paths: string[]) {
    const p = repoPath();
    if (!p || paths.length === 0) return;
    try {
      await stageFiles(p, paths);
    } catch (err) {
      // Per-file stage failures are atypical (the path either exists or
      // doesn't); notify so the user knows they hit one. Successful
      // stages stay silent — they happen on every hover-reveal click.
      notify.error("Stage failed", {
        message: String(err),
        category: "commit",
      });
    }
    refreshWorkingTree();
  }

  async function handleUnstage(paths: string[]) {
    const p = repoPath();
    if (!p || paths.length === 0) return;
    try {
      await unstageFiles(p, paths);
    } catch (err) {
      notify.error("Unstage failed", {
        message: String(err),
        category: "commit",
      });
    }
    refreshWorkingTree();
  }

  async function handleStageAll() {
    const p = repoPath();
    if (!p) return;
    try {
      await stageAll(p);
    } catch (err) {
      notify.error("Stage all failed", {
        message: String(err),
        category: "commit",
      });
    }
    refreshWorkingTree();
  }

  async function handleUnstageAll() {
    const p = repoPath();
    if (!p) return;
    try {
      await unstageAll(p);
    } catch (err) {
      notify.error("Unstage all failed", {
        message: String(err),
        category: "commit",
      });
    }
    refreshWorkingTree();
  }

  function handleDiscard(paths: string[]) {
    if (paths.length === 0) return;
    // Surface destructive confirmation through <DiscardDialog/>. WebKit2GTK
    // silently auto-accepts `window.confirm`, which would discard without
    // prompting — discovered the hard way during the first dev pass.
    setPendingDiscardIsAll(false);
    setPendingDiscard(paths);
  }

  function handleDiscardAll() {
    const status = workingTreeStatus();
    if (!status) return;
    // Collect both staged and unstaged so the dialog lists everything that
    // will be destroyed. confirmDiscard calls unstageAll first when this
    // flag is set, which moves staged changes into the working tree before
    // discardPaths wipes them.
    const all = [
      ...status.unstaged.map((c) => c.path),
      ...status.staged.map((c) => c.path),
    ];
    const unique = [...new Set(all)];
    if (unique.length === 0) return;
    setPendingDiscardIsAll(true);
    setPendingDiscard(unique);
  }

  async function confirmDiscard() {
    const paths = pendingDiscard();
    const isAll = pendingDiscardIsAll();
    const p = repoPath();
    setPendingDiscard(null);
    setPendingDiscardIsAll(false);
    if (!p || !paths || paths.length === 0) return;
    try {
      if (isAll) {
        await discardAll(p);
      } else {
        await discardPaths(p, paths);
      }
      notify.success("Discarded", {
        message: isAll ? "all changes" : paths.length === 1 ? paths[0] : `${paths.length} files`,
        category: "commit",
      });
    } catch (err) {
      notify.error("Discard failed", {
        message: String(err),
        category: "commit",
      });
    }
    refreshWorkingTree();
  }

  /// Preferences > Commit: "Push after commit". Amends never push on
  /// their own (they would need a force push).
  const pushAfterCommit = () =>
    (preferences()?.commit.defaultPushAfterCommit ?? false) && !amendEnabled();

  function pendingCommitOptions(): CommitOptions {
    const message = cleanMessage(
      { summary: commitMessage(), description: commitDescription() },
      preferences()?.commit.removeCommentsFromCommitMessages ?? false,
    );
    return {
      summary: message.summary,
      description: message.description,
      amend: amendEnabled(),
      skipHooks: skipHooksEnabled(),
      gpgSign: signCommitEnabled(),
    };
  }

  function clearPendingMessage() {
    setAmendEnabled(false);
    resetCommitDraft(templateToApply(preferences()?.commit));
    setSignCommitEnabled(false);
    setSkipHooksEnabled(preferences()?.commit.defaultSkipGitHooks ?? false);
  }

  /// A commit (or commit and push) is running. Hooks can make that take
  /// seconds; without this a second click starts a second commit on top.
  const [committing, setCommitting] = createSignal(false);

  async function handleCommit() {
    const p = repoPath();
    const opts = pendingCommitOptions();
    if (!p || !opts.summary.trim() || committing()) return;
    let newSha: string;
    setCommitting(true);
    try {
      newSha = await createCommit(p, opts);
    } catch (err) {
      notify.error(opts.amend ? "Amend failed" : "Commit failed", {
        message: String(err),
        category: "commit",
      });
      return;
    } finally {
      setCommitting(false);
    }
    clearPendingMessage();
    refreshWorkingTree();
    refreshGraph();
    refreshBranches();
    setSelectedCommit(newSha);
    flashCommitCreated(newSha);
    setInspectorMode("details");
    notify.success(opts.amend ? "Amended" : "Commit created", {
      message: newSha.slice(0, 7),
      category: "commit",
    });
  }

  async function handleCommitAndPush() {
    const p = repoPath();
    const opts = pendingCommitOptions();
    if (!p || !opts.summary.trim() || committing()) return;
    let newSha: string;
    setCommitting(true);
    try {
      newSha = await commitAndPush(p, opts);
    } catch (err) {
      // The commit itself may have succeeded even if the push didn't.
      // Surface the failure so the user can retry push alone instead of
      // rewriting their message.
      notify.error("Commit and push failed", {
        message: `${String(err)} — if the commit went through, retry push alone.`,
        category: "commit",
      });
      refreshWorkingTree();
      refreshGraph();
      refreshBranches();
      return;
    } finally {
      setCommitting(false);
    }
    clearPendingMessage();
    refreshWorkingTree();
    refreshGraph();
    refreshBranches();
    setSelectedCommit(newSha);
    flashCommitCreated(newSha);
    setInspectorMode("details");
    notify.success("Commit and push", {
      message: newSha.slice(0, 7),
      category: "commit",
    });
  }

  return (
    <aside class="inspector">
      <Show when={dirtyFileCount() > 0 && inspectorMode() === "details"}>
        <div class="inspector__banner">
          <span>
            {dirtyFileCount()} file change{dirtyFileCount() === 1 ? "" : "s"} in working directory
          </span>
          <button
            class="inspector__banner-action"
            type="button"
            onClick={() => setInspectorMode("staging")}
          >
            View Changes
          </button>
        </div>
      </Show>

      <div class="inspector__body">
        <Show when={inspectorMode() === "staging"}>
          <CommitPanel
            status={workingTreeStatus()}
            onStage={handleStage}
            onUnstage={handleUnstage}
            onDiscard={handleDiscard}
            onStageAll={handleStageAll}
            onUnstageAll={handleUnstageAll}
            onDiscardAll={handleDiscardAll}
            onBack={() => setInspectorMode("details")}
            pushAfterCommit={pushAfterCommit()}
            committing={committing()}
            onCommit={() => void (pushAfterCommit() ? handleCommitAndPush() : handleCommit())}
            onAlternateCommit={() =>
              void (pushAfterCommit() ? handleCommit() : handleCommitAndPush())
            }
          />
        </Show>

        <Show when={inspectorMode() === "details"}>
          {(() => {
            // Stash inspector (#173) takes over when the active selection
            // is a single stash node. The detector lives here so both the
            // graph and the (eventual) stash list panel feed the same
            // switch — no duplication of detection logic.
            const stashSha = (): string | undefined => {
              const shas = selectedShas();
              if (shas.length !== 1 || workdirSelected()) return undefined;
              return stashByCommitSha().has(shas[0]) ? shas[0] : undefined;
            };
            return (
              <Show when={stashSha()} fallback={<CommitDetails />}>
                {(sha) => <StashDetails sha={sha()} />}
              </Show>
            );
          })()}
        </Show>
      </div>

      <DiscardDialog
        paths={pendingDiscard()}
        onConfirm={confirmDiscard}
        onCancel={() => setPendingDiscard(null)}
      />
    </aside>
  );
}
