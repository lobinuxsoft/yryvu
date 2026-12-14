// SPDX-License-Identifier: AGPL-3.0-or-later

//! Turn reflog lines into activity events (#23).
//!
//! A reflog line is `<old> <new> <name> <<email>> <unix-secs> <tz>\t<msg>`.
//! Only operations that leave no commit behind become events here
//! (checkouts, pulls, fetches, pushes, fast-forwards, finished rebases,
//! resets, clones, new branches). Anything that creates a commit
//! (`commit:`, `cherry-pick:`, merge commits) is skipped, because the
//! commit itself already shows on the timeline.

use super::ActivityKind;

/// Which reflog a line came from. The same operation can be logged in
/// more than one (HEAD and the branch it moved), and some messages only
/// mean something in one of them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Source {
    Head,
    LocalBranch,
    RemoteBranch,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct ReflogLine<'a> {
    pub new_sha: &'a str,
    pub name: &'a str,
    pub email: &'a str,
    pub time: i64,
    pub message: &'a str,
}

pub(super) fn parse_line(line: &str) -> Option<ReflogLine<'_>> {
    let (header, message) = line.split_once('\t')?;
    let mut parts = header.splitn(3, ' ');
    let _old = parts.next()?;
    let new_sha = parts.next()?;
    let rest = parts.next()?;
    let lt = rest.find('<')?;
    let gt = rest[lt..].find('>')? + lt;
    let name = rest[..lt].trim_end();
    let email = &rest[lt + 1..gt];
    let time = rest[gt + 1..]
        .split_whitespace()
        .next()?
        .parse::<i64>()
        .ok()?;
    if new_sha.is_empty() || !new_sha.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(ReflogLine {
        new_sha,
        name,
        email,
        time,
        message,
    })
}

/// What the message means for the timeline, with a short summary, or
/// `None` when it should not show.
pub(super) fn classify(source: Source, msg: &str) -> Option<(ActivityKind, String)> {
    match source {
        Source::Head => classify_head(msg).or_else(|| classify_branch_move(msg)),
        Source::LocalBranch => classify_local(msg).or_else(|| classify_branch_move(msg)),
        Source::RemoteBranch => classify_remote(msg),
    }
}

fn classify_head(msg: &str) -> Option<(ActivityKind, String)> {
    if let Some(rest) = msg.strip_prefix("checkout: moving from ") {
        let (from, to) = rest.split_once(" to ")?;
        return Some((ActivityKind::Checkout, format!("{from} → {to}")));
    }
    if let Some(rest) = msg.strip_prefix("reset: moving to ") {
        return Some((ActivityKind::Reset, rest.to_string()));
    }
    if let Some(rest) = msg.strip_prefix("clone: from ") {
        return Some((ActivityKind::Clone, strip_userinfo(rest)));
    }
    if msg.starts_with("rebase") {
        // One event per rebase: the line that closes it.
        let (head, rest) = msg.split_once(": ")?;
        if !head.contains("(finish)") {
            return None;
        }
        let onto = rest.strip_prefix("returning to ").unwrap_or(rest);
        return Some((ActivityKind::Rebase, short_ref(onto).to_string()));
    }
    None
}

fn classify_local(msg: &str) -> Option<(ActivityKind, String)> {
    let rest = msg.strip_prefix("branch: Created from ")?;
    Some((ActivityKind::BranchCreated, format!("from {rest}")))
}

/// Pulls and fast-forwards. Git logs them in HEAD and in the branch;
/// Yryvu's own fast-forward may only reach the branch's log.
fn classify_branch_move(msg: &str) -> Option<(ActivityKind, String)> {
    if msg.starts_with("pull") {
        let (head, rest) = msg.split_once(": ").unwrap_or((msg, ""));
        // `pull --rebase (pick)` and friends are steps of one pull.
        if head.contains('(') && !head.contains("(finish)") {
            return None;
        }
        return Some((ActivityKind::Pull, rest.to_string()));
    }
    if msg == "yryvu: fast-forward" {
        return Some((ActivityKind::Merge, "Fast-forward".to_string()));
    }
    if let Some(rest) = msg.strip_prefix("merge ") {
        let (what, how) = rest.split_once(": ")?;
        if how.starts_with("Fast-forward") {
            return Some((ActivityKind::Merge, format!("Fast-forward to {what}")));
        }
    }
    None
}

fn classify_remote(msg: &str) -> Option<(ActivityKind, String)> {
    if msg.starts_with("fetch") {
        return Some((ActivityKind::Fetch, String::new()));
    }
    if msg.starts_with("update by push") {
        return Some((ActivityKind::Push, String::new()));
    }
    None
}

fn short_ref(name: &str) -> &str {
    name.strip_prefix("refs/heads/")
        .or_else(|| name.strip_prefix("refs/remotes/"))
        .or_else(|| name.strip_prefix("refs/tags/"))
        .unwrap_or(name)
}

