// SPDX-License-Identifier: AGPL-3.0-or-later

import { createMemo, createSignal, For, type JSX, Match, Show, Switch } from "solid-js";

import { integrationPrAction, type PrActionVerb, type ReviewEvent } from "../../ipc";
import { openIssueDetail } from "../../state/issue-detail";
import { openPrDetail } from "../../state/pr-detail";
import {
  closePrReview,
  prReview,
  refetchPrReview,
  reviewHideDrafts,
  reviewStaleDays,
  reviewText,
  setReviewHideDrafts,
  setReviewStaleDays,
  setReviewText,
  type PrReviewResult,
  type ReviewContext,
} from "../../state/pr-review";
import { InlineConnectCta } from "../CallToActions/InlineConnectCta";
import { Tooltip } from "../Tooltip";
import {
  BUCKET_TITLES,
  buildReviewItems,
  groupByBucket,
  linkedIssues,
  STALE_DAY_OPTIONS,
  summaryLine,
  type ReviewItem,
} from "./model";
import { ReviewActionDialog, type ReviewTarget } from "./ReviewActionDialog";
import { ReviewRow } from "./ReviewRow";

type Ready = Extract<PrReviewResult, { kind: "ready" }>;

/**
 * Per-repo pull request review view (#99). Replaces the graph in the
 * main area and sorts the repo's open PRs by what needs you: reviews
 * waiting on you, changes requested on yours, approved PRs ready to
 * merge, then the rest, with stale ones called out. Each row carries
 * the reviewer actions (approve / request changes / comment / draft
 * toggle). Only the current repo — no cross-repo aggregation.
 */
