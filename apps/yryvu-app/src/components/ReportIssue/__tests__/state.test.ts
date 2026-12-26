// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  opened: [] as string[],
  copied: [] as string[],
  openFails: false,
}));

vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.1.0" }));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  invoke: async (command: string) => {
    if (command === "report_environment") {
      return { os: "Test OS", arch: "x86_64", desktop: null, webview: null, package: ".deb" };
    }
    return await new Promise(() => {});
  },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: async (url: string) => {
    if (world.openFails) throw new Error("no browser");
    world.opened.push(url);
  },
}));
vi.stubGlobal("navigator", {
  clipboard: { writeText: async (text: string) => void world.copied.push(text) },
});

import { clearHistory, notify } from "../../Notifications/store";
import { _internal } from "../../../tabs/state";
import {
  addLastError,
  closeReportIssue,
  copyReport,
  editReport,
  failure,
  open,
  openOnGitHub,
  openReportIssue,
  report,
  status,
} from "../state";

const flush = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(async () => {
  Object.assign(world, { opened: [], copied: [], openFails: false });
  clearHistory();
  for (const field of ["title", "description", "steps", "error", "environment"] as const) {
    editReport(field, "");
  }
  openReportIssue();
  await flush();
});

describe("report an issue", () => {
  it("fills in only the version and the system", () => {
    notify("error", "Push failed", { message: "to /home/ada/secret" });
    expect(open()).toBe(true);
    expect({ ...report }).toEqual({
      title: "",
      description: "",
      steps: "",
      error: "",
      environment: "- Yryvu: 1.1.0 (.deb)\n- OS: Test OS, x86_64",
    });
  });

  it("adds the last error on request, without the names in it", () => {
    _internal.setTabs([{ type: "REPO", id: "1", repoPath: "/home/ada/payroll", isWorktree: false }]);
    notify("error", "Older");
    notify("error", "Push failed", { message: "payroll: rejected by https://git.acme.com/x" });
    notify("success", "Fetched");
    editReport("error", "typed before");
    addLastError();
    expect(report.error).toBe("typed before\n\nPush failed\n<name>: rejected by <url>");
  });

  it("opens the browser and clears the report once closed", async () => {
    editReport("title", "Broken");
    await openOnGitHub();
    expect(world.opened).toHaveLength(1);
    expect(world.copied).toEqual([]);
    expect(status()).toBe("opened");
    expect(report.title).toBe("Broken");
    closeReportIssue();
    expect(report.title).toBe("");
  });

  it("copies the whole report when it doesn't fit in a link", async () => {
    editReport("title", "Long");
    editReport("error", "x".repeat(9000));
    await openOnGitHub();
    expect(status()).toBe("pasted");
    expect(world.copied[0]).toContain("x".repeat(9000));
  });

  it("keeps the report when the browser doesn't open, or on cancel", async () => {
    world.openFails = true;
    editReport("title", "Broken");
    await openOnGitHub();
    expect(failure()).toContain("no browser");
    closeReportIssue();
    expect(report.title).toBe("Broken");
  });

  it("copies for people without a GitHub account", async () => {
    editReport("title", "Broken");
    await copyReport();
    expect(world.copied[0]).toContain("# Broken");
    expect(world.opened).toEqual([]);
  });
});
