// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/** Mirrors `yryvu_bridge::repo::deep_link::LinkTarget`. */
export type LinkTarget =
  | { kind: "remote" }
  | { kind: "branch"; name: string }
  | { kind: "commit"; name: string }
  | { kind: "tag"; name: string };

export interface ResolvedLink {
  link: { firstSha: string; url: string; target: LinkTarget };
  /** Hold the repo: its root commit plus a remote with the link's URL. */
  matches: string[];
  /** Hold the root commit but no remote with the link's URL (#520). */
  missingRemote: string[];
  /** Candidate paths that no longer exist on disk. */
  gone: string[];
}

export function buildRepoLink(
  repoPath: string,
  target: LinkTarget,
): Promise<string> {
  return invoke<string>("build_repo_link", { repoPath, target });
}

export function resolveRepoLink(
  url: string,
  candidates: string[],
): Promise<ResolvedLink> {
  return invoke<ResolvedLink>("resolve_repo_link", { url, candidates });
}

/** Commit the link's target points at, or null when it isn't there yet. */
export function linkTargetSha(
  repoPath: string,
  target: LinkTarget,
): Promise<string | null> {
  return invoke<string | null>("link_target_sha", { repoPath, target });
}

/** A free remote name to offer when adding the link's remote. */
export function suggestRemoteName(repoPath: string, url: string): Promise<string> {
  return invoke<string>("suggest_remote_name", { repoPath, url });
}

/** Link that launched the app, if any. Consumed on read. */
export function takePendingLink(): Promise<string | null> {
  return invoke<string | null>("take_pending_link");
}
