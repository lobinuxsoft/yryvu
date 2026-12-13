// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import {
  answerDeepLink,
  askDeepLink,
  currentDeepLinkPrompt,
} from "../deepLinkPrompt";

describe("deep link prompts (#520)", () => {
  it("shows a prompt and resolves with the answer", async () => {
    const p = askDeepLink({ kind: "fetch", repo: "/r", what: "branch x" });
    expect(currentDeepLinkPrompt()?.kind).toBe("fetch");
    answerDeepLink({ kind: "fetch" });
    expect(await p).toEqual({ kind: "fetch" });
    expect(currentDeepLinkPrompt()).toBeNull();
  });

  it("cancel resolves null", async () => {
    const p = askDeepLink({ kind: "notFound", url: "u" });
    answerDeepLink(null);
    expect(await p).toBeNull();
  });

  it("a newer prompt cancels the open one", async () => {
    const first = askDeepLink({ kind: "notFound", url: "u1" });
    const second = askDeepLink({
      kind: "pick",
      url: "u2",
      paths: ["/a", "/b"],
    });
    expect(await first).toBeNull();
    expect(currentDeepLinkPrompt()?.kind).toBe("pick");
    answerDeepLink({ kind: "pick", path: "/b" });
    expect(await second).toEqual({ kind: "pick", path: "/b" });
  });
});
