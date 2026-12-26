// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Turns the report into the address of a prefilled GitHub form, or into
 * text to paste. The app never posts anything: the person reviews the form
 * on GitHub and sends it with their own account.
 *
 * The query names are the field ids in `.github/ISSUE_TEMPLATE/bug_report.yml`.
 * GitHub only fills text fields this way, so Component stays for the form.
 */

export interface Report {
  title: string;
  description: string;
  steps: string;
  error: string;
  environment: string;
}

export interface ReportEnvironment {
  os: string;
  arch: string;
  desktop: string | null;
  webview: string | null;
  package: string;
}

const REPO = "https://github.com/lobinuxsoft/yryvu";
export const FEATURE_URL = `${REPO}/issues/new?template=feature_request.yml`;
export const SECURITY_URL = `${REPO}/security/policy`;

/** GitHub answers 414 a little above 8000. */
export const MAX_URL_LENGTH = 7500;

export const PASTE_NOTE =
  "(This report was too long for a link, so Yryvu copied it. Paste it here.)";

export function environmentText(version: string, env: ReportEnvironment | null): string {
  const lines = [`- Yryvu: ${version}${env ? ` (${env.package})` : ""}`];
  if (env) {
    lines.push(`- OS: ${env.os}, ${env.arch}`);
    if (env.desktop) lines.push(`- Desktop: ${env.desktop}`);
    if (env.webview) lines.push(`- WebView: ${env.webview}`);
  }
  return lines.join("\n");
}

export function isComplete(r: Report): boolean {
  return [r.title, r.description, r.steps].every((text) => text.trim().length > 0);
}

/** Half of an emoji, which `encodeURIComponent` refuses. */
const LONE_SURROGATE = /\p{Surrogate}/gu;

function formUrl(r: Report): string {
  const fields: [string, string][] = [
    ["title", `[Bug]: ${r.title.trim()}`],
    ["description", r.description],
    ["reproduction", r.steps],
    ["environment", r.environment],
    ["logs", r.error],
  ];
  const query = fields
    .filter(([, value]) => value.trim())
    .map(([id, value]) => `&${id}=${encodeURIComponent(value.trim().replace(LONE_SURROGATE, ""))}`);
  return `${REPO}/issues/new?template=bug_report.yml${query.join("")}`;
}

/** The form requires these fields too. */
const SEE_ABOVE = "See above.";

/** `mustPaste`: the link carries only the title, the text goes by clipboard. */
export function issueLink(r: Report): { url: string; mustPaste: boolean } {
  const url = formUrl(r);
  if (url.length <= MAX_URL_LENGTH) return { url, mustPaste: false };
  const short = formUrl({
    title: r.title.trim().slice(0, 200),
    description: PASTE_NOTE,
    steps: SEE_ABOVE,
    error: "",
    environment: SEE_ABOVE,
  });
  return { url: short, mustPaste: true };
}

/** Same headings as the issue GitHub makes from the form. */
export function reportMarkdown(r: Report): string {
  const longestFence = Math.max(2, ...(r.error.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longestFence + 1);
  const sections: [string, string][] = [
    ["Bug Description", r.description.trim()],
    ["Steps to Reproduce", r.steps.trim()],
    ["Environment", r.environment.trim()],
    ["Relevant Logs", r.error.trim() && `${fence}\n${r.error.trim()}\n${fence}`],
  ];
  const body = sections
    .filter(([, text]) => text)
    .map(([heading, text]) => `### ${heading}\n\n${text}\n`);
  return [`# ${r.title.trim()}\n`, ...body].join("\n");
}
