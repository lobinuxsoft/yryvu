// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Pure model for the per-repo PR review view (#99). Sorts the repo's
 * open pull requests into "what needs you" buckets, works out which
 * issues each PR is linked to, and summarises counts for the status
 * line. No Solid / IPC imports so it stays unit-testable.
 */

import type { IssueSummary, PullRequestSummary, UserInfo } from "../../ipc";

/// Attention buckets, in the order the view renders them. A PR lands
/// in exactly one bucket: the first that matches in this order.
export type AttentionBucket =
  | "needsMyReview"
  | "changesRequested"
  | "readyToMerge"
  | "assignedToMe"
  | "mine"
  | "stale"
  | "other";

export const BUCKET_ORDER: ReadonlyArray<AttentionBucket> = [
  "needsMyReview",
  "changesRequested",
  "readyToMerge",
  "assignedToMe",
  "mine",
  "stale",
  "other",
];

export const BUCKET_TITLES: Record<AttentionBucket, string> = {
  needsMyReview: "Waiting for your review",
  changesRequested: "Changes requested on your pull requests",
  readyToMerge: "Approved, ready to merge",
  assignedToMe: "Assigned to you",
  mine: "Your pull requests",
  stale: "Stale",
  other: "Other open pull requests",
};

export const STALE_DAY_OPTIONS: ReadonlyArray<number> = [7, 14, 30, 60];

const DAY_MS = 24 * 60 * 60 * 1000;

function sameUser(a: UserInfo, login: string): boolean {
  return a.login.toLowerCase() === login.toLowerCase();
}

function includesUser(users: UserInfo[], login: string): boolean {
  return users.some((u) => sameUser(u, login));
}

/// True when the PR hasn't been touched for `staleDays` days.
export function isStale(pr: PullRequestSummary, nowMs: number, staleDays: number): boolean {
  const t = Date.parse(pr.updatedAt);
  if (Number.isNaN(t)) return false;
  return nowMs - t >= staleDays * DAY_MS;
}

/// Approved and nothing in CI says no. `pending` still counts: the
/// merge form re-checks mergeability before it lets the merge through.
function isReadyToMerge(pr: PullRequestSummary): boolean {
  if (pr.draft || pr.reviewDecision !== "approved") return false;
  return pr.ciStatus !== "failure" && pr.ciStatus !== "error";
}

/// Pick the one bucket an open PR belongs to. `me` is the signed-in
/// login, or `null` when it couldn't be resolved — then only the
/// buckets that don't depend on who you are can match.
export function classify(
  pr: PullRequestSummary,
  me: string | null,
  nowMs: number,
  staleDays: number,
): AttentionBucket {
  const mine = me !== null && sameUser(pr.author, me);
  if (me !== null && !mine && !pr.draft && includesUser(pr.requestedReviewers, me)) {
    return "needsMyReview";
  }
  if (mine && pr.reviewDecision === "changes_requested") return "changesRequested";
  if (isReadyToMerge(pr)) return "readyToMerge";
  if (me !== null && includesUser(pr.assignees, me)) return "assignedToMe";
  if (mine) return "mine";
  if (isStale(pr, nowMs, staleDays)) return "stale";
  return "other";
}

/**
 * Issue numbers a PR points at, read from its title (`#123`,
 * `fixes #123`) and its head branch (`123-short-name`,
 * `fix/123-short-name`, `issue-123`). Sorted, deduplicated.
 */