/// Drop `user:token@` from a URL so a token used at clone time never
/// reaches the screen.
fn strip_userinfo(url: &str) -> String {
    let Some(scheme_end) = url.find("://") else {
        return url.to_string();
    };
    let after = &url[scheme_end + 3..];
    let host_end = after.find('/').unwrap_or(after.len());
    match after[..host_end].rfind('@') {
        Some(at) => format!("{}{}", &url[..scheme_end + 3], &after[at + 1..]),
        None => url.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &str = "0000000000000000000000000000000000000000";
    const NEW: &str = "1111111111111111111111111111111111111111";

    fn line(msg: &str) -> String {
        format!("{OLD} {NEW} Ana Pérez <ana@example.com> 1700000000 -0300\t{msg}")
    }

    #[test]
    fn parses_header_and_message() {
        let l = line("checkout: moving from main to dev");
        let p = parse_line(&l).unwrap();
        assert_eq!(p.new_sha, NEW);
        assert_eq!(p.name, "Ana Pérez");
        assert_eq!(p.email, "ana@example.com");
        assert_eq!(p.time, 1_700_000_000);
        assert_eq!(p.message, "checkout: moving from main to dev");
    }

    #[test]
    fn rejects_malformed_lines() {
        assert!(parse_line("").is_none());
        assert!(parse_line("no tab here").is_none());
        assert!(parse_line(&format!("{OLD} {NEW} Ana ana 17\tx")).is_none());
        assert!(parse_line(&format!("{OLD} zz Ana <a@b> 17 +0000\tx")).is_none());
        assert!(parse_line(&format!("{OLD} {NEW} Ana <a@b> soon +0000\tx")).is_none());
    }

    #[test]
    fn head_operations() {
        let c = |m| classify(Source::Head, m);
        assert_eq!(
            c("checkout: moving from main to feature/x"),
            Some((ActivityKind::Checkout, "main → feature/x".into()))
        );
        assert_eq!(
            c("reset: moving to HEAD~1"),
            Some((ActivityKind::Reset, "HEAD~1".into()))
        );
        assert_eq!(
            c("rebase (finish): returning to refs/heads/feature"),
            Some((ActivityKind::Rebase, "feature".into()))
        );
        assert_eq!(
            c("rebase -i (finish): returning to refs/heads/x"),
            Some((ActivityKind::Rebase, "x".into()))
        );
        assert_eq!(c("rebase (pick): add thing"), None);
        assert_eq!(c("rebase (start): checkout main"), None);
        assert_eq!(
            c("pull: Fast-forward"),
            Some((ActivityKind::Pull, "Fast-forward".into()))
        );
        assert_eq!(c("pull --rebase (pick): x"), None);
        assert!(matches!(
            c("pull --rebase (finish): x"),
            Some((ActivityKind::Pull, _))
        ));
        assert_eq!(
            c("merge feature: Fast-forward"),
            Some((ActivityKind::Merge, "Fast-forward to feature".into()))
        );
    }

    #[test]
    fn commit_producing_lines_are_skipped() {
        for m in [
            "commit: add file",
            "commit (amend): add file",
            "commit (initial): first",
            "commit (merge): Merge branch 'x'",
            "cherry-pick: fix",
            "merge feature: Merge made by the 'ort' strategy.",
        ] {
            assert_eq!(classify(Source::Head, m), None, "{m}");
            assert_eq!(classify(Source::LocalBranch, m), None, "{m}");
        }
    }

    #[test]
    fn branch_and_remote_lines() {
        assert_eq!(
            classify(Source::LocalBranch, "branch: Created from main"),
            Some((ActivityKind::BranchCreated, "from main".into()))
        );
        assert_eq!(
            classify(Source::LocalBranch, "yryvu: fast-forward"),
            Some((ActivityKind::Merge, "Fast-forward".into()))
        );
        assert_eq!(classify(Source::Head, "branch: Created from main"), None);
        assert_eq!(
            classify(Source::RemoteBranch, "fetch origin: fast-forward"),
            Some((ActivityKind::Fetch, String::new()))
        );
        assert_eq!(
            classify(Source::RemoteBranch, "update by push"),
            Some((ActivityKind::Push, String::new()))
        );
        assert_eq!(classify(Source::RemoteBranch, "pull: storing head"), None);
    }

    #[test]
    fn clone_url_loses_credentials() {
        assert_eq!(
            classify(
                Source::Head,
                "clone: from https://bob:s3cret@example.com/a/b.git"
            ),
            Some((ActivityKind::Clone, "https://example.com/a/b.git".into()))
        );
        assert_eq!(
            classify(Source::Head, "clone: from git@example.com:a/b.git"),
            Some((ActivityKind::Clone, "git@example.com:a/b.git".into()))
        );
        assert_eq!(strip_userinfo("ssh://git@host/x@y"), "ssh://host/x@y");
    }
}
