// SPDX-License-Identifier: AGPL-3.0-or-later

import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { createSignal } from "solid-js";

import { addRemote, fetchPrune } from "../ipc";
import {
  buildRepoLink,
  linkTargetSha,
  resolveRepoLink,
  suggestRemoteName,
  type LinkTarget,
} from "../ipc/deepLink";
import { notify } from "../components/Notifications";
import {
  cloneDialog,
  openCloneDialog,
} from "../components/Onboarding/CloneDialog/state";
import { openRepoInAnotherTab } from "../tabs/ops";
import { tabs } from "../tabs/state";
import { planResolution, type LinkPlan } from "./deepLinkPlan";
import { askDeepLink } from "./deepLinkPrompt";
import { pruneOnFetch } from "./fetchPrefs";
import { navigateToRef } from "./refNavigation";
import { loadRecentRepos } from "./recent-repos";
import { refreshBranches, refreshGraph } from "./refresh";
import { setRepoPath } from "./repo";
import { forgetRepos, knownRepos } from "./repo-map";

const PENDING_TTL_MS = 15_000;

const [pendingSha, setPendingSha] = createSignal<string | undefined>();
export const pendingDeepLinkSha = pendingSha;

let expiry: ReturnType<typeof setTimeout> | undefined;

/// Select `sha` once the graph has streamed it in. The graph clears this
/// itself; the timer drops a sha that never arrives.
export function selectWhenLoaded(sha: string): void {
  clearTimeout(expiry);
  setPendingSha(sha);
  expiry = setTimeout(() => setPendingSha(undefined), PENDING_TTL_MS);
}

export function consumeDeepLinkSha(sha: string): void {
  clearTimeout(expiry);
  setPendingSha(undefined);
  navigateToRef(sha);
}

export async function copyDeepLink(
  repo: string,
  target: LinkTarget,
): Promise<void> {
  try {
    const link = await buildRepoLink(repo, target);
    await navigator.clipboard.writeText(link);
    notify.info("Deep link copied", { message: link, category: "repoObject" });
  } catch (e) {
    notify.error("Could not copy deep link", { message: String(e) });
  }
}

async function pickOne(url: string, paths: string[]): Promise<string | null> {
  if (paths.length === 1) return paths[0];
  const a = await askDeepLink({ kind: "pick", url, paths });
  return a?.kind === "pick" ? a.path : null;
}

/// Offer to add `url` as a remote of `repo`. True once it's added.
async function addLinkRemote(repo: string, url: string): Promise<boolean> {
  const name = await suggestRemoteName(repo, url);
  const a = await askDeepLink({ kind: "addRemote", repo, url, name });
  if (a?.kind !== "addRemote") return false;
  await addRemote(repo, a.name.trim(), url);
  notify.info("Remote added", { message: `${a.name.trim()} → ${url}` });
  return true;
}

/// Act on a plan; resolves to the repo to open, or null when the user
/// cancelled or the link can't be followed from here.
async function settlePlan(plan: LinkPlan, raw: string, url: string): Promise<string | null> {
  switch (plan.kind) {
    case "open":
      return plan.repo;
    case "pick":
      return pickOne(url, plan.paths);
    case "addRemote": {
      const repo = await pickOne(url, plan.paths);
      return repo && (await addLinkRemote(repo, url)) ? repo : null;
    }
    case "notFound":
      return repoNotFound(raw, url);
  }
}

/// No known repo holds the link: open one from disk, or clone it.
async function repoNotFound(raw: string, url: string): Promise<string | null> {
  const a = await askDeepLink({ kind: "notFound", url });
  if (a?.kind !== "notFound") return null;
  if (a.choice === "clone") {
    openCloneDialog();
    cloneDialog.setUrl(url);
    return null;
  }
  const picked = await openDialog({ directory: true, multiple: false });
  if (typeof picked !== "string") return null;
  const plan = planResolution(await resolveRepoLink(raw, [picked]));
  if (plan.kind === "notFound") {
    notify.error("Not the linked repository", {
      message: `${picked} doesn't contain the history this link points to`,
    });
    return null;
  }
  return settlePlan(plan, raw, url);
}

/// Select the link's branch, tag or commit, fetching first if the user
/// agrees when it isn't in the repo yet.
async function selectTarget(repo: string, target: LinkTarget): Promise<void> {
  if (target.kind === "remote") return;
  let sha = await linkTargetSha(repo, target);
  if (!sha) {
    const what = `${target.kind} ${target.name}`;
    const a = await askDeepLink({ kind: "fetch", repo, what });
    if (a?.kind !== "fetch") return;
    await fetchPrune(repo, undefined, { prune: pruneOnFetch() });
    refreshBranches();
    refreshGraph();
    sha = await linkTargetSha(repo, target);
    if (!sha) {
      notify.error("Link target not found", {
        message: `${what} is not in ${repo}, even after fetching`,
      });
      return;
    }
  }
  selectWhenLoaded(sha);
}

/// Open the repo a `yryvu://repolink` points at and select its target.
export async function handleDeepLink(url: string): Promise<void> {
  try {
    const open = tabs().flatMap((t) => (t.type === "REPO" ? [t.repoPath] : []));
    const recent = loadRecentRepos().map((r) => r.path);
    const res = await resolveRepoLink(url, [
      ...new Set([...open, ...recent, ...knownRepos()]),
    ]);
    forgetRepos(res.gone);
    const repo = await settlePlan(planResolution(res), url, res.link.url);
    if (!repo) return;
    setRepoPath(repo);
    await openRepoInAnotherTab(repo);
    await selectTarget(repo, res.link.target);
  } catch (e) {
    notify.error("Could not open link", { message: String(e) });
  }
}
