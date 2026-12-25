// SPDX-License-Identifier: AGPL-3.0-or-later

//! Query side of the fuzzy palette. Uses `nucleo-matcher`'s low-level
//! `fuzzy_match` to score haystacks one by one — no allocations per
//! call beyond the two utf32 scratch buffers we re-use across the loop.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::path::Path;

use nucleo_matcher::chars::{normalize, to_lower_case};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use serde::{Deserialize, Serialize};

use crate::backend::BackendError;

use super::index::SearchIndex;
use super::SearchMode;

const DEFAULT_LIMIT: usize = 50;
const MAX_LIMIT: usize = 100;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SearchHit {
    pub mode: SearchMode,
    pub idx: u32,
    pub score: u32,
    pub label: String,
    pub sublabel: String,
    /// Full id of the commit the hit points at: the commit itself, a
    /// branch tip, a tag's peeled target or the stash commit. `None` for
    /// files and for refs that don't lead to a commit. The labels are for
    /// display only; every command that takes a commit needs this one,
    /// because git2 pads an abbreviated id with zeros instead of
    /// resolving it.
    pub oid: Option<String>,
}

/// Run a fuzzy query in `mode` over the cached index. Empty `query`
/// returns the first `limit` rows ordered by recency.
pub fn search(
    repo_path: &Path,
    mode: SearchMode,
    query: &str,
    limit: Option<u32>,
) -> Result<Vec<SearchHit>, BackendError> {
    let limit = limit
        .map(|l| (l as usize).min(MAX_LIMIT))
        .unwrap_or(DEFAULT_LIMIT);
    super::cache_with(repo_path, |index| Ok(search_in(index, mode, query, limit)))
}

fn search_in(index: &SearchIndex, mode: SearchMode, query: &str, limit: usize) -> Vec<SearchHit> {
    // The matcher folds case and accents on its side only; a needle with
    // either would never match.
    let folded: String = query
        .trim()
        .chars()
        .map(|c| to_lower_case(normalize(c)))
        .collect();
    if folded.is_empty() {
        return recents(index, mode, limit);
    }
    let mut matcher = Matcher::new(Config::DEFAULT);
    let mut needle_buf = Vec::new();
    let needle = Utf32Str::new(&folded, &mut needle_buf);

    match mode {
        SearchMode::Commits => score_commits(index, &mut matcher, needle, &folded, limit),
        SearchMode::Files => score_files(index, &mut matcher, needle, limit),
        SearchMode::Branches => score_branches(index, &mut matcher, needle, limit),
        SearchMode::Tags => score_tags(index, &mut matcher, needle, limit),
        SearchMode::Stashes => score_stashes(index, &mut matcher, needle, limit),
    }
}

fn recents(index: &SearchIndex, mode: SearchMode, limit: usize) -> Vec<SearchHit> {
    let n = match mode {
        SearchMode::Commits => index.commits.oids.len(),
        SearchMode::Files => index.files.paths.len(),
        SearchMode::Branches => index.branches.names.len(),
        SearchMode::Tags => index.tags.names.len(),
        SearchMode::Stashes => index.stashes.messages.len(),
    };
    (0..n.min(limit))
        .map(|i| build_hit(index, mode, i as u32, 0))
        .collect()
}

/// Score every entry in `haystacks` and return the top `limit` by
/// score desc + tie-break by `recency` desc.
fn rank(
    matcher: &mut Matcher,
    needle: Utf32Str<'_>,
    haystacks: &[String],
    recency: impl Fn(usize) -> i64,
    limit: usize,
) -> Vec<(u32, u32)> {
    let mut scored: Vec<(u32, u32, i64)> = Vec::new();
    let mut hay_buf = Vec::new();
    for (i, s) in haystacks.iter().enumerate() {
        hay_buf.clear();
        let h = Utf32Str::new(s, &mut hay_buf);
        if let Some(score) = matcher.fuzzy_match(h, needle) {
            scored.push((i as u32, score as u32, recency(i)));
        }
    }
    scored.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| b.2.cmp(&a.2)));
    scored.truncate(limit);
    scored.into_iter().map(|(i, s, _)| (i, s)).collect()
}

