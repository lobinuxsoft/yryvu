// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal } from "solid-js";

/// Questions a `yryvu://repolink` can need answered before it opens
/// (#520). One at a time; every one can be cancelled, which resolves to
/// `null` and abandons the link.
export type DeepLinkPrompt =
  /** No known repo holds the link's history. */
  | { kind: "notFound"; url: string }
  /** Several known repos match; pick one. */
  | { kind: "pick"; url: string; paths: string[] }
  /** The repo is here but lacks the link's remote. */
  | { kind: "addRemote"; repo: string; url: string; name: string }
  /** The link's branch, tag or commit isn't in the repo yet. */
  | { kind: "fetch"; repo: string; what: string };

export type DeepLinkAnswer =
  | { kind: "notFound"; choice: "open" | "clone" }
  | { kind: "pick"; path: string }
  | { kind: "addRemote"; name: string }
  | { kind: "fetch" };

type Pending = {
  prompt: DeepLinkPrompt;
  resolve: (a: DeepLinkAnswer | null) => void;
};

const [pending, setPending] = createSignal<Pending | null>(null);

/// The prompt on screen, if any.
export const currentDeepLinkPrompt = () => pending()?.prompt ?? null;

/// Show `prompt` and wait for the answer. A prompt that arrives while
/// another is open cancels the older one: the newer link wins.
export function askDeepLink(
  prompt: DeepLinkPrompt,
): Promise<DeepLinkAnswer | null> {
  pending()?.resolve(null);
  return new Promise((resolve) => setPending({ prompt, resolve }));
}

/// Answer (or cancel with `null`) the prompt on screen.
export function answerDeepLink(answer: DeepLinkAnswer | null): void {
  const p = pending();
  if (!p) return;
  setPending(null);
  p.resolve(answer);
}
