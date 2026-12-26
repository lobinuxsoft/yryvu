// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import template from "../../../../../../.github/ISSUE_TEMPLATE/bug_report.yml?raw";
import {
  environmentText,
  isComplete,
  issueLink,
  MAX_URL_LENGTH,
  PASTE_NOTE,
  type Report,
  reportMarkdown,
} from "../report";

const report = (over: Partial<Report> = {}): Report => ({
  title: "Graph & panel",
  description: "It broke.\nI expected a graph… ñ 🎉",
  steps: "1. Open a repo\n2. Look",
  error: "Push failed #1 + 50%",
  environment: "- Yryvu: 1.0.0",
  ...over,
});

describe("issueLink", () => {
  it("fills the bug form with exactly what the dialog shows", () => {
    const { url, mustPaste } = issueLink(report());
    const parsed = new URL(url);
    expect(mustPaste).toBe(false);
    expect(parsed.origin + parsed.pathname).toBe(
      "https://github.com/lobinuxsoft/yryvu/issues/new",
    );
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      template: "bug_report.yml",
      title: "[Bug]: Graph & panel",
      description: report().description,
      reproduction: report().steps,
      environment: report().environment,
      logs: report().error,
    });
  });

  it("only names fields the form has", () => {
    const params = [...new URL(issueLink(report()).url).searchParams.keys()];
    for (const id of params.filter((p) => p !== "template" && p !== "title")) {
      expect(template).toContain(`id: ${id}\n`);
    }
  });

  it("leaves empty fields out", () => {
    expect(new URL(issueLink(report({ error: " \n" })).url).searchParams.has("logs")).toBe(false);
  });

  it("falls back to pasting when the link would be too long", () => {
    const long = report({ title: "🎉".repeat(400), error: "ñ".repeat(2000) });
    const { url, mustPaste } = issueLink(long);
    expect(mustPaste).toBe(true);
    expect(url.length).toBeLessThanOrEqual(MAX_URL_LENGTH);
    expect(new URL(url).searchParams.get("description")).toBe(PASTE_NOTE);
    expect(url).not.toContain("%C3%B1");
  });

  it("survives half an emoji", () => {
    expect(() => issueLink(report({ description: "x\ud83c" }))).not.toThrow();
  });
});

describe("environmentText", () => {
  const env = {
    os: "Fedora Linux 43",
    arch: "x86_64",
    desktop: "KDE (wayland)",
    webview: "2.50.1",
    package: "AppImage",
  };

  it("lists the version and the system", () => {
    expect(environmentText("1.1.0", env)).toBe(
      "- Yryvu: 1.1.0 (AppImage)\n- OS: Fedora Linux 43, x86_64\n- Desktop: KDE (wayland)\n- WebView: 2.50.1",
    );
  });

  it("skips what the system doesn't say", () => {
    expect(environmentText("1.1.0", { ...env, desktop: null, webview: null })).toBe(
      "- Yryvu: 1.1.0 (AppImage)\n- OS: Fedora Linux 43, x86_64",
    );
    expect(environmentText("1.1.0", null)).toBe("- Yryvu: 1.1.0");
  });
});

describe("reportMarkdown", () => {
  it("uses the headings of the form and fences the error", () => {
    const text = reportMarkdown(report({ error: "a ``` b" }));
    expect(text).toContain("# Graph & panel\n");
    expect(text).toContain("### Relevant Logs\n\n````\na ``` b\n````\n");
    for (const [, heading] of text.matchAll(/^### (.+)$/gm)) {
      expect(template).toContain(`label: ${heading}\n`);
    }
  });
});

it("asks for the fields the form requires", () => {
  expect(isComplete(report({ error: "" }))).toBe(true);
  for (const field of ["title", "description", "steps"] as const) {
    expect(isComplete(report({ [field]: "  " }))).toBe(false);
  }
});
