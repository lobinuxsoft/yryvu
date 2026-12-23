// SPDX-License-Identifier: AGPL-3.0-or-later

//! Gitea / Forgejo review submission for the PR review view (#99).
//! `POST /repos/{owner}/{repo}/pulls/{n}/reviews` takes the verdict in
//! `event` (`APPROVED` / `REQUEST_CHANGES` / `COMMENT`) plus an
//! optional markdown body.

use reqwest::Method;
use serde::Serialize;

use crate::backend::BackendError;

use super::super::github::PullRequestDetail;
use super::super::http::{self, GITEA_QUIRKS};
use super::super::types::ReviewEvent;
use super::api_base;

/// Wire name Gitea expects in the review `event` field.
fn event_name(event: ReviewEvent) -> &'static str {
    match event {
        ReviewEvent::Approve => "APPROVED",
        ReviewEvent::RequestChanges => "REQUEST_CHANGES",
        ReviewEvent::Comment => "COMMENT",
    }
}

#[derive(Debug, Serialize)]
struct ReviewBody<'a> {
    event: &'static str,
    body: &'a str,
}

/// Submit a review on PR `number`. Returns the refreshed detail.
pub async fn submit_review(
    token: &str,
    hostname: Option<&str>,
    owner: &str,
    repo: &str,
    number: u64,
    event: ReviewEvent,
    body: &str,
) -> Result<PullRequestDetail, BackendError> {
    let url = format!(
        "{}/repos/{owner}/{repo}/pulls/{number}/reviews",
        api_base(hostname)?
    );
    let client = http::client()?;
    let req =
        http::authed(&client, Method::POST, &url, token, "application/json").json(&ReviewBody {
            event: event_name(event),
            body,
        });
    let _ = http::execute(req, GITEA_QUIRKS).await?;
    super::detail::get_pr_detail(token, hostname, owner, repo, number).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn event_names_match_gitea_enum() {
        assert_eq!(event_name(ReviewEvent::Approve), "APPROVED");
        assert_eq!(event_name(ReviewEvent::RequestChanges), "REQUEST_CHANGES");
        assert_eq!(event_name(ReviewEvent::Comment), "COMMENT");
    }
}
