// SPDX-License-Identifier: AGPL-3.0-or-later

//! GitLab API client. Mirrors the GitHub client's submodule layout
//! ([`super::github`]) — each submodule owns one API surface and
//! stays under the 400 LOC cap for production code:
//!
//! - [`preflight`] — `currentUser` GraphQL query for token validation.
//! - [`prs`] — merge-request listing (GraphQL `project.mergeRequests`).
//! - [`dsl`] — filter DSL translation to GitLab GraphQL filter args.
//! - [`search`] — filtered MR search dispatch.
//!
//! GitLab's API is GraphQL-first for the surfaces yryvu needs — the
//! REST `/projects/:id/merge_requests` endpoint omits `head_pipeline`
//! and reviewer state by default, forcing an N+1 to fill the chips +
//! badges. The GraphQL `mergeRequests` connection returns all of
//! that in a single round-trip, matching the cost profile of the
//! GitHub side's REST + enrich pattern.

mod clone_candidates;
mod comments;
mod create_pr;
mod detail;
mod detail_raw;
mod dsl;
mod issues;
mod merge;
mod preflight;
mod project_settings;
mod prs;
mod repo_metadata;
mod review;
mod search;
mod wire;

pub use clone_candidates::list_clone_candidates;
pub use comments::{create_comment, list_comments};
pub use create_pr::create_pr;
pub use detail::{
    get_mr_detail, list_mr_commits, list_mr_files, list_mr_pipelines, mr_action, MrAction,
};
pub use issues::{create_issue, get_issue_detail, list_issues};
pub use merge::{merge_mr, rebase_mr};
pub use preflight::preflight_gitlab;
pub use prs::list_mrs;
pub use repo_metadata::{list_collaborators, list_labels, list_milestones};
pub use review::submit_review;
pub use search::search_mrs;

use crate::backend::BackendError;

/// Resolve the GraphQL endpoint URL for a `.com` or self-hosted
/// GitLab. gitlab.com uses `https://gitlab.com/api/graphql`;
/// self-hosted appends `/api/graphql` to the user-supplied hostname.
pub(super) fn graphql_endpoint(hostname: Option<&str>) -> Result<String, BackendError> {
    match hostname {
        None => Ok("https://gitlab.com/api/graphql".to_string()),
        Some(h) => {
            let trimmed = h.trim_end_matches('/');
            if trimmed.is_empty() {
                return Err(BackendError::NetworkError {
                    detail: "empty hostname for self-hosted GitLab".to_string(),
                });
            }
            Ok(format!("{trimmed}/api/graphql"))
        }
    }
}

/// Fuzz entry for the GitLab wire types (#525): decode `data` as each
/// response shape and convert it, as the client does after a request.
#[cfg(feature = "fuzzing")]
pub fn fuzz_wire(data: &[u8]) {
    prs::fuzz(data);
    issues::fuzz(data);
    detail_raw::fuzz(data);
    clone_candidates::fuzz(data);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graphql_endpoint_dot_com() {
        assert_eq!(
            graphql_endpoint(None).unwrap(),
            "https://gitlab.com/api/graphql"
        );
    }

    #[test]
    fn graphql_endpoint_self_hosted_appends_path() {
        assert_eq!(
            graphql_endpoint(Some("https://gitlab.example.com")).unwrap(),
            "https://gitlab.example.com/api/graphql"
        );
    }

    #[test]
    fn graphql_endpoint_strips_trailing_slash() {
        assert_eq!(
            graphql_endpoint(Some("https://gitlab.example.com/")).unwrap(),
            "https://gitlab.example.com/api/graphql"
        );
    }

    #[test]
    fn graphql_endpoint_rejects_empty_hostname() {
        assert!(matches!(
            graphql_endpoint(Some("/")),
            Err(BackendError::NetworkError { .. })
        ));
    }
}
