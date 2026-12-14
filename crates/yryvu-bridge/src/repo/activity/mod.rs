// SPDX-License-Identifier: AGPL-3.0-or-later

//! Activity timeline (#23): one newest-first stream of what happened in a
//! repository — commits on any branch, plus the operations Git records
//! in its reflogs (checkouts, pulls, fetches, pushes, fast-forwards,
//! rebases, resets, new branches, the clone itself).
//!
//! Reflogs are local: they show what happened in *this* clone, and Git
//! expires old entries (90 days by default). Commits come from history,
//! so they reach as far back as asked.

mod reflog;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::Context;
use serde::Serialize;

use crate::backend::BackendError;

use super::common::open_repo;
use reflog::{classify, parse_line, Source};

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum ActivityKind {
    Commit,
    Merge,
    Checkout,
    Pull,
    Fetch,
    Push,
    Rebase,
    Reset,
    BranchCreated,
    Clone,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEntry {
    pub kind: ActivityKind,
    /// Unix seconds. Committer time for commits, the reflog time otherwise.
    pub time: i64,
    pub author_name: String,
    pub author_email: String,
    /// Commit for commits; the commit a ref moved to for the rest.
    pub sha: Option<String>,
    /// Short ref names the event touched (`main`, `origin/main`).
    pub refs: Vec<String>,
    pub summary: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityPage {
    pub entries: Vec<ActivityEntry>,
    /// More entries matched than `limit`; the oldest were dropped.
    pub truncated: bool,
}

/// Reflog files larger than this are skipped rather than read whole.
const MAX_REFLOG_BYTES: u64 = 32 * 1024 * 1024;

/// Everything between `since` and `until` (unix seconds, inclusive),
/// newest first, at most `limit` entries.
pub fn list_activity(
    repo_path: &Path,
    since: i64,
    until: i64,
    limit: usize,
) -> Result<ActivityPage, BackendError> {
    let repo = open_repo(repo_path)?;
    let mut entries = reflog_events(&repo, since, until);
    entries.extend(commit_events(&repo, since, until, limit)?);
    entries.sort_by_key(|e| std::cmp::Reverse(e.time));
    let truncated = entries.len() > limit;
    entries.truncate(limit);
    Ok(ActivityPage { entries, truncated })
}

fn commit_events(
    repo: &gix::Repository,
    since: i64,
    until: i64,
    limit: usize,
) -> Result<Vec<ActivityEntry>, BackendError> {
    let tips = ref_tips(repo)?;
    if tips.is_empty() {
        return Ok(Vec::new());
    }
    let walk = repo
        .rev_walk(tips)
        .sorting(gix::revision::walk::Sorting::ByCommitTimeCutoff {
            order: gix::traverse::commit::simple::CommitTimeOrder::NewestFirst,
            seconds: since,
        })
        .all()
        .context("start activity revwalk")
        .map_err(BackendError::Revwalk)?;

    let mut out = Vec::new();
    for info in walk {
        let info = info.map_err(|e| BackendError::Revwalk(anyhow::Error::new(e)))?;
        let commit = repo
            .find_commit(info.id)
            .context("read commit")
            .map_err(BackendError::Revwalk)?;
        let committer = commit
            .committer()
            .context("read committer")
            .map_err(BackendError::Revwalk)?;
        let time = committer.time.seconds;
        if time > until {
            continue;
        }
        if time < since {
            break;
        }
        let author = commit
            .author()
            .context("read author")
            .map_err(BackendError::Revwalk)?;
        let summary = commit
            .message()
            .map(|m| m.summary().to_string())
            .unwrap_or_default();
        let kind = if commit.parent_ids().count() > 1 {
            ActivityKind::Merge
        } else {
            ActivityKind::Commit
        };
        out.push(ActivityEntry {
            kind,
            time,
            author_name: author.name.to_string(),
            author_email: author.email.to_string(),
            sha: Some(info.id.to_string()),
            refs: Vec::new(),
            summary,
        });
        // One past the limit is enough to know the page is truncated.
        if out.len() > limit {
            break;
        }
    }
    Ok(out)
}

fn ref_tips(repo: &gix::Repository) -> Result<Vec<gix::ObjectId>, BackendError> {
    let platform = repo
        .references()
        .context("open references")
        .map_err(BackendError::Revwalk)?;
    let mut tips = Vec::new();
    let all = platform
        .all()
        .context("list references")
        .map_err(BackendError::Revwalk)?;
    for reference in all.flatten() {
        let mut reference = reference;
        if let Ok(id) = reference.peel_to_id_in_place() {
            let id = id.detach();
            // Tags can point at trees or blobs; only commits start a walk.
            let is_commit = repo
                .find_object(id)
                .map(|o| o.kind == gix::object::Kind::Commit)
                .unwrap_or(false);
            if is_commit && !tips.contains(&id) {
                tips.push(id);
            }
        }
    }
    Ok(tips)
}

fn reflog_events(repo: &gix::Repository, since: i64, until: i64) -> Vec<ActivityEntry> {
    let mut logs: Vec<(Source, String, PathBuf)> = Vec::new();
    logs.push((
        Source::Head,
        "HEAD".into(),
        repo.git_dir().join("logs").join("HEAD"),
    ));
    let common_logs = repo.common_dir().join("logs");
    for (source, prefix) in [
        (Source::LocalBranch, "refs/heads"),
        (Source::RemoteBranch, "refs/remotes"),
    ] {
        let root = common_logs.join(prefix);
        let mut files = Vec::new();
        collect_files(&root, &mut files);
        for file in files {
            let Ok(rel) = file.strip_prefix(&root) else {
                continue;
            };
            let name = rel.to_string_lossy().replace('\\', "/");
            if source == Source::RemoteBranch && name.ends_with("/HEAD") {
                continue;
            }
            logs.push((source, name, file));
        }
    }

    // The same operation can be logged in several reflogs; keep one
    // event and list every ref it touched.
    let mut merged: HashMap<(i64, ActivityKind, Option<String>), ActivityEntry> = HashMap::new();
    for (source, ref_name, path) in logs {
        let Some(text) = read_small(&path) else {
            continue;
        };
        for line in text.lines() {
            let Some(parsed) = parse_line(line) else {
                continue;
            };
            if parsed.time < since || parsed.time > until {
                continue;
            }
            let Some((kind, summary)) = classify(source, parsed.message) else {
                continue;
            };
            // One fetch or push moves many refs at once.
            let sha_key = match kind {
                ActivityKind::Fetch | ActivityKind::Push => None,
                _ => Some(parsed.new_sha.to_string()),
            };
            let entry = merged
                .entry((parsed.time, kind, sha_key))
                .or_insert_with(|| ActivityEntry {
                    kind,
                    time: parsed.time,
                    author_name: parsed.name.to_string(),
                    author_email: parsed.email.to_string(),
                    sha: Some(parsed.new_sha.to_string()),
                    refs: Vec::new(),
                    summary: summary.clone(),
                });
            if source != Source::Head && !entry.refs.contains(&ref_name) {
                entry.refs.push(ref_name.clone());
            }
            if entry.summary.is_empty() {
                entry.summary = summary;
            }
        }
    }
    let mut out: Vec<ActivityEntry> = merged.into_values().collect();
    for entry in &mut out {
        entry.refs.sort();
        // A fetch moves several refs to several commits; no single one.
        if matches!(entry.kind, ActivityKind::Fetch | ActivityKind::Push) && entry.refs.len() > 1 {
            entry.sha = None;
        }
    }
    out
}

fn read_small(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_REFLOG_BYTES {
        return None;
    }
    fs::read_to_string(path).ok()
}

fn collect_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(read) = fs::read_dir(dir) else { return };
    for entry in read.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_dir() {
            collect_files(&entry.path(), out);
        } else if ft.is_file() {
            out.push(entry.path());
        }
    }
}

#[cfg(test)]
mod tests;
