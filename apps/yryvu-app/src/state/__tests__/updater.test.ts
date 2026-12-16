// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";

const check = vi.fn();

vi.mock("@tauri-apps/plugin-updater", () => ({ check: () => check() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function fakeUpdate(version: string) {
  return {
    version,
    currentVersion: "0.5.6",
    body: "",
    close: vi.fn(() => Promise.resolve()),
    downloadAndInstall: vi.fn(),
  };
}

// Fresh module per test: the updater keeps its state in module signals.
async function load() {
  vi.resetModules();
  return await import("../updater");
}

beforeEach(() => {
  check.mockReset();
});

describe("updater indicator (#577)", () => {
  it("stays after Later until the update is installed", async () => {
    const u = await load();
    check.mockResolvedValue(fakeUpdate("0.5.7"));
    await u.checkForUpdate(false);
    expect(u.dialogOpen()).toBe(true);
    u.closeUpdateDialog();
    expect(u.dialogOpen()).toBe(false);
    expect(u.updateAvailable()).toBe(true);
    expect(u.found()?.version).toBe("0.5.7");
  });

  it("reopens the dialog", async () => {
    const u = await load();
    check.mockResolvedValue(fakeUpdate("0.5.7"));
    await u.checkForUpdate(false);
    u.closeUpdateDialog();
    u.openUpdateDialog();
    expect(u.dialogOpen()).toBe(true);
  });

  it("does not open the dialog with nothing found", async () => {
    const u = await load();
    u.openUpdateDialog();
    expect(u.dialogOpen()).toBe(false);
  });

  it("shows nothing when current, idle or error", async () => {
    const u = await load();
    expect(u.phase()).toBe("idle");
    expect(u.updateAvailable()).toBe(false);

    check.mockResolvedValue(null);
    await u.checkForUpdate(true);
    expect(u.phase()).toBe("current");
    expect(u.updateAvailable()).toBe(false);

    check.mockRejectedValue(new Error("offline"));
    await u.checkForUpdate(true);
    expect(u.phase()).toBe("error");
    expect(u.updateAvailable()).toBe(false);
  });
});

describe("periodic re-check (#577)", () => {
  it("finds a release without opening the dialog", async () => {
    const u = await load();
    check.mockResolvedValue(fakeUpdate("0.5.7"));
    await u.recheckForUpdate();
    expect(u.updateAvailable()).toBe(true);
    expect(u.dialogOpen()).toBe(false);
  });

  it("keeps the indicator when the feed can't be reached", async () => {
    const u = await load();
    check.mockResolvedValue(fakeUpdate("0.5.7"));
    await u.checkForUpdate(false);
    u.closeUpdateDialog();
    check.mockRejectedValue(new Error("offline"));
    await u.recheckForUpdate();
    expect(u.updateAvailable()).toBe(true);
    expect(u.phase()).toBe("available");
  });

  it("moves to a newer release and releases the old handle", async () => {
    const u = await load();
    const first = fakeUpdate("0.5.7");
    check.mockResolvedValue(first);
    await u.checkForUpdate(false);
    u.closeUpdateDialog();
    check.mockResolvedValue(fakeUpdate("0.5.8"));
    await u.recheckForUpdate();
    expect(u.found()?.version).toBe("0.5.8");
    expect(first.close).toHaveBeenCalled();
    expect(u.dialogOpen()).toBe(false);
  });

  it("clears the indicator when the feed has nothing newer", async () => {
    const u = await load();
    check.mockResolvedValue(fakeUpdate("0.5.7"));
    await u.checkForUpdate(false);
    check.mockResolvedValue(null);
    await u.recheckForUpdate();
    expect(u.updateAvailable()).toBe(false);
    expect(u.phase()).toBe("current");
  });
});
