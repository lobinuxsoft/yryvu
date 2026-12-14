// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::Path;

/// The graph's column-0 tip: a branch the user pinned to the left (#233)
/// when it still resolves, otherwise [`pick_pinned_head`]. Only
/// `refs/heads/*` and `refs/remotes/*` are accepted (branches only). A pin that no
/// longer resolves (deleted / pruned branch) falls back to the automatic
/// choice instead of failing the graph.
pub fn pick_pinned_tip(repo_path: &Path, user_pin: Option<&str>) -> Option<String> {
    let repo = super::super::common::open_repo(repo_path).ok()?;
    user_pin
        .filter(|r| r.starts_with("refs/heads/") || r.starts_with("refs/remotes/"))
        .and_then(|r| peel_ref(&repo, r))
        .or_else(|| pick_pinned_head(&repo))
}

/// Pick an automatic pin target for the graph trunk.
///
/// GitKraken pins the currently-checked-out branch as the trunk spine —
/// that's the commit line the user is actively working on, and the one
/// that stays column 0 across the whole graph. Fall through only when
/// the repo has no local HEAD attached (detached / fresh clone).
///
/// Resolution order:
///
/// 1. **Local `HEAD` if attached** to a named branch — mirrors GK's
///    behaviour of pinning the current branch.
/// 2. `refs/remotes/origin/HEAD` peeled — fallback for detached HEAD,
///    uses the remote's declared default branch.
/// 3. First local branch matching `main`, `master`, `development`, or
///    `trunk` — last-ditch fallback when neither HEAD source is usable.
///
/// Previously step 1 was the remote HEAD, which broke for repos where
/// `origin/HEAD` points to a stale or empty branch (e.g. `main` that
/// still holds only the initial commit while all work landed on
/// `development`). The pinned set would end up as a single-commit chain
/// and the actual development spine would render on lane 1+ instead of
/// lane 0.
///
/// Returns `None` when none of the candidates resolve — in that case
/// the caller should feed an empty `HashSet` into the lane allocator,
/// which collapses to pure leftmost-free.
pub fn pick_pinned_head(repo: &gix::Repository) -> Option<String> {
    if let Ok(Some(head_name)) = repo.head_name() {
        let name = head_name.as_bstr().to_string();
        if let Some(id) = peel_ref(repo, &name) {
            return Some(id);
        }
    }

    if let Some(id) = peel_ref(repo, "refs/remotes/origin/HEAD") {
        return Some(id);
    }

    const TRUNK_CANDIDATES: &[&str] = &[
        "refs/heads/main",
        "refs/heads/master",
        "refs/heads/development",
        "refs/heads/trunk",
    ];
    for candidate in TRUNK_CANDIDATES {
        if let Some(id) = peel_ref(repo, candidate) {
            return Some(id);
        }
    }

    None
}

fn peel_ref(repo: &gix::Repository, full_name: &str) -> Option<String> {
    let mut reference = repo.find_reference(full_name).ok()?;
    let id = reference.peel_to_id_in_place().ok()?.detach();
    Some(id.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = Command::new("git")
            .args([
                "-c",
                "user.name=T",
                "-c",
                "user.email=t@e.st",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .current_dir(dir)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn repo_with_side_branch() -> (tempfile::TempDir, String, String) {
        let dir = tempfile::TempDir::new().unwrap();
        let p = dir.path();
        git(p, &["init", "-q", "-b", "main"]);
        git(p, &["commit", "-q", "--allow-empty", "-m", "a"]);
        git(p, &["branch", "side"]);
        git(p, &["commit", "-q", "--allow-empty", "-m", "b"]);
        let main = git(p, &["rev-parse", "main"]);
        git(p, &["checkout", "-q", "side"]);
        git(p, &["commit", "-q", "--allow-empty", "-m", "c"]);
        let side = git(p, &["rev-parse", "side"]);
        git(p, &["checkout", "-q", "main"]);
        (dir, main, side)
    }

    #[test]
    fn user_pin_overrides_head() {
        let (dir, _main, side) = repo_with_side_branch();
        assert_eq!(
            pick_pinned_tip(dir.path(), Some("refs/heads/side")),
            Some(side)
        );
    }

    #[test]
    fn no_pin_keeps_head() {
        let (dir, main, _) = repo_with_side_branch();
        assert_eq!(pick_pinned_tip(dir.path(), None), Some(main));
    }

    #[test]
    fn stale_or_non_branch_pin_falls_back_to_head() {
        let (dir, main, _) = repo_with_side_branch();
        assert_eq!(
            pick_pinned_tip(dir.path(), Some("refs/heads/gone")),
            Some(main.clone())
        );
        assert_eq!(
            pick_pinned_tip(dir.path(), Some("HEAD~1")),
            Some(main.clone())
        );
        assert_eq!(pick_pinned_tip(dir.path(), Some("refs/tags/x")), Some(main));
    }
}
