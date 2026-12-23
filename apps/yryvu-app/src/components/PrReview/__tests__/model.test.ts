// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import type { IssueSummary, PullRequestSummary, UserInfo } from "../../../ipc";
import {
  buildReviewItems,
  classify,
  groupByBucket,
  isStale,
  linkedIssueNumbers,
  linkedIssues,
  relativeTime,
  summaryLine,
} from "../model";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function user(login: string): UserInfo {
  return { login, displayName: login, avatarUrl: "" };
}

function pr(over: Partial<PullRequestSummary> = {}): PullRequestSummary {
  return {
    number: 10,
    title: "Add a thing",
    state: "open",
    draft: false,
    author: user("alice"),
    createdAt: new Date(NOW - 3 * DAY).toISOString(),
    updatedAt: new Date(NOW - DAY).toISOString(),
    htmlUrl: "https://example.com/pr/10",
    baseRef: "development",
    headRef: "feature/thing",
    headSha: "abc",
    labels: [],
    assignees: [],
    requestedReviewers: [],
    reviewDecision: null,
    ciStatus: null,
    ...over,
  };
}

function issue(number: number, state: "open" | "closed" = "open"): IssueSummary {
  return {
    number,
    title: `Issue ${number}`,
    state,
    author: user("carol"),
    createdAt: "",
    updatedAt: "",
    htmlUrl: "",
    labels: [],
    assignees: [],
    comments: 0,
  };
}

describe("classify", () => {
  it("puts PRs that ask me for a review first", () => {
    const p = pr({ requestedReviewers: [user("Me")] });
    expect(classify(p, "me", NOW, 14)).toBe("needsMyReview");
  });

  it("skips drafts and my own PRs for the review bucket", () => {
    expect(classify(pr({ draft: true, requestedReviewers: [user("me")] }), "me", NOW, 14)).not.toBe(
      "needsMyReview",
    );
    expect(
      classify(pr({ author: user("me"), requestedReviewers: [user("me")] }), "me", NOW, 14),
    ).toBe("mine");
  });

  it("flags changes requested on my PRs", () => {
    const p = pr({ author: user("me"), reviewDecision: "changes_requested" });
    expect(classify(p, "me", NOW, 14)).toBe("changesRequested");
  });

  it("treats approved PRs with no failing CI as ready to merge", () => {
    expect(classify(pr({ reviewDecision: "approved", ciStatus: "success" }), "me", NOW, 14)).toBe(
      "readyToMerge",
    );
    expect(classify(pr({ reviewDecision: "approved", ciStatus: "failure" }), "me", NOW, 14)).toBe(
      "other",
    );
  });

  it("falls back to assigned, mine, stale, other", () => {
    expect(classify(pr({ assignees: [user("me")] }), "me", NOW, 14)).toBe("assignedToMe");
    expect(classify(pr({ author: user("me") }), "me", NOW, 14)).toBe("mine");
    const old = pr({ updatedAt: new Date(NOW - 20 * DAY).toISOString() });
    expect(classify(old, "me", NOW, 14)).toBe("stale");
    expect(classify(pr(), "me", NOW, 14)).toBe("other");
  });

  it("works without knowing who I am", () => {
    expect(classify(pr({ requestedReviewers: [user("me")] }), null, NOW, 14)).toBe("other");
  });
});

describe("isStale", () => {
  it("compares the last update against the threshold", () => {
    expect(isStale(pr({ updatedAt: new Date(NOW - 7 * DAY).toISOString() }), NOW, 7)).toBe(true);
    expect(isStale(pr({ updatedAt: new Date(NOW - 6 * DAY).toISOString() }), NOW, 7)).toBe(false);
    expect(isStale(pr({ updatedAt: "not a date" }), NOW, 7)).toBe(false);
  });
});

describe("linkedIssueNumbers", () => {
  it("reads issue numbers from the title and branch", () => {
    expect(linkedIssueNumbers(pr({ title: "fix: crash (#42)", headRef: "574-in-app-updater" }))).toEqual([
      42, 574,
    ]);
    expect(linkedIssueNumbers(pr({ headRef: "fix/issue-7-typo" }))).toEqual([7]);
    expect(linkedIssueNumbers(pr({ headRef: "claude/project-thread-x2hyyi" }))).toEqual([]);
  });

  it("ignores the PR's own number and HTML entities", () => {
    expect(linkedIssueNumbers(pr({ number: 10, title: "Follow up #10 &#39;quotes&#39;" }))).toEqual(
      [],
    );
  });
});

describe("buildReviewItems", () => {
  const base = { me: "me", nowMs: NOW, staleDays: 14, hideDrafts: false, text: "" };

  it("keeps only open PRs and orders by bucket", () => {
    const items = buildReviewItems(
      [
        pr({ number: 1 }),
        pr({ number: 2, requestedReviewers: [user("me")] }),
        pr({ number: 3, state: "merged" }),
      ],
      base,
    );
    expect(items.map((i) => i.pr.number)).toEqual([2, 1]);
  });

  it("filters drafts and text", () => {
    const prs = [pr({ number: 1, draft: true }), pr({ number: 2, title: "Panel" })];
    expect(buildReviewItems(prs, { ...base, hideDrafts: true }).map((i) => i.pr.number)).toEqual([2]);
    expect(buildReviewItems(prs, { ...base, text: "panel" }).map((i) => i.pr.number)).toEqual([2]);
    expect(buildReviewItems(prs, { ...base, text: "#1" }).map((i) => i.pr.number)).toEqual([1]);
  });

  it("groups and summarises", () => {
    const items = buildReviewItems(
      [
        pr({ number: 1, requestedReviewers: [user("me")] }),
        pr({ number: 2, reviewDecision: "approved" }),
        pr({ number: 3, updatedAt: new Date(NOW - 30 * DAY).toISOString() }),
      ],
      base,
    );
    expect(groupByBucket(items).map((g) => g.bucket)).toEqual([
      "needsMyReview",
      "readyToMerge",
      "stale",
    ]);
    expect(summaryLine(items)).toBe("1 waiting for your review · 1 ready to merge · 1 stale");
    expect(summaryLine([])).toBe("No open pull requests");
  });
});

describe("linkedIssues", () => {
  it("joins referenced numbers with the issue list", () => {
    const items = buildReviewItems(
      [pr({ number: 5, title: "Fix #3" }), pr({ number: 6, headRef: "3-more" }), pr({ number: 7, title: "#9" })],
      { me: null, nowMs: NOW, staleDays: 14, hideDrafts: false, text: "" },
    );
    const linked = linkedIssues(items, [issue(3), issue(9, "closed")]);
    expect(linked.map((l) => [l.number, l.prNumbers])).toEqual([
      [3, [5, 6]],
      [9, [7]],
    ]);
    expect(linked[0].issue?.title).toBe("Issue 3");
  });
});

describe("relativeTime", () => {
  it("formats short and long gaps", () => {
    expect(relativeTime(new Date(NOW - 30 * 1000).toISOString(), NOW)).toBe("just now");
    expect(relativeTime(new Date(NOW - 3 * DAY).toISOString(), NOW)).toBe("3d ago");
    expect(relativeTime("bad", NOW)).toBe("—");
  });
});
