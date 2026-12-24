// SPDX-License-Identifier: AGPL-3.0-or-later

//! Shared HTTP helper for every per-provider client. Centralises:
//!
//! - Status-code → [`BackendError`] mapping with per-provider quirks
//!   (rate-limit header name, scope advice on 403).
//! - The `reqwest::Client` builder so the User-Agent + TLS feature
//!   choice stay consistent across providers.
//!
//! Each provider passes a [`Quirks`] table; the helper handles the
//! cross-cutting status-code logic the callsite no longer has to
//! repeat. The body is intentionally tiny — the goal is to make
//! each provider's `preflight` / `list` / `search` fit in 20 lines
//! of HTTP plumbing instead of 50.

use std::sync::LazyLock;
use std::time::Duration;

use reqwest::{header, Method, RequestBuilder, Response, StatusCode};

use crate::backend::BackendError;

/// Per-provider HTTP quirks. Each provider knows its rate-limit
/// header name + what to advise users when 403 hits.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Quirks {
    /// Header carrying the unix-epoch reset timestamp. GitHub uses
    /// `x-ratelimit-reset`; GitLab uses `ratelimit-reset` (RFC 9239).
    pub rate_limit_reset_header: &'static str,
    /// Header reporting how many calls remain before rate-limit
    /// kicks in. Only used to disambiguate 403 → RateLimited vs
    /// 403 → InvalidToken; some providers (GitLab) don't expose it,
    /// in which case we map 403 directly per `forbidden_kind`.
    pub rate_limit_remaining_header: Option<&'static str>,
    /// What 403 means absent a rate-limit signal.
    pub forbidden_kind: ForbiddenKind,
}

/// Disposition for a 403 response when the rate-limit signal is
/// absent or doesn't indicate exhaustion.
#[derive(Debug, Clone, Copy)]
pub(crate) enum ForbiddenKind {
    /// Most likely an invalid token (scope-revoked / wrong audience).
    InvalidToken,
    /// Token authenticated but lacks the required scope; surface
    /// with the canonical advice string.
    InsufficientScopes {
        granted: &'static str,
        required: &'static str,
    },
}

pub(crate) const USER_AGENT: &str = "yryvu";

pub(crate) const GITHUB_QUIRKS: Quirks = Quirks {
    rate_limit_reset_header: "x-ratelimit-reset",
    rate_limit_remaining_header: Some("x-ratelimit-remaining"),
    forbidden_kind: ForbiddenKind::InvalidToken,
};

pub(crate) const GITLAB_QUIRKS: Quirks = Quirks {
    rate_limit_reset_header: "ratelimit-reset",
    rate_limit_remaining_header: None,
    forbidden_kind: ForbiddenKind::InsufficientScopes {
        granted: "unknown",
        required: "read_api",
    },
};

/// GitLab preflight (`currentUser`) only requires `read_user`; a 403
/// there means an actively rejected token, not a missing scope.
pub(crate) const GITLAB_PREFLIGHT_QUIRKS: Quirks = Quirks {
    rate_limit_reset_header: "ratelimit-reset",
    rate_limit_remaining_header: None,
    forbidden_kind: ForbiddenKind::InvalidToken,
};

pub(crate) const GITEA_QUIRKS: Quirks = Quirks {
    rate_limit_reset_header: "x-ratelimit-reset",
    rate_limit_remaining_header: None,
    forbidden_kind: ForbiddenKind::InsufficientScopes {
        granted: "unknown",
        required: "read:repository, read:user",
    },
};

/// 403 disposition specifically for GitHub PATCH mutations — almost
/// always missing the write `repo` scope, so the advice differs from
/// the read-side default.
pub(crate) const GITHUB_PATCH_QUIRKS: Quirks = Quirks {
    rate_limit_reset_header: "x-ratelimit-reset",
    rate_limit_remaining_header: Some("x-ratelimit-remaining"),
    forbidden_kind: ForbiddenKind::InsufficientScopes {
        granted: "read-only",
        required: "repo (write)",
    },
};

/// How long to wait for a provider to accept the connection.
pub(crate) const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// How long a provider may go without sending a single byte before the
/// request is dropped. This is not a cap on the whole request: a slow
/// response that keeps arriving, or a large body, is never cut, and a
/// merge that takes a while on the server only has to start answering
/// within this window. GitHub ends its own API requests at 10 s and
/// GitLab's default worker timeout is 60 s, so 2 minutes leaves room for
/// slow self-hosted Gitea and GitLab servers. Without any limit, a server
/// that accepted the connection and then went silent (or a network that
/// dropped mid-request) left the command, and the UI waiting on it,
/// hanging until the app was restarted.
pub(crate) const READ_TIMEOUT: Duration = Duration::from_secs(120);

