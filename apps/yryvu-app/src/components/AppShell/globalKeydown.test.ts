// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runUndo: vi.fn(),
  runRedo: vi.fn(),
  undoDirtyPrompt: vi.fn((): unknown => null),
  openCommandPalette: vi.fn(),
  toggleDetailPanelOpen: vi.fn(),
  runTabKeybind: vi.fn(),
  recordingShortcut: vi.fn(() => false),
}));

vi.mock("../../undoOps", () => ({
  runUndo: mocks.runUndo,
  runRedo: mocks.runRedo,
  undoDirtyPrompt: mocks.undoDirtyPrompt,
}));

vi.mock("../CommandPalette/state", () => ({
  openCommandPalette: mocks.openCommandPalette,
}));

vi.mock("../../state/detail-panel-layout", () => ({
  toggleDetailPanelOpen: mocks.toggleDetailPanelOpen,
}));

vi.mock("../../tabs/keybinds", () => ({
  runTabKeybind: mocks.runTabKeybind,
}));

vi.mock("../../state/keybindings", async () => {
  const { compileWindowBindings } = await import("../../keybindings/bindings");
  const table = compileWindowBindings({});
  return {
    windowBindings: () => table,
    recordingShortcut: mocks.recordingShortcut,
  };
});

import { handleGlobalKeyDown } from "./globalKeydown";

// The suite runs on `environment: "node"` (see vitest.config.ts — adding
// jsdom for one dispatcher test is not worth a devDependency). The handler
// only ever reaches for `HTMLElement` through an `instanceof` on the event
// target, so a bare class satisfies it: nothing here is an instance of it.
(globalThis as { HTMLElement?: unknown }).HTMLElement = class {};

type FakeKeyEvent = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "shiftKey" | "repeat" | "target"
> & { preventDefault: () => void };

function press(key: string, init: Partial<FakeKeyEvent> = {}): void {
  const e: FakeKeyEvent = {
    key,
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    target: null,
    preventDefault: () => {},
    ...init,
  };
  handleGlobalKeyDown(e as unknown as KeyboardEvent);
}

afterEach(() => {
  vi.clearAllMocks();
  mocks.undoDirtyPrompt.mockReturnValue(null);
  mocks.recordingShortcut.mockReturnValue(false);
});

describe("globalKeydown modal guard (#473)", () => {
  it("runs undo/redo normally when no dialog is parked", () => {
    press("z");
    expect(mocks.runUndo).toHaveBeenCalledTimes(1);
    press("z", { shiftKey: true });
    expect(mocks.runRedo).toHaveBeenCalledTimes(1);
  });

  it("ignores undo/redo keybinds while the dirty dialog is open", () => {
    mocks.undoDirtyPrompt.mockReturnValue({ kind: "undo", label: "merge" });

    press("z");
    press("z", { shiftKey: true });
    press("y");

    // The parked prompt lives in a single signal — a second keypress would
    // overwrite it and the dialog would execute an op the user never read.
    expect(mocks.runUndo).not.toHaveBeenCalled();
    expect(mocks.runRedo).not.toHaveBeenCalled();
  });

  it("blocks the other shell keybinds too — the dialog is modal", () => {
    mocks.undoDirtyPrompt.mockReturnValue({ kind: "undo", label: "merge" });

    press("p");
    press("k");

    expect(mocks.openCommandPalette).not.toHaveBeenCalled();
    expect(mocks.toggleDetailPanelOpen).not.toHaveBeenCalled();
  });
});

describe("globalKeydown default shortcuts (#108)", () => {
  it("runs each default window shortcut", () => {
    press("p");
    expect(mocks.openCommandPalette).toHaveBeenCalledTimes(1);
    press("k");
    expect(mocks.toggleDetailPanelOpen).toHaveBeenCalledTimes(1);
    press("y");
    expect(mocks.runRedo).toHaveBeenCalledTimes(1);
    press("Tab");
    expect(mocks.runTabKeybind).toHaveBeenLastCalledWith({ op: "selectNextTab" });
    press("Tab", { shiftKey: true });
    expect(mocks.runTabKeybind).toHaveBeenLastCalledWith({
      op: "selectPreviousTab",
    });
    press("T", { shiftKey: true });
    expect(mocks.runTabKeybind).toHaveBeenLastCalledWith({
      op: "reopenMostRecentlyClosedTab",
    });
    press("3");
    expect(mocks.runTabKeybind).toHaveBeenLastCalledWith({
      op: "selectTabIndex",
      index: 2,
    });
  });

  it("works with Cmd as well as Ctrl", () => {
    press("p", { ctrlKey: false, metaKey: true });
    expect(mocks.openCommandPalette).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a modifier", () => {
    press("p", { ctrlKey: false });
    press("z", { ctrlKey: false });
    expect(mocks.openCommandPalette).not.toHaveBeenCalled();
    expect(mocks.runUndo).not.toHaveBeenCalled();
  });

  it("leaves Ctrl+T and Ctrl+W to the native menu", () => {
    press("t");
    press("w");
    expect(mocks.runTabKeybind).not.toHaveBeenCalled();
  });

  it("does not repeat undo while the combo is held (#472)", () => {
    press("z", { repeat: true });
    expect(mocks.runUndo).not.toHaveBeenCalled();
  });

  it("stays out of the way while the editor records a combo", () => {
    mocks.recordingShortcut.mockReturnValue(true);
    press("p");
    press("z");
    expect(mocks.openCommandPalette).not.toHaveBeenCalled();
    expect(mocks.runUndo).not.toHaveBeenCalled();
  });
});
