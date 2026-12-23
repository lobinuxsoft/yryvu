// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, type JSX, Show } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";

import {
  supportsDraftToggle,
  supportsRequestChanges,
  type PrActionVerb,
  type ReviewEvent,
} from "../../ipc";
import { CiBadge, ReviewBadge } from "../LeftSidebar/pullRequestBadges";
import { UserAvatarCluster } from "../LeftSidebar/pullRequestChips";
import { Tooltip } from "../Tooltip";
import { relativeTime, type ReviewItem } from "./model";

interface Props {
  item: ReviewItem;
  integrationType: string;
  /// Signed-in login, or `null` when unknown.
  me: string | null;
  nowMs: number;
  /// True while an action on this row is running.
  busy: boolean;
  error: string | null;
  onOpen: () => void;
  onOpenIssue: (number: number) => void;
  onReview: (event: ReviewEvent) => void;
  onAction: (verb: PrActionVerb) => void;
}

/// One pull request in the review view (#99): what it is, where it
/// stands, and the actions a reviewer takes on it.
export function ReviewRow(props: Props): JSX.Element {
  const pr = () => props.item.pr;
  const mine = () =>
    props.me !== null && pr().author.login.toLowerCase() === props.me.toLowerCase();
  // Providers refuse a review verdict on your own PR.
  const canVerdict = () => !mine() && !pr().draft;

  return (
    <div class="pr-review__row" data-busy={props.busy ? "true" : "false"}>
      <div class="pr-review__row-main">
        <Show when={pr().author.avatarUrl}>
          <img
            class="pr-review__avatar"
            src={pr().author.avatarUrl}
            alt={pr().author.login}
            loading="lazy"
          />
        </Show>
        <span class="pr-review__number">#{pr().number}</span>
        <Tooltip text="Open pull request detail">
          <button type="button" class="pr-review__title" onClick={() => props.onOpen()}>
            {pr().title}
          </button>
        </Tooltip>
        <Show when={pr().draft}>
          <span class="pr-review__tag" data-kind="draft">
            draft
          </span>
        </Show>
        <Show when={props.item.stale && props.item.bucket !== "stale"}>
          <span class="pr-review__tag" data-kind="stale">
            stale
          </span>
        </Show>
        <ReviewBadge decision={pr().reviewDecision} />
        <CiBadge status={pr().ciStatus} />
        <span class="pr-review__meta">
          {pr().author.login} · updated {relativeTime(pr().updatedAt, props.nowMs)}
        </span>
      </div>
      <div class="pr-review__row-sub">
        <code class="pr-review__branch">
          {pr().headRef} → {pr().baseRef}
        </code>
        <For each={props.item.linkedIssues}>
          {(n) => (
            <Tooltip text={`Open issue #${n}`}>
              <button
                type="button"
                class="pr-review__issue-chip"
                onClick={() => props.onOpenIssue(n)}
              >
                #{n}
              </button>
            </Tooltip>
          )}
        </For>
        <UserAvatarCluster users={pr().requestedReviewers} kind="reviewers" />
        <span class="pr-review__spacer" />
        <div class="pr-review__actions">
          <Show when={canVerdict()}>
            <button
              type="button"
              class="pr-review__action"
              data-tone="positive"
              disabled={props.busy}
              onClick={() => props.onReview("approve")}
            >
              Approve
            </button>
            <Show when={supportsRequestChanges(props.integrationType)}>
              <button
                type="button"
                class="pr-review__action"
                data-tone="negative"
                disabled={props.busy}
                onClick={() => props.onReview("requestChanges")}
              >
                Request changes
              </button>
            </Show>
          </Show>
          <button
            type="button"
            class="pr-review__action"
            disabled={props.busy}
            onClick={() => props.onReview("comment")}
          >
            Comment
          </button>
          <Show when={supportsDraftToggle(props.integrationType)}>
            <button
              type="button"
              class="pr-review__action"
              disabled={props.busy}
              onClick={() =>
                props.onAction(pr().draft ? "markReadyForReview" : "convertToDraft")
              }
            >
              {pr().draft ? "Mark ready" : "Convert to draft"}
            </button>
          </Show>
          <Tooltip text="Open pull request in browser">
            <button
              type="button"
              class="pr-review__action"
              aria-label="Open pull request in browser"
              onClick={() => void openUrl(pr().htmlUrl)}
            >
              ↗
            </button>
          </Tooltip>
        </div>
      </div>
      <Show when={props.error}>
        {(err) => <p class="pr-review__row-error">{err()}</p>}
      </Show>
    </div>
  );
}
