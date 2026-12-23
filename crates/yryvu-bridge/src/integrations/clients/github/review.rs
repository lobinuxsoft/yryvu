// SPDX-License-Identifier: AGPL-3.0-or-later

//! GitHub review-side mutations for the PR review view (#99):
//!
//! - [`submit_review`] — approve / request changes / comment through
//!   `POST /pulls/{n}/reviews`.
//! - [`set_draft`] — convert to draft / mark ready for review. GitHub's
//!   REST `PATCH /pulls/{n}` accepts no `draft` field (it silently
//!   ignores it), so the toggle goes through the GraphQL mutations
//!   `convertPullRequestToDraft` / `markPullRequestReadyForReview`,
//!   keyed by the PR's `node_id`.

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::backend::BackendError;

use super::super::http::{self, GITHUB_PATCH_QUIRKS};
use super::super::types::ReviewEvent;
use super::detail::{get_pr_detail, PullRequestDetail};
use super::detail_raw::GhPullDetail;
use super::{api_base, graphql_endpoint};

/// Wire name GitHub expects in the review `event` field.
fn event_name(event: ReviewEvent) -> &'static str {
    match event {
        ReviewEvent::Approve => "APPROVE",
        ReviewEvent::RequestChanges => "REQUEST_CHANGES",
        ReviewEvent::Comment => "COMMENT",
    }
}

#[derive(Debug, Serialize)]
struct ReviewBody<'a> {
    event: &'static str,
    #[serde(skip_serializing_if = "str::is_empty")]
    body: &'a str,
}

/// Submit a review on PR `number`. `body` may be empty only for an
/// approval (the command layer enforces that before calling). Returns
/// the refreshed detail so the caller updates in one round-trip.
pub async fn submit_review(
    token: &str,
    hostname: Option<&str>,
    owner: &str,
    repo: &str,
    number: u64,
    event: ReviewEvent,
    body: &str,
) -> Result<PullRequestDetail, BackendError> {
    let base = api_base(hostname)?;
    let url = format!("{base}/repos/{owner}/{repo}/pulls/{number}/reviews");
    let payload = ReviewBody {
        event: event_name(event),
        body,
    };
    let client = http::client()?;
    let req = http::authed(
        &client,
        Method::POST,
        &url,
        token,
        "application/vnd.github.v3+json",
    )
    .json(&payload);
    let _ = http::execute(req, GITHUB_PATCH_QUIRKS).await?;
    get_pr_detail(token, hostname, owner, repo, number).await
}

/// GraphQL document for the draft toggle. `draft == true` converts an
/// open PR to a draft; `false` marks a draft ready for review.
fn draft_mutation(draft: bool) -> &'static str {
    if draft {
        "mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { clientMutationId } }"
    } else {
        "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId } }"
    }
}

#[derive(Debug, Deserialize)]
struct MutationResp {
    #[serde(default)]
    errors: Option<Vec<MutationError>>,
}

#[derive(Debug, Deserialize)]
struct MutationError {
    message: String,
}

/// Turn GraphQL's 200-with-`errors` envelope into a hard failure.
fn check_errors(resp: MutationResp) -> Result<(), BackendError> {
    match resp.errors {
        Some(errors) if !errors.is_empty() => Err(BackendError::NetworkError {
            detail: format!(
                "GraphQL errors: {}",
                errors
                    .iter()
                    .map(|e| e.message.as_str())
                    .collect::<Vec<_>>()
                    .join("; ")
            ),
        }),
        _ => Ok(()),
    }
}

/// Flip the draft flag of PR `number` through GraphQL. Reads the PR
/// first for its `node_id`, runs the mutation, then returns the
/// refreshed detail.
pub async fn set_draft(
    token: &str,
    hostname: Option<&str>,
    owner: &str,
    repo: &str,
    number: u64,
    draft: bool,
) -> Result<PullRequestDetail, BackendError> {
    let base = api_base(hostname)?;
    let client = http::client()?;
    let url = format!("{base}/repos/{owner}/{repo}/pulls/{number}");
    let req = http::authed(
        &client,
        Method::GET,
        &url,
        token,
        "application/vnd.github.v3+json",
    );
    let raw: GhPullDetail = http::execute(req, GITHUB_PATCH_QUIRKS)
        .await?
        .json()
        .await
        .map_err(|e| http::decode_error(&format!("decoding /pulls/{number} response"), e))?;
    let node_id = raw.node_id.ok_or_else(|| BackendError::NetworkError {
        detail: format!("pull request #{number} has no node_id"),
    })?;

    let endpoint = graphql_endpoint(hostname)?;
    let req = http::authed(
        &client,
        Method::POST,
        &endpoint,
        token,
        "application/vnd.github.v3+json",
    )
    .json(&json!({
        "query": draft_mutation(draft),
        "variables": { "id": node_id },
    }));
    let resp: MutationResp = http::execute(req, GITHUB_PATCH_QUIRKS)
        .await?
        .json()
        .await
        .map_err(|e| http::decode_error("decoding /graphql mutation response", e))?;
    check_errors(resp)?;
    get_pr_detail(token, hostname, owner, repo, number).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn event_names_match_github_enum() {
        assert_eq!(event_name(ReviewEvent::Approve), "APPROVE");
        assert_eq!(event_name(ReviewEvent::RequestChanges), "REQUEST_CHANGES");
        assert_eq!(event_name(ReviewEvent::Comment), "COMMENT");
    }

    #[test]
    fn empty_body_is_omitted_from_payload() {
        let v = serde_json::to_value(ReviewBody {
            event: "APPROVE",
            body: "",
        })
        .unwrap();
        assert_eq!(v, json!({ "event": "APPROVE" }));
    }

    #[test]
    fn body_is_sent_when_present() {
        let v = serde_json::to_value(ReviewBody {
            event: "COMMENT",
            body: "looks good",
        })
        .unwrap();
        assert_eq!(v["body"], "looks good");
    }

    #[test]
    fn draft_mutation_picks_the_right_field() {
        assert!(draft_mutation(true).contains("convertPullRequestToDraft"));
        assert!(draft_mutation(false).contains("markPullRequestReadyForReview"));
    }

    #[test]
    fn graphql_errors_become_hard_failures() {
        let resp: MutationResp =
            serde_json::from_value(json!({ "errors": [{ "message": "nope" }] })).unwrap();
        assert!(check_errors(resp).is_err());
        let ok: MutationResp = serde_json::from_value(json!({ "data": {} })).unwrap();
        assert!(check_errors(ok).is_ok());
    }
}
