// SPDX-License-Identifier: AGPL-3.0-or-later

//! Tauri commands behind the per-repo PR review view (#99):
//!
//! - [`integration_submit_pr_review`] — approve / request changes /
//!   comment on a PR, routed by provider family.
//! - [`integration_current_user`] — the signed-in user of an
//!   integration, so the review view can tell which PRs wait on them.
//!   The frontend never holds the token, so it can't run preflight
//!   itself.

use crate::integrations::cancel::cancellable;
use tauri::AppHandle;

use crate::integrations::{self, PullRequestDetail, ReviewEvent, UserInfo};

use super::integration_routing::ProviderFamily;
use super::pr_detail::{load_auth, pick_hostname};

/// Check the review text before any request leaves the machine:
/// GitHub and Gitea refuse an empty body for anything but an approval.
fn validate_review(event: ReviewEvent, body: &str) -> Result<(), String> {
    if event.requires_body() && body.trim().is_empty() {
        return Err("a comment is required for this review".to_string());
    }
    Ok(())
}

/// Submit a review on PR / MR `number`. `event` is
/// `approve | requestChanges | comment`; `body` is the markdown
/// message (optional for approvals). Returns the refreshed detail.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn integration_submit_pr_review(
    app: AppHandle,
    profile_id: Option<String>,
    integration_type: String,
    owner: String,
    repo: String,
    number: u64,
    event: ReviewEvent,
    body: Option<String>,
    op_id: Option<String>,
) -> Result<PullRequestDetail, String> {
    cancellable(
        op_id,
        integration_submit_pr_review_inner(
            app,
            profile_id,
            integration_type,
            owner,
            repo,
            number,
            event,
            body,
        ),
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn integration_submit_pr_review_inner(
    app: AppHandle,
    profile_id: Option<String>,
    integration_type: String,
    owner: String,
    repo: String,
    number: u64,
    event: ReviewEvent,
    body: Option<String>,
) -> Result<PullRequestDetail, String> {
    let body = body.unwrap_or_default();
    validate_review(event, &body)?;
    let auth = load_auth(&app, profile_id, integration_type.clone()).await?;
    let hostname = pick_hostname(&integration_type, &auth);
    let host = hostname.as_deref();
    let token = auth.token.as_str();
    let result = match ProviderFamily::from_integration_type(&integration_type) {
        ProviderFamily::Github => {
            integrations::github_submit_review(token, host, &owner, &repo, number, event, &body)
                .await
        }
        ProviderFamily::Gitlab => {
            integrations::gitlab_submit_review(token, host, &owner, &repo, number, event, &body)
                .await
        }
        ProviderFamily::Gitea => {
            integrations::gitea_submit_review(token, host, &owner, &repo, number, event, &body)
                .await
        }
        _ => {
            return Err(format!(
                "PR reviews are not implemented for provider '{integration_type}'"
            ))
        }
    };
    result.map_err(|e| e.to_string())
}

/// The account the stored token signs in as, via the provider's
/// preflight call.
#[tauri::command]
pub async fn integration_current_user(
    app: AppHandle,
    profile_id: Option<String>,
    integration_type: String,
    op_id: Option<String>,
) -> Result<UserInfo, String> {
    cancellable(
        op_id,
        integration_current_user_inner(app, profile_id, integration_type),
    )
    .await
}

async fn integration_current_user_inner(
    app: AppHandle,
    profile_id: Option<String>,
    integration_type: String,
) -> Result<UserInfo, String> {
    let auth = load_auth(&app, profile_id, integration_type.clone()).await?;
    let hostname = pick_hostname(&integration_type, &auth);
    integrations::preflight(&integration_type, &auth.token, hostname.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn approval_needs_no_body() {
        assert!(validate_review(ReviewEvent::Approve, "").is_ok());
    }

    #[test]
    fn request_changes_and_comment_need_a_body() {
        assert!(validate_review(ReviewEvent::RequestChanges, "  ").is_err());
        assert!(validate_review(ReviewEvent::Comment, "").is_err());
        assert!(validate_review(ReviewEvent::Comment, "nit").is_ok());
    }
}
