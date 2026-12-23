// SPDX-License-Identifier: AGPL-3.0-or-later

//! GitLab review-side mutations for the PR review view (#99).
//!
//! GitLab has no single "submit review" endpoint like GitHub / Gitea:
//!
//! - an approval is `POST /merge_requests/:iid/approve` (an optional
//!   note carries the message, since `approve` takes no text);
//! - a comment is a plain note on the MR;
//! - "request changes" has no REST verdict, so it is refused with a
//!   clear message and the UI hides the button on GitLab.

use reqwest::Method;
use serde::Serialize;

use crate::backend::BackendError;

use super::super::github::PullRequestDetail;
use super::super::http::{self, GITLAB_QUIRKS};
use super::super::types::ReviewEvent;
use super::detail::{get_mr_detail, project_path, rest_base};

#[derive(Debug, Serialize)]
struct NoteBody<'a> {
    body: &'a str,
}

/// Submit a review verdict on MR `iid`. Returns the refreshed detail.
pub async fn submit_review(
    token: &str,
    hostname: Option<&str>,
    owner: &str,
    repo: &str,
    iid: u64,
    event: ReviewEvent,
    body: &str,
) -> Result<PullRequestDetail, BackendError> {
    let base = rest_base(hostname)?;
    let mr = format!(
        "{base}/projects/{}/merge_requests/{iid}",
        project_path(owner, repo)
    );
    let client = http::client()?;
    match event {
        ReviewEvent::RequestChanges => {
            return Err(BackendError::NotImplemented(
                "GitLab's API has no \"request changes\" review; leave a comment instead",
            ));
        }
        ReviewEvent::Approve => {
            let req = http::authed(
                &client,
                Method::POST,
                &format!("{mr}/approve"),
                token,
                "application/json",
            );
            let _ = http::execute(req, GITLAB_QUIRKS).await?;
        }
        ReviewEvent::Comment => {}
    }
    if !body.trim().is_empty() {
        let req = http::authed(
            &client,
            Method::POST,
            &format!("{mr}/notes"),
            token,
            "application/json",
        )
        .json(&NoteBody { body });
        let _ = http::execute(req, GITLAB_QUIRKS).await?;
    }
    get_mr_detail(token, hostname, owner, repo, iid).await
}
