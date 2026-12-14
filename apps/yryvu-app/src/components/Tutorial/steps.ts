// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * First-run tutorial steps (#101). Each step points at part of the
 * window by CSS selector; when several selectors are given the highlight
 * covers all of them. A step whose part isn't on screen (no file open, a
 * clean working tree) still shows, centred, with `whenMissing` telling
 * the user how to bring it up.
 *
 * GitKraken's tutorial walks through its own screens; these steps follow
 * Yryvu's.
 */

export interface TutorialStep {
  id: string;
  title: string;
  body: string;
  targets: readonly string[];
  /// Shown instead of the highlight when no target is on screen.
  whenMissing?: string;
}

export const STEPS: readonly TutorialStep[] = [
  {
    id: "graph",
    title: "The commit graph",
    body: "Every commit in the repository, newest first. The lines show how branches split and merge. Click a commit to see its details on the right.",
    targets: [".commit-graph"],
    whenMissing: "Open a repository to see its graph.",
  },
  {
    id: "refs",
    title: "Branches and tags",
    body: "These labels mark where each branch and tag points. Double-click one to check it out, or drag it onto another to merge or rebase.",
    targets: [".commit-graph .ref-pill"],
    whenMissing: "Labels appear next to commits once the repository has branches or tags.",
  },
  {
    id: "context-menu",
    title: "Right-click for more",
    body: "Right-click any commit, branch, tag, file or remote to see everything you can do with it: cherry-pick, revert, reset, create a branch, and more.",
    targets: [".commit-graph"],
  },
  {
    id: "sidebar",
    title: "Your repository at a glance",
    body: "Local branches, remotes, tags, stashes, worktrees and submodules live here. Use the filter at the top to find one quickly.",
    targets: ["aside.sidebar"],
  },
  {
    id: "staging",
    title: "Stage your changes",
    body: "Click the top row of the graph (your uncommitted changes) to list changed files. Stage a whole file, or open it to stage single hunks or lines.",
    targets: [".commit-panel__sections"],
    whenMissing: "Change a file in the repository, then select the top row of the graph.",
  },
  {
    id: "commit",
    title: "Commit",
    body: "Write a summary and an optional description, then commit what you staged. Tick Amend to change the last commit instead.",
    targets: [".commit-panel__commit-form"],
    whenMissing: "The commit form appears below the changed files.",
  },
  {
    id: "sync",
    title: "Pull and push",
    body: "Pull brings in commits from the remote; push sends yours. The arrow next to each opens more options, like fetching only or force push with lease.",
    targets: ['[data-tour="pull"]', '[data-tour="push"]'],
  },
  {
    id: "diff",
    title: "The diff viewer",
    body: "Opening a file shows what changed. Switch between hunk, inline, split and full-file views, and turn on inline blame from its toolbar.",
    targets: [".diff-view"],
    whenMissing: "Click any changed file to open it here.",
  },
];