export function linkedIssueNumbers(pr: PullRequestSummary): number[] {
  const found = new Set<number>();
  for (const m of pr.title.matchAll(/(?:^|[^\w&])#(\d+)\b/g)) {
    found.add(Number(m[1]));
  }
  const branch = pr.headRef.split("/").pop() ?? "";
  const lead = branch.match(/^(\d+)(?:[-_]|$)/);
  if (lead) found.add(Number(lead[1]));
  const tagged = branch.match(/(?:^|[-_])(?:issue|gh|fix|fixes|closes)[-_](\d+)(?:[-_]|$)/i);
  if (tagged) found.add(Number(tagged[1]));
  found.delete(pr.number);
  found.delete(0);
  return [...found].sort((a, b) => a - b);
}

export interface ReviewItem {
  pr: PullRequestSummary;
  bucket: AttentionBucket;
  stale: boolean;
  linkedIssues: number[];
}

export interface ReviewOptions {
  me: string | null;
  nowMs: number;
  staleDays: number;
  hideDrafts: boolean;
  text: string;
}

function matchesText(pr: PullRequestSummary, text: string): boolean {
  const q = text.trim().toLowerCase();
  if (q === "") return true;
  return (
    pr.title.toLowerCase().includes(q) ||
    `#${pr.number}` === q ||
    String(pr.number) === q ||
    pr.author.login.toLowerCase().includes(q) ||
    pr.headRef.toLowerCase().includes(q)
  );
}

/// Classify every open PR that passes the filters. Within a bucket the
/// most recently updated PR comes first, except "stale" which shows
/// the oldest first.
export function buildReviewItems(
  prs: PullRequestSummary[],
  opts: ReviewOptions,
): ReviewItem[] {
  const items = prs
    .filter((pr) => pr.state === "open")
    .filter((pr) => !(opts.hideDrafts && pr.draft))
    .filter((pr) => matchesText(pr, opts.text))
    .map((pr) => ({
      pr,
      bucket: classify(pr, opts.me, opts.nowMs, opts.staleDays),
      stale: isStale(pr, opts.nowMs, opts.staleDays),
      linkedIssues: linkedIssueNumbers(pr),
    }));
  const rank = (b: AttentionBucket) => BUCKET_ORDER.indexOf(b);
  return items.sort((a, b) => {
    const byBucket = rank(a.bucket) - rank(b.bucket);
    if (byBucket !== 0) return byBucket;
    const ta = Date.parse(a.pr.updatedAt) || 0;
    const tb = Date.parse(b.pr.updatedAt) || 0;
    return a.bucket === "stale" ? ta - tb : tb - ta;
  });
}

/// Group items by bucket, keeping `BUCKET_ORDER` and dropping empties.
export function groupByBucket(
  items: ReviewItem[],
): Array<{ bucket: AttentionBucket; items: ReviewItem[] }> {
  return BUCKET_ORDER.map((bucket) => ({
    bucket,
    items: items.filter((i) => i.bucket === bucket),
  })).filter((g) => g.items.length > 0);
}

export interface LinkedIssue {
  number: number;
  /// `null` when the issue isn't in the fetched issue list (closed,
  /// on another page, or not an issue at all).
  issue: IssueSummary | null;
  prNumbers: number[];
}

/// Issues referenced by the listed PRs, with the PRs that point at
/// each. Open issues first, then by number.
export function linkedIssues(items: ReviewItem[], issues: IssueSummary[]): LinkedIssue[] {
  const byNumber = new Map<number, number[]>();
  for (const item of items) {
    for (const n of item.linkedIssues) {
      const list = byNumber.get(n) ?? [];
      list.push(item.pr.number);
      byNumber.set(n, list);
    }
  }
  const known = new Map(issues.map((i) => [i.number, i]));
  return [...byNumber.entries()]
    .map(([number, prNumbers]) => ({
      number,
      issue: known.get(number) ?? null,
      prNumbers: prNumbers.sort((a, b) => a - b),
    }))
    .sort((a, b) => {
      const openA = a.issue?.state === "open" ? 0 : 1;
      const openB = b.issue?.state === "open" ? 0 : 1;
      return openA - openB || a.number - b.number;
    });
}

/// One-line summary for the status bar, e.g.
/// "2 waiting for your review · 1 ready to merge · 3 stale".
export function summaryLine(items: ReviewItem[]): string {
  const count = (b: AttentionBucket) => items.filter((i) => i.bucket === b).length;
  const stale = items.filter((i) => i.stale).length;
  const parts: string[] = [];
  const review = count("needsMyReview");
  if (review > 0) parts.push(`${review} waiting for your review`);
  const changes = count("changesRequested");
  if (changes > 0) parts.push(`${changes} with changes requested`);
  const ready = count("readyToMerge");
  if (ready > 0) parts.push(`${ready} ready to merge`);
  if (stale > 0) parts.push(`${stale} stale`);
  if (parts.length === 0) {
    return items.length === 0 ? "No open pull requests" : "Nothing needs you right now";
  }
  return parts.join(" · ");
}

/// "3d ago"-style label for an ISO-8601 time, relative to `nowMs`.
export function relativeTime(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(mo / 12)}y ago`;
}
