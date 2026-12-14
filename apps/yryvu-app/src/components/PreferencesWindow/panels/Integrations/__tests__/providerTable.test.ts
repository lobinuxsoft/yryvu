// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { PROVIDERS, VISIBLE_PROVIDERS, isConnectable } from "../providerTable";

describe("integration providers shown in Preferences", () => {
  it("shows only providers the backend has a client for", () => {
    expect(VISIBLE_PROVIDERS.map((p) => p.type)).toEqual([
      "github",
      "githubEnterprise",
      "gitlab",
      "gitlabSelfHosted",
      "gitea",
      "giteaSelfHosted",
    ]);
  });

  it("hides Bitbucket, Azure DevOps, Jira and Trello", () => {
    for (const type of [
      "bitbucket",
      "bitbucketServer",
      "azureDevops",
      "jiraCloud",
      "jiraServer",
      "trello",
    ] as const) {
      expect(isConnectable(type)).toBe(false);
      expect(PROVIDERS.some((p) => p.type === type)).toBe(true);
    }
  });
});
