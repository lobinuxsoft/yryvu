// SPDX-License-Identifier: AGPL-3.0-or-later

//! Pure-Rust commit graph lane assignment for yryvu.
//!
//! The public entry point is [`layout_commits`], which takes a topologically
//! ordered commit slice (children before parents) together with an optional
//! set of pinned shas and emits one [`GraphRow`] per commit ready for
//! rendering.

// Input from outside the app must come back as an error, never a crash
// (#525). Tests may still unwrap; see clippy.toml.
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod child_refs;
mod lane;
mod pinning;
mod row;
mod text;

use std::collections::HashSet;

pub use child_refs::populate_child_refs;
pub use lane::{layout_commits, LaneAssigner, LaneError};
pub use pinning::build_pinned_set;
pub use row::{ChildRefs, Commit, GraphRow, NodeType, RefKind, RefTag};
pub use text::{author_initials, gravatar_hash, split_message};

/// Convenience alias for the pinned-sha set handed to [`layout_commits`].
pub type PinnedShas = HashSet<String>;
