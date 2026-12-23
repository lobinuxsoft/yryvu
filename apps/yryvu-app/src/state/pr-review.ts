// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Per-repo PR review view (#99) state. The view replaces the graph in
 * the main area, like the activity timeline does; its filters live
 * here so they survive a trip into a PR's detail and back.
 */

import { createResource, createSignal } from "solid-js";

import {
  getRepoProviderInfo,
  integrationCurrentUser,
  integrationListIssues,
  integrationListPrs,
  listConfiguredIntegrations,
  type HostingService,
  type IssueSummary,
  type PullRequestSummary,
  type RepoProviderInfo,
  type UserInfo,
} from "../ipc";
import { mainView, setMainView } from "./diff";
import { repoPath } from "./repo-base";

export interface ReviewContext {
  integrationType: string;
  owner: string;
  repo: string;
}

export type PrReviewResult =
  | {
      kind: "ready";
      ctx: ReviewContext;
      prs: PullRequestSummary[];
      /// `null` when the signed-in user couldn't be resolved; the view
      /// then only shows the buckets that don't depend on who you are.
      me: UserInfo | null;
      issues: IssueSummary[];
    }
  | { kind: "no-repo" }
  | { kind: "unsupported-provider"; service: HostingService }
  | { kind: "bare-or-unparseable" }
  | { kind: "not-connected" }
  | { kind: "error"; detail: string };

const SUPPORTED: ReadonlyArray<HostingService> = ["github", "gitlab", "gitea"];

export const [reviewStaleDays, setReviewStaleDays] = createSignal(14);
export const [reviewHideDrafts, setReviewHideDrafts] = createSignal(false);
export const [reviewText, setReviewText] = createSignal("");

export function openPrReview(): void {
  setMainView("prReview");
}

export function closePrReview(): void {
  if (mainView() === "prReview") setMainView("graph");
}

export function togglePrReview(): void {
  if (mainView() === "prReview") closePrReview();
  else openPrReview();
}

async function fetchReview(path: string): Promise<PrReviewResult> {
  let info: RepoProviderInfo;
  try {
    info = await getRepoProviderInfo(path);
  } catch (err) {
    return { kind: "error", detail: String(err) };
  }
  if (!SUPPORTED.includes(info.service)) {
    return { kind: "unsupported-provider", service: info.service };
  }
  if (!info.owner || !info.repo) return { kind: "bare-or-unparseable" };
  const ctx: ReviewContext = {
    integrationType: info.service,
    owner: info.owner,
    repo: info.repo,
  };
  try {
    const configured = await listConfiguredIntegrations(null);
    if (!configured.includes(ctx.integrationType)) return { kind: "not-connected" };
  } catch (err) {
    return { kind: "error", detail: String(err) };
  }
  // The PR list is the one call that must work; who you are and the
  // issue list only add buckets and titles, so they fail soft.
  const [prs, me, issues] = await Promise.allSettled([
    integrationListPrs(ctx.integrationType, ctx.owner, ctx.repo, "state:open"),
    integrationCurrentUser(ctx.integrationType),
    integrationListIssues(ctx.integrationType, ctx.owner, ctx.repo),
  ]);
  if (prs.status === "rejected") {
    const detail = String(prs.reason);
    if (detail.includes("is not connected")) return { kind: "not-connected" };
    return { kind: "error", detail };
  }
  return {
    kind: "ready",
    ctx,
    prs: prs.value,
    me: me.status === "fulfilled" ? me.value : null,
    issues: issues.status === "fulfilled" ? issues.value : [],
  };
}

/// Only fetches while the view is open, and refetches when the repo
/// changes. `refetchPrReview` reloads after an action.
export const [prReview, { refetch: refetchPrReview }] = createResource<
  PrReviewResult,
  string
>(
  () => (mainView() === "prReview" ? (repoPath() ?? "") : false),
  async (path) => (path ? fetchReview(path) : { kind: "no-repo" }),
);
