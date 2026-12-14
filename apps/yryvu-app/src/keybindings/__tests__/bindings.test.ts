// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import {
  bindingsFor,
  compileWindowBindings,
  conflictFor,
  conflictingIds,
  exportOverrides,
  importOverrides,
  matchWindowCommand,
  menuAccelerators,
} from "../bindings";
import { normalizeCombo } from "../combo";
import { COMMANDS } from "../commands";

function key(k: string, opts: { meta?: boolean; ctrl?: boolean; shift?: boolean } = {}) {
  return {
    key: k,
    metaKey: opts.meta ?? false,
    ctrlKey: opts.ctrl ?? false,
    shiftKey: opts.shift ?? false,
  };
}

const defaults = compileWindowBindings({});
const match = (e: ReturnType<typeof key>) => matchWindowCommand(e, defaults);

describe("command table", () => {
  it("has unique ids and valid, unique defaults", () => {
    const ids = new Set<string>();
    const combos = new Set<string>();
    for (const c of COMMANDS) {
      expect(ids.has(c.id)).toBe(false);
      ids.add(c.id);
      expect(c.window || c.menuId).toBeTruthy();
      for (const d of c.defaults) {
        const n = normalizeCombo(d);
        expect(n).toBe(d);
        expect(combos.has(d)).toBe(false);
        combos.add(d);
      }
    }
    expect(conflictingIds({}).size).toBe(0);
  });

  it("gives the menu the same accelerators as menu.rs builds with", () => {
    expect(menuAccelerators({})).toEqual({
      help_command_palette: "CmdOrCtrl+P",
      file_open_repo: "CmdOrCtrl+O",
      help_shortcuts: "CmdOrCtrl+Slash",
      view_toggle_left: "CmdOrCtrl+J",
      view_toggle_right: "CmdOrCtrl+K",
      view_toggle_terminal: "CmdOrCtrl+Backquote",
      view_activity: "CmdOrCtrl+Shift+A",
      file_new_tab: "CmdOrCtrl+T",
      file_close_tab: "CmdOrCtrl+W",
    });
  });
});

// Ported from the old tab matcher's tests: the defaults behave as before.
describe("default window shortcuts", () => {
  it("need Ctrl or Cmd", () => {
    for (const k of ["t", "w", "Tab", "1", "z", "p"]) expect(match(key(k))).toBeNull();
  });

  it("leave Ctrl+T and Ctrl+W to the native menu", () => {
    expect(match(key("t", { ctrl: true }))).toBeNull();
    expect(match(key("t", { meta: true }))).toBeNull();
    expect(match(key("w", { ctrl: true }))).toBeNull();
  });

  it("map the tab combos", () => {
    expect(match(key("Tab", { ctrl: true }))).toBe("tabs.next");
    expect(match(key("Tab", { ctrl: true, shift: true }))).toBe("tabs.previous");
    expect(match(key("T", { ctrl: true, shift: true }))).toBe("tabs.reopenClosed");
    expect(match(key("t", { ctrl: true, shift: true }))).toBe("tabs.reopenClosed");
    for (let n = 1; n <= 9; n += 1) {
      expect(match(key(String(n), { ctrl: true }))).toBe(`tabs.select${n}`);
    }
    expect(match(key("0", { ctrl: true }))).toBeNull();
  });

  it("map undo, both redos, the palette and the inspector", () => {
    expect(match(key("z", { ctrl: true }))).toBe("edit.undo");
    expect(match(key("Z", { ctrl: true, shift: true }))).toBe("edit.redo");
    expect(match(key("y", { ctrl: true }))).toBe("edit.redo");
    expect(match(key("p", { ctrl: true }))).toBe("commandPalette.open");
    expect(match(key("k", { meta: true }))).toBe("view.toggleDetailPanel");
    expect(match(key("a", { ctrl: true }))).toBeNull();
    expect(match(key("Enter", { ctrl: true }))).toBeNull();
  });
});

describe("overrides", () => {
  it("replace a command's defaults, and an empty list removes it", () => {
    const table = compileWindowBindings({
      "commandPalette.open": ["Alt+P"],
      "edit.redo": [],
    });
    expect(matchWindowCommand(key("p", { ctrl: true }), table)).toBeNull();
    expect(
      matchWindowCommand({ ...key("p"), altKey: true, code: "KeyP" }, table),
    ).toBe("commandPalette.open");
    expect(matchWindowCommand(key("y", { ctrl: true }), table)).toBeNull();
    expect(bindingsFor("edit.undo", { "edit.redo": [] })).toEqual(["CmdOrCtrl+Z"]);
  });

  it("move the menu accelerator, or remove it", () => {
    const menu = menuAccelerators({ "tabs.new": ["CmdOrCtrl+Shift+N"], "tabs.close": [] });
    expect(menu.file_new_tab).toBe("CmdOrCtrl+Shift+N");
    expect(menu.file_close_tab).toBeNull();
  });
});

describe("conflicts", () => {
  it("names the command or reserved shortcut that holds a combo", () => {
    expect(conflictFor("CmdOrCtrl+K", "tabs.new", {})).toBe(
      "Show or hide the commit details panel",
    );
    expect(conflictFor("ctrl+k", "view.toggleDetailPanel", {})).toBeNull();
    expect(conflictFor("CmdOrCtrl+C", "tabs.new", {})).toBe("Copy");
    expect(conflictFor("CmdOrCtrl+Alt+K", "tabs.new", {})).toBeNull();
  });

  it("frees a combo once its owner is rebound", () => {
    const o = { "view.toggleDetailPanel": ["CmdOrCtrl+Shift+K"] };
    expect(conflictFor("CmdOrCtrl+K", "tabs.new", o)).toBeNull();
  });

  it("flags every command that shares a combo", () => {
    const ids = conflictingIds({ "tabs.new": ["CmdOrCtrl+K"] });
    expect([...ids].sort()).toEqual(["tabs.new", "view.toggleDetailPanel"]);
  });
});

describe("export and import", () => {
  it("round-trips overrides", () => {
    const o = { "tabs.new": ["CmdOrCtrl+Shift+N"], "edit.redo": [] };
    expect(importOverrides(exportOverrides(o))).toEqual({ overrides: o, skipped: [] });
  });

  it("drops unknown commands and bad combos, and says so", () => {
    const r = importOverrides(
      JSON.stringify({
        version: 1,
        keybindings: { nope: ["CmdOrCtrl+X"], "tabs.new": ["ctrl+shift+n", "Hyper+Q"] },
      }),
    );
    expect(r.overrides).toEqual({ "tabs.new": ["CmdOrCtrl+Shift+N"] });
    expect(r.skipped).toHaveLength(2);
  });

  it("refuses files that are not a profile", () => {
    expect(() => importOverrides("not json")).toThrow();
    expect(() => importOverrides("[]")).toThrow();
    expect(() => importOverrides('{"version":99,"keybindings":{}}')).toThrow();
  });
});
