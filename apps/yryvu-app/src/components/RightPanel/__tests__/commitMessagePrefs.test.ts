// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import {
  cleanMessage,
  splitTemplate,
  stripComments,
  templateToApply,
  withPushSuffix,
} from "../commitMessagePrefs";

describe("commit template", () => {
  it("splits the first line from the body", () => {
    expect(splitTemplate("feat: \n\nWhy:\n- \r\n")).toEqual({
      summary: "feat:",
      description: "Why:\n- ",
    });
    expect(splitTemplate("fix: ")).toEqual({ summary: "fix:", description: "" });
  });

  it("applies only when the toggle is on and the template has text", () => {
    const on = { commitTemplate: "feat: x", useTemplateForCommitMessages: true };
    expect(templateToApply(on)).toEqual({ summary: "feat: x", description: "" });
    expect(templateToApply({ ...on, useTemplateForCommitMessages: false })).toBeNull();
    expect(templateToApply({ ...on, commitTemplate: "\n\n" })).toBeNull();
    expect(templateToApply({ ...on, commitTemplate: null })).toBeNull();
    expect(templateToApply(undefined)).toBeNull();
  });
});

describe("remove comments", () => {
  it("drops # lines and tidies blank lines like git's strip", () => {
    expect(stripComments("# hint\nBody line  \n\n\n# more\nSecond\n\n")).toBe(
      "Body line\n\nSecond",
    );
    expect(stripComments("fix #12 in parser")).toBe("fix #12 in parser");
  });

  it("leaves the message alone when the option is off", () => {
    const parts = { summary: "x", description: "# keep" };
    expect(cleanMessage(parts, false)).toBe(parts);
    expect(cleanMessage(parts, true)).toEqual({ summary: "x", description: "" });
  });
});

describe("push after commit label", () => {
  it("adds ' and Push' only to labels that commit", () => {
    expect(withPushSuffix("Commit Changes to 2 Files", true)).toBe(
      "Commit Changes to 2 Files and Push",
    );
    expect(withPushSuffix("Amend Previous Commit", true)).toBe(
      "Amend Previous Commit",
    );
    expect(withPushSuffix("Type a Message to Commit", true)).toBe(
      "Type a Message to Commit",
    );
    expect(withPushSuffix("Commit Changes to 1 File", false)).toBe(
      "Commit Changes to 1 File",
    );
  });
});
