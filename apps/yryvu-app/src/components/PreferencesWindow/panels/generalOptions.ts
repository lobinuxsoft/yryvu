// SPDX-License-Identifier: AGPL-3.0-or-later

/** Choices for `core.autocrlf`. Empty value = not set (Git's default,
 *  which is the same as `false`). */
export const AUTOCRLF_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Not set (Git default: no conversion)" },
  { value: "true", label: "true: LF in the repo, CRLF in your files (Windows)" },
  { value: "input", label: "input: convert CRLF to LF when committing" },
  { value: "false", label: "false: never convert" },
];

export function isWindows(platform = globalThis.navigator?.userAgent ?? ""): boolean {
  return /windows/i.test(platform);
}
