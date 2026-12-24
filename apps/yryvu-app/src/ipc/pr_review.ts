// SPDX-License-Identifier: AGPL-3.0-or-later

import { invokeProvider } from "./integrations/cancellable";

import type { UserInfo } from "./integrationStorage";
import type { PullRequestDetail } from "./pr_detail";

/// Review verdict (#99). Matches the backend `ReviewEvent` enum.
/// GitLab has no "request changes" verdict in its API, so the UI
/// hides that action there (see `supportsRequestChanges`).
export type ReviewEvent = "approve" | "requestChanges" | "comment";

/// Whether the provider can take a "request changes" review.
export function supportsRequestChanges(integrationType: string): boolean {
  return !integrationType.startsWith("gitlab");
}

/// Whether the provider can flip a PR's draft flag from here. Gitea
/// encodes drafts as a title prefix, which the backend doesn't edit.
export function supportsDraftToggle(integrationType: string): boolean {
  return !integrationType.startsWith("gitea");
}

/// Submit a review on a PR / MR. `body` is required for
/// `requestChanges` and `comment`; optional for `approve`. Returns
/// the refreshed detail.
export function integrationSubmitPrReview(
  integrationType: string,
  owner: string,
  repo: string,
  number: number,
  event: ReviewEvent,
  body: string,
): Promise<PullRequestDetail> {
  return invokeProvider<PullRequestDetail>("integration_submit_pr_review", {
    integrationType,
    owner,
    repo,
    number,
    event,
    body: body.trim() === "" ? null : body,
  });
}

/// The account the stored token for `integrationType` signs in as.
export function integrationCurrentUser(integrationType: string): Promise<UserInfo> {
  return invokeProvider<UserInfo>("integration_current_user", { integrationType });
}
