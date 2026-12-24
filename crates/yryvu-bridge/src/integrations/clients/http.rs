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

/// How long a provider that has started answering may go silent in the
/// middle of its response before the request is dropped. This only ever
/// cuts off a server that has already answered: while a request waits for
/// the first response there is no timeout at all, and the user can cancel
/// it instead (see [`crate::integrations::cancel`]). A response that keeps
/// arriving, however slowly, is never cut.
pub(crate) const BODY_IDLE_TIMEOUT: Duration = Duration::from_secs(120);

/// One client for the whole app. Building a `reqwest::Client` loads the
/// TLS roots and starts a fresh connection pool, and every provider call
/// used to build its own, so nothing was ever reused between calls.
/// `reqwest::Client` is an `Arc` inside: cloning it shares the pool.
static CLIENT: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| e.to_string())
});

/// The shared `reqwest::Client`, with our canonical User-Agent.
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
    // The server has answered: from here on a stall can time out.
    let resp = buffer_body(resp, BODY_IDLE_TIMEOUT).await?;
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

/// Read the whole body of a response whose headers already arrived,
/// dropping it if the server goes `idle` without sending anything, and
/// hand back an equivalent response with the body in memory. Provider
/// responses are small JSON documents, so buffering them costs nothing,
/// and callers keep using `Response::json()` / `text()` as before.
async fn buffer_body(mut resp: Response, idle: Duration) -> Result<Response, BackendError> {
    let status = resp.status();
    let version = resp.version();
    let headers = resp.headers().clone();
    let mut body = Vec::new();
    loop {
        match tokio::time::timeout(idle, resp.chunk()).await {
            Ok(Ok(Some(chunk))) => body.extend_from_slice(&chunk),
            Ok(Ok(None)) => break,
            Ok(Err(e)) => return Err(network_error(e)),
            Err(_) => {
                return Err(BackendError::NetworkError {
                    detail: format!(
                        "the server stopped sending its response for {} seconds",
                        idle.as_secs()
                    ),
                })
            }
        }
    }
    let mut rebuilt = ::http::Response::builder().status(status).version(version);
    if let Some(h) = rebuilt.headers_mut() {
        *h = headers;
    }
    let rebuilt = rebuilt.body(body).map_err(network_error)?;
    Ok(Response::from(rebuilt))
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
    fn buffered_response_keeps_status_headers_and_body() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap();
        let original = ::http::Response::builder()
            .status(201)
            .header("link", "<https://example.com?page=2>; rel=\"next\"")
            .body(r#"{"ok":true}"#)
            .unwrap();
        let buffered = rt
            .block_on(buffer_body(
                Response::from(original),
                Duration::from_secs(5),
            ))
            .unwrap();
        assert_eq!(buffered.status(), StatusCode::CREATED);
        assert!(buffered.headers().get("link").is_some());
        let text = rt.block_on(buffered.text()).unwrap();
        assert_eq!(text, r#"{"ok":true}"#);
    }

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