/// One client for the whole app. Building a `reqwest::Client` loads the
/// TLS roots and starts a fresh connection pool, and every provider call
/// used to build its own, so nothing was ever reused between calls.
/// `reqwest::Client` is an `Arc` inside: cloning it shares the pool.
static CLIENT: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        .build()
        .map_err(|e| e.to_string())
});

/// The shared `reqwest::Client`, with our canonical User-Agent and
/// timeouts.
pub(crate) fn client() -> Result<reqwest::Client, BackendError> {
    CLIENT.as_ref().cloned().map_err(network_error)
}

/// Construct an authenticated request builder with the canonical
/// `Authorization: Bearer ...` + `Accept` headers. Saves the four
/// `.header(...)` lines every callsite was repeating.
pub(crate) fn authed(
    client: &reqwest::Client,
    method: Method,
    url: &str,
    token: &str,
    accept: &'static str,
) -> RequestBuilder {
    client
        .request(method, url)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::ACCEPT, accept)
}

/// Execute a request and map status codes to typed errors per
/// `quirks`. 2xx returns the response unchanged. For 4xx/5xx the
/// response body is captured and folded into the typed error so
/// providers' validation messages (GitHub `Validation Failed`,
/// GitLab `message`, etc.) reach the UI instead of a bare HTTP code.
pub(crate) async fn execute(req: RequestBuilder, quirks: Quirks) -> Result<Response, BackendError> {
    let resp = req.send().await.map_err(network_error)?;
    let status = resp.status();
    if status.is_success() {
        return Ok(resp);
    }
    // Capture header-derived metadata before consuming the body.
    let rate_reset = read_reset(&resp, quirks.rate_limit_reset_header);
    let rate_remaining = quirks
        .rate_limit_remaining_header
        .and_then(|h| resp.headers().get(h).cloned())
        .and_then(|v| v.to_str().ok().and_then(|s| s.parse::<u64>().ok()));
    let body = resp.text().await.unwrap_or_default();
    Err(map_status(
        status,
        &body,
        rate_reset,
        rate_remaining,
        quirks,
    ))
}

fn map_status(
    status: StatusCode,
    body: &str,
    rate_reset: u64,
    rate_remaining: Option<u64>,
    quirks: Quirks,
) -> BackendError {
    match status {
        StatusCode::UNAUTHORIZED => BackendError::InvalidToken,
        StatusCode::TOO_MANY_REQUESTS => BackendError::RateLimited {
            reset_at: rate_reset,
        },
        StatusCode::FORBIDDEN => map_forbidden(rate_remaining, rate_reset, quirks),
        StatusCode::NOT_FOUND => BackendError::NetworkError {
            detail: format!(
                "not found or token cannot see it (HTTP {status}){}",
                fmt_body(body)
            ),
        },
        other => BackendError::NetworkError {
            detail: format!("unexpected HTTP {other}{}", fmt_body(body)),
        },
    }
}

/// Format a response body snippet for inclusion in a network error.
/// Empty bodies are skipped; long ones are truncated so the toast /
/// log line stays readable. The leading separator hugs the prefix so
/// the empty-body case stays clean.
fn fmt_body(body: &str) -> String {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let snippet: String = trimmed.chars().take(400).collect();
    if trimmed.chars().count() > 400 {
        format!(" — {snippet}…")
    } else {
        format!(" — {snippet}")
    }
}

fn map_forbidden(rate_remaining: Option<u64>, rate_reset: u64, quirks: Quirks) -> BackendError {
    if quirks.rate_limit_remaining_header.is_some() && rate_remaining == Some(0) {
        return BackendError::RateLimited {
            reset_at: rate_reset,
        };
    }
    match quirks.forbidden_kind {
        ForbiddenKind::InvalidToken => BackendError::InvalidToken,
        ForbiddenKind::InsufficientScopes { granted, required } => {
            BackendError::InsufficientScopes {
                granted: granted.to_string(),
                required: required.to_string(),
            }
        }
    }
}

fn read_reset(resp: &Response, header_name: &str) -> u64 {
    resp.headers()
        .get(header_name)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0)
}

pub(crate) fn network_error<E: std::fmt::Display>(e: E) -> BackendError {
    BackendError::NetworkError {
        detail: e.to_string(),
    }
}

pub(crate) fn decode_error(prefix: &str, e: impl std::fmt::Display) -> BackendError {
    BackendError::NetworkError {
        detail: format!("{prefix}: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quirks_constants_consistent() {
        // Cheap sanity check that the three baseline quirks have
        // non-empty reset headers — callers depend on that for the
        // RateLimited mapping.
        assert!(!GITHUB_QUIRKS.rate_limit_reset_header.is_empty());
        assert!(!GITLAB_QUIRKS.rate_limit_reset_header.is_empty());
        assert!(!GITEA_QUIRKS.rate_limit_reset_header.is_empty());
    }
}
