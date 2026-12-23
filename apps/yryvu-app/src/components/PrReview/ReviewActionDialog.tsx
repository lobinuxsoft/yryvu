// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createSignal, type JSX, Show } from "solid-js";

import {
  integrationSubmitPrReview,
  type PullRequestDetail,
  type ReviewEvent,
} from "../../ipc";
import { Dialog } from "../Dialog";

/// The PR a review targets.
export interface ReviewTarget {
  integrationType: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
}

const TITLES: Record<ReviewEvent, string> = {
  approve: "Approve pull request",
  requestChanges: "Request changes",
  comment: "Comment on pull request",
};

const SUBMIT_LABELS: Record<ReviewEvent, string> = {
  approve: "Approve",
  requestChanges: "Request changes",
  comment: "Comment",
};

const BUSY_LABELS: Record<ReviewEvent, string> = {
  approve: "Approving…",
  requestChanges: "Requesting changes…",
  comment: "Commenting…",
};

interface Props {
  /// `null` keeps the dialog closed.
  target: ReviewTarget | null;
  event: ReviewEvent;
  onClose: () => void;
  onDone: (detail: PullRequestDetail) => void;
}

/// Review submission dialog (#99) — the per-item action modal of the
/// review view, also used by the PR detail panel. Approving takes an
/// optional message; requesting changes and commenting need one.
export function ReviewActionDialog(props: Props): JSX.Element {
  const [body, setBody] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  createEffect(() => {
    // Fresh form each time the dialog opens on a PR.
    if (props.target) {
      setBody("");
      setError(null);
      setBusy(false);
    }
  });

  const needsBody = () => props.event !== "approve";
  const canSubmit = () => !busy() && (!needsBody() || body().trim() !== "");

  async function submit() {
    const target = props.target;
    if (!target || !canSubmit()) return;
    setBusy(true);
    setError(null);
    try {
      const detail = await integrationSubmitPrReview(
        target.integrationType,
        target.owner,
        target.repo,
        target.number,
        props.event,
        body(),
      );
      props.onDone(detail);
      props.onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  // Mount the dialog only while open so its focus handling and key
  // listener start fresh each time.
  return (
    <Show when={props.target}>
    <Dialog
      open
      title={TITLES[props.event]}
      onClose={() => {
        if (!busy()) props.onClose();
      }}
      footer={
        <>
          <button
            class="dialog__btn"
            type="button"
            data-dismiss
            onClick={() => props.onClose()}
            disabled={busy()}
          >
            Cancel
          </button>
          <button
            class="dialog__btn dialog__btn--primary"
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit()}
          >
            {busy() ? BUSY_LABELS[props.event] : SUBMIT_LABELS[props.event]}
          </button>
        </>
      }
    >
      <p class="dialog__hint">
        #{props.target?.number} {props.target?.title}
      </p>
      <label class="dialog__field">
        <span class="dialog__field-label">
          {needsBody() ? "Comment" : "Comment (optional)"}
        </span>
        <textarea
          class="dialog__input pr-review__textarea"
          rows={6}
          placeholder={
            props.event === "requestChanges"
              ? "What needs to change?"
              : "Leave a comment"
          }
          value={body()}
          onInput={(e) => setBody(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submit();
          }}
        />
      </label>
      <Show when={error()}>
        {(err) => <p class="dialog__error">{err()}</p>}
      </Show>
    </Dialog>
    </Show>
  );
}
