// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Pure helpers behind Preferences > Commit: the message template, the
 * "remove comments" cleanup and the push-after-commit wording. Kept
 * apart from the components so they're unit-testable.
 */

export interface MessageParts {
  summary: string;
  description: string;
}

/** Split a template like Git does a message: first line is the
 *  summary, everything after the first blank line is the description. */
export function splitTemplate(template: string): MessageParts {
  const text = template.replace(/\r\n/g, "\n");
  const newline = text.indexOf("\n");
  if (newline === -1) return { summary: text.trim(), description: "" };
  return {
    summary: text.slice(0, newline).trim(),
    description: text.slice(newline + 1).replace(/^\s*\n/, "").replace(/\n+$/, ""),
  };
}

/** Template to pre-fill, or null when the user hasn't turned it on. */
export function templateToApply(prefs: {
  commitTemplate: string | null;
  useTemplateForCommitMessages: boolean;
} | undefined): MessageParts | null {
  if (!prefs?.useTemplateForCommitMessages || !prefs.commitTemplate) return null;
  const parts = splitTemplate(prefs.commitTemplate);
  return parts.summary || parts.description ? parts : null;
}

/** Git's `commit.cleanup=strip`: drop `#` lines, trailing spaces and
 *  repeated blank lines, and trim blank lines at both ends. */
export function stripComments(text: string): string {
  const out: string[] = [];
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    if (raw.startsWith("#")) continue;
    const line = raw.trimEnd();
    if (line === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

export function cleanMessage(parts: MessageParts, removeComments: boolean): MessageParts {
  if (!removeComments) return parts;
  return {
    summary: stripComments(parts.summary),
    description: stripComments(parts.description),
  };
}

/** GitKraken adds " and Push" to the button when push-after-commit is
 *  on. Only a new commit gets it: an amend would need a force push, so
 *  amending never pushes on its own. */
export function withPushSuffix(label: string, pushAfterCommit: boolean): string {
  if (!pushAfterCommit || !label.startsWith("Commit ")) return label;
  return `${label} and Push`;
}