export function PrReviewPanel(): JSX.Element {
  const [nowMs, setNowMs] = createSignal(Date.now());
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = createSignal<{ target: ReviewTarget; event: ReviewEvent } | null>(
    null,
  );
  const [busyRow, setBusyRow] = createSignal<number | null>(null);
  const [rowError, setRowError] = createSignal<{ number: number; message: string } | null>(null);

  const ready = (): Ready | null => {
    const r = prReview();
    return r?.kind === "ready" ? r : null;
  };
  const me = () => ready()?.me?.login ?? null;

  const items = createMemo<ReviewItem[]>(() => {
    const r = ready();
    if (!r) return [];
    return buildReviewItems(r.prs, {
      me: me(),
      nowMs: nowMs(),
      staleDays: reviewStaleDays(),
      hideDrafts: reviewHideDrafts(),
      text: reviewText(),
    });
  });
  const groups = () => groupByBucket(items());
  const linked = () => linkedIssues(items(), ready()?.issues ?? []);

  const refresh = () => {
    setNowMs(Date.now());
    void refetchPrReview();
  };

  const toggleSection = (key: string) => {
    const next = new Set(collapsed());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setCollapsed(next);
  };

  const openPr = (ctx: ReviewContext, item: ReviewItem) =>
    openPrDetail(
      {
        integrationType: ctx.integrationType,
        owner: ctx.owner,
        repo: ctx.repo,
        number: item.pr.number,
        headSha: item.pr.headSha,
      },
      "prReview",
    );

  const openIssue = (ctx: ReviewContext, number: number) =>
    openIssueDetail({ ...ctx, number }, "prReview");

  async function runAction(ctx: ReviewContext, number: number, verb: PrActionVerb) {
    setBusyRow(number);
    setRowError(null);
    try {
      await integrationPrAction(ctx.integrationType, ctx.owner, ctx.repo, number, verb);
      refresh();
    } catch (err) {
      setRowError({ number, message: String(err) });
    } finally {
      setBusyRow(null);
    }
  }

  const section = (key: string, title: string, count: number, body: () => JSX.Element) => (
    <section class="pr-review__section" data-collapsed={collapsed().has(key) ? "true" : "false"}>
      <button
        type="button"
        class="pr-review__section-header"
        aria-expanded={!collapsed().has(key)}
        onClick={() => toggleSection(key)}
      >
        <span class="pr-review__caret">›</span>
        <span class="pr-review__section-title">{title}</span>
        <span class="pr-review__count">{count}</span>
      </button>
      <Show when={!collapsed().has(key)}>{body()}</Show>
    </section>
  );

  return (
    <div class="pr-review">
      <header class="pr-review__header">
        <Tooltip text="Back to the graph">
          <button type="button" class="pr-review__back" onClick={closePrReview}>
            ← Back
          </button>
        </Tooltip>
        <span class="pr-review__heading">Pull request review</span>
        <Show when={ready()}>
          {(r) => (
            <span class="pr-review__repo">
              {r().ctx.owner}/{r().ctx.repo}
            </span>
          )}
        </Show>
        <span class="pr-review__spacer" />
        <input
          class="pr-review__filter"
          type="text"
          placeholder="Filter by title, #number, author or branch…"
          value={reviewText()}
          onInput={(e) => setReviewText(e.currentTarget.value)}
          aria-label="Filter pull requests"
        />
        <label class="pr-review__control">
          Stale after
          <select
            value={String(reviewStaleDays())}
            onChange={(e) => setReviewStaleDays(Number(e.currentTarget.value))}
            aria-label="Days without activity before a pull request counts as stale"
          >
            <For each={STALE_DAY_OPTIONS}>
              {(d) => <option value={String(d)}>{d} days</option>}
            </For>
          </select>
        </label>
        <label class="pr-review__control">
          <input
            type="checkbox"
            checked={reviewHideDrafts()}
            onChange={(e) => setReviewHideDrafts(e.currentTarget.checked)}
          />
          Hide drafts
        </label>
        <Tooltip text="Reload pull requests">
          <button
            type="button"
            class="pr-review__refresh"
            disabled={prReview.loading}
            onClick={refresh}
          >
            ⟳
          </button>
        </Tooltip>
      </header>

      <Switch>
        <Match when={prReview.loading && !ready()}>
          <p class="pr-review__empty">Loading pull requests…</p>
        </Match>
        <Match when={prReview()?.kind === "no-repo"}>
          <p class="pr-review__empty">Open a repository to review its pull requests.</p>
        </Match>
        <Match when={prReview()?.kind === "unsupported-provider"}>
          <p class="pr-review__empty">
            The review view supports GitHub, GitLab and Gitea / Forgejo repositories.
          </p>
        </Match>
        <Match when={prReview()?.kind === "bare-or-unparseable"}>
          <p class="pr-review__empty">This repository has no recognisable origin remote.</p>
        </Match>
        <Match when={prReview()?.kind === "not-connected"}>
          <div class="pr-review__empty">
            <InlineConnectCta kind="pull-requests" />
          </div>
        </Match>
        <Match when={prReview()?.kind === "error"}>
          <p class="pr-review__empty pr-review__empty--error">
            {(prReview() as { kind: "error"; detail: string }).detail}
          </p>
        </Match>
        <Match when={ready()}>
          {(r) => (
            <>
              <div class="pr-review__status">
                <span>{summaryLine(items())}</span>
                <span class="pr-review__spacer" />
                <span class="pr-review__whoami">
                  {r().me
                    ? `Signed in as ${r().me!.login}`
                    : "Couldn't tell which account you use, so personal groups are hidden"}
                </span>
              </div>
              <div class="pr-review__body">
                <Show
                  when={items().length > 0}
                  fallback={
                    <p class="pr-review__empty">
                      {r().prs.length === 0
                        ? "No open pull requests in this repository."
                        : "No pull requests match the current filter."}
                    </p>
                  }
                >
                  <For each={groups()}>
                    {(g) =>
                      section(g.bucket, BUCKET_TITLES[g.bucket], g.items.length, () => (
                        <For each={g.items}>
                          {(item) => (
                            <ReviewRow
                              item={item}
                              integrationType={r().ctx.integrationType}
                              me={me()}
                              nowMs={nowMs()}
                              busy={busyRow() === item.pr.number}
                              error={
                                rowError()?.number === item.pr.number
                                  ? rowError()!.message
                                  : null
                              }
                              onOpen={() => openPr(r().ctx, item)}
                              onOpenIssue={(n) => openIssue(r().ctx, n)}
                              onReview={(event) =>
                                setDialog({
                                  target: {
                                    ...r().ctx,
                                    number: item.pr.number,
                                    title: item.pr.title,
                                  },
                                  event,
                                })
                              }
                              onAction={(verb) => void runAction(r().ctx, item.pr.number, verb)}
                            />
                          )}
                        </For>
                      ))
                    }
                  </For>
                  <Show when={linked().length > 0}>
                    {section("linkedIssues", "Linked issues", linked().length, () => (
                      <For each={linked()}>
                        {(l) => (
                          <div class="pr-review__issue-row">
                            <button
                              type="button"
                              class="pr-review__title"
                              onClick={() => openIssue(r().ctx, l.number)}
                            >
                              #{l.number} {l.issue?.title ?? "(not in the open issue list)"}
                            </button>
                            <Show when={l.issue}>
                              {(i) => (
                                <span class="pr-review__tag" data-kind={i().state}>
                                  {i().state}
                                </span>
                              )}
                            </Show>
                            <span class="pr-review__meta">
                              linked from {l.prNumbers.map((n) => `#${n}`).join(", ")}
                            </span>
                          </div>
                        )}
                      </For>
                    ))}
                  </Show>
                </Show>
              </div>
            </>
          )}
        </Match>
      </Switch>

      <ReviewActionDialog
        target={dialog()?.target ?? null}
        event={dialog()?.event ?? "comment"}
        onClose={() => setDialog(null)}
        onDone={() => refresh()}
      />
    </div>
  );
}
