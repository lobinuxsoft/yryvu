// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Hide what an error message says about the user's work before it goes
 * into a public report. Git errors quote paths, branches, remotes and
 * hosts, so this prefers hiding too much: the user can type back whatever
 * the report needs, and still reads the text before sending it.
 *
 * It can't recognise a bare name ("cannot delete payroll"), which is why
 * the dialog also asks for a look.
 */

const RULES: readonly [RegExp, string][] = [
  // Anything quoted: git and libgit2 quote names and paths. An apostrophe
  // inside a word doesn't open a quote.
  [/(?<![\p{L}\p{N}])'[^'\n]+'(?![\p{L}\p{N}])/gu, "<name>"],
  [/"[^"\n]+"/g, "<name>"],
  [/`[^`\n]+`/g, "<name>"],
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>]+/gi, "<url>"],
  // scp-like remotes, git@host:owner/repo, before the plain addresses.
  [/[^\s<>@:]+@[^\s<>@:]+:[^\s<>]+/g, "<url>"],
  [/[^\s<>@:]+@[^\s<>@:]+/g, "<email>"],
  [/\b(bearer|basic|token)\s+[^\s<>]+/gi, "$1 <secret>"],
  [/\b(?:gh[a-z]|github_pat|glpat|gldt)[_-][\w-]+/gi, "<secret>"],
  [/\b[\w-]{32,}\b/g, "<secret>"],
  [/(?:\b[a-z]:|\\)\\[^\s<>:]*/gi, "<path>"],
  // Any word with a slash: paths, and names like feature/login.
  [/[^\s<>()[\]:,;]*[/\\][^\s<>()[\]:,;]+/g, "<path>"],
  [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "<host>"],
  // Host and file names. Versions like 1.2.0 end in a digit and stay.
  [/(?<![\w.<-])\.?[\w-]+(?:\.[\w-]+)*\.[a-z][\w-]*(?::\d+)?/gi, "<name>"],
];

/** `known` holds exact strings to hide wherever they show up. */
export function redact(text: string, known: readonly string[] = []): string {
  let out = text;
  for (const word of [...known].sort((a, b) => b.length - a.length)) {
    if (word.length > 1) out = out.split(word).join("<name>");
  }
  for (const [pattern, mark] of RULES) out = out.replace(pattern, mark);
  return out;
}
