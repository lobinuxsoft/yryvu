// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ResolvedLink } from "../ipc/deepLink";

/// What a resolve leaves to do (#520): open the one match, pick among
/// several, add the link's remote to a repo that has its history, or
/// report the repo missing.
export type LinkPlan =
  | { kind: "open"; repo: string }
  | { kind: "pick"; paths: string[] }
  | { kind: "addRemote"; paths: string[] }
  | { kind: "notFound" };

export function planResolution(
  res: Pick<ResolvedLink, "matches" | "missingRemote">,
): LinkPlan {
  if (res.matches.length === 1) return { kind: "open", repo: res.matches[0] };
  if (res.matches.length > 1) return { kind: "pick", paths: res.matches };
  if (res.missingRemote.length > 0) {
    return { kind: "addRemote", paths: res.missingRemote };
  }
  return { kind: "notFound" };
}