/// A commit matches by message, by author or by the start of its id. Ids
/// come first: whoever types one wants that commit. An author repeats on
/// many commits, so on equal scores the message wins; otherwise a name
/// would push out the messages that contain the same word.
fn score_commits(
    index: &SearchIndex,
    matcher: &mut Matcher,
    needle: Utf32Str<'_>,
    query: &str,
    limit: usize,
) -> Vec<SearchHit> {
    let commits = &index.commits;
    let by_id = is_abbreviated_id(query);
    let mut buf = Vec::new();
    let mut authors: HashMap<&str, Option<u16>> = HashMap::new();
    let mut scored: Vec<(u32, u32, CommitMatch, i64)> = Vec::new();
    for (i, summary) in commits.summaries.iter().enumerate() {
        let id = commits.oids.get(i).map_or("", String::as_str);
        let author = commits.authors.get(i).map_or("", String::as_str);
        let best = if by_id && id.starts_with(query) {
            Some((u32::MAX, CommitMatch::Id))
        } else {
            let in_message = matcher.fuzzy_match(Utf32Str::new(summary, &mut buf), needle);
            let in_author = *authors
                .entry(author)
                .or_insert_with(|| matcher.fuzzy_match(Utf32Str::new(author, &mut buf), needle));
            let message = in_message.map(|s| (u32::from(s), CommitMatch::Message));
            message.max(in_author.map(|s| (u32::from(s), CommitMatch::Author)))
        };
        if let Some((score, kind)) = best {
            let when = commits.timestamps.get(i).copied().unwrap_or(0);
            scored.push((i as u32, score, kind, when));
        }
    }
    scored.sort_by_key(|&(_, score, kind, when)| Reverse((score, kind, when)));
    scored.truncate(limit);
    scored
        .into_iter()
        .map(|(i, s, ..)| build_hit(index, SearchMode::Commits, i, s))
        .collect()
}

/// What a commit matched by, from least to most specific.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum CommitMatch {
    Author,
    Message,
    Id,
}

/// Git's own minimum for an abbreviated id.
const MIN_ID_LEN: usize = 4;

fn is_abbreviated_id(query: &str) -> bool {
    query.len() >= MIN_ID_LEN && query.bytes().all(|b| b.is_ascii_hexdigit())
}

fn score_files(
    index: &SearchIndex,
    matcher: &mut Matcher,
    needle: Utf32Str<'_>,
    limit: usize,
) -> Vec<SearchHit> {
    rank(matcher, needle, &index.files.paths, |_| 0, limit)
        .into_iter()
        .map(|(i, s)| build_hit(index, SearchMode::Files, i, s))
        .collect()
}

fn score_branches(
    index: &SearchIndex,
    matcher: &mut Matcher,
    needle: Utf32Str<'_>,
    limit: usize,
) -> Vec<SearchHit> {
    rank(matcher, needle, &index.branches.names, |_| 0, limit)
        .into_iter()
        .map(|(i, s)| build_hit(index, SearchMode::Branches, i, s))
        .collect()
}

fn score_tags(
    index: &SearchIndex,
    matcher: &mut Matcher,
    needle: Utf32Str<'_>,
    limit: usize,
) -> Vec<SearchHit> {
    rank(matcher, needle, &index.tags.names, |_| 0, limit)
        .into_iter()
        .map(|(i, s)| build_hit(index, SearchMode::Tags, i, s))
        .collect()
}

fn score_stashes(
    index: &SearchIndex,
    matcher: &mut Matcher,
    needle: Utf32Str<'_>,
    limit: usize,
) -> Vec<SearchHit> {
    rank(matcher, needle, &index.stashes.messages, |_| 0, limit)
        .into_iter()
        .map(|(i, s)| build_hit(index, SearchMode::Stashes, i, s))
        .collect()
}

fn build_hit(index: &SearchIndex, mode: SearchMode, i: u32, score: u32) -> SearchHit {
    let n = i as usize;
    let (label, sublabel) = match mode {
        SearchMode::Commits => (
            index.commits.summaries.get(n).cloned().unwrap_or_default(),
            format!(
                "{} · {}",
                index.commits.short_oids.get(n).cloned().unwrap_or_default(),
                index.commits.authors.get(n).cloned().unwrap_or_default()
            ),
        ),
        SearchMode::Files => (
            index.files.paths.get(n).cloned().unwrap_or_default(),
            String::new(),
        ),
        SearchMode::Branches => {
            let sublabel = if *index.branches.is_remote.get(n).unwrap_or(&false) {
                "remote".to_string()
            } else {
                "local".to_string()
            };
            (
                index.branches.names.get(n).cloned().unwrap_or_default(),
                sublabel,
            )
        }
        SearchMode::Tags => (
            index.tags.names.get(n).cloned().unwrap_or_default(),
            index
                .tags
                .targets
                .get(n)
                .map(|s| s.chars().take(7).collect())
                .unwrap_or_default(),
        ),
        SearchMode::Stashes => (
            index.stashes.messages.get(n).cloned().unwrap_or_default(),
            format!(
                "stash@{{{}}}",
                index.stashes.stack_idx.get(n).copied().unwrap_or_default()
            ),
        ),
    };
    let oids = match mode {
        SearchMode::Commits => &index.commits.oids,
        SearchMode::Branches => &index.branches.tips,
        SearchMode::Tags => &index.tags.targets,
        SearchMode::Stashes => &index.stashes.oids,
        SearchMode::Files => &Vec::new(),
    };
    SearchHit {
        mode,
        idx: i,
        score,
        label,
        sublabel,
        oid: oids.get(n).filter(|oid| !oid.is_empty()).cloned(),
    }
}
