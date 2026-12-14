// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import {
  comboFromEvent,
  displayCombo,
  eventMatches,
  formatCombo,
  isUsableCombo,
  normalizeCombo,
  parseCombo,
} from "../combo";

type Mods = { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean };

function ev(key: string, code: string, mods: Mods = {}) {
  return {
    key,
    code,
    ctrlKey: mods.ctrl ?? false,
    metaKey: mods.meta ?? false,
    altKey: mods.alt ?? false,
    shiftKey: mods.shift ?? false,
  };
}

describe("parseCombo / normalizeCombo", () => {
  it("reads the menu's own spellings", () => {
    expect(normalizeCombo("CmdOrCtrl+`")).toBe("CmdOrCtrl+Backquote");
    expect(normalizeCombo("CmdOrCtrl+Comma")).toBe("CmdOrCtrl+Comma");
    expect(normalizeCombo("cmdorctrl+shift+t")).toBe("CmdOrCtrl+Shift+T");
    expect(normalizeCombo("Shift+Alt+Ctrl+ArrowUp")).toBe("CmdOrCtrl+Alt+Shift+Up");
    expect(normalizeCombo("F5")).toBe("F5");
  });

  it("refuses what the menu could not take", () => {
    const bad = [
      "",
      "CmdOrCtrl+",
      "Hyper+K",
      "CmdOrCtrl+Ctrl+K",
      "CmdOrCtrl+F25",
      "CmdOrCtrl+é",
      "CmdOrCtrl++",
    ];
    for (const text of bad) {
      expect(parseCombo(text)).toBeNull();
    }
  });

  it("round-trips through formatCombo", () => {
    const c = parseCombo("Alt+Shift+Slash");
    expect(c).not.toBeNull();
    expect(formatCombo(c!)).toBe("Alt+Shift+Slash");
  });
});

describe("events", () => {
  it("takes letters from the layout and other keys from their position", () => {
    expect(formatCombo(comboFromEvent(ev("T", "KeyT", { ctrl: true, shift: true }))!)).toBe(
      "CmdOrCtrl+Shift+T",
    );
    expect(formatCombo(comboFromEvent(ev("!", "Digit1", { ctrl: true, shift: true }))!)).toBe(
      "CmdOrCtrl+Shift+1",
    );
    expect(formatCombo(comboFromEvent(ev("?", "Slash", { ctrl: true, shift: true }))!)).toBe(
      "CmdOrCtrl+Shift+Slash",
    );
    // macOS Option turns letters into symbols; the position still names it.
    expect(formatCombo(comboFromEvent(ev("†", "KeyT", { meta: true, alt: true }))!)).toBe(
      "CmdOrCtrl+Alt+T",
    );
  });

  it("ignores a bare modifier", () => {
    expect(comboFromEvent(ev("Control", "ControlLeft", { ctrl: true }))).toBeNull();
    expect(comboFromEvent(ev("Shift", "ShiftLeft", { shift: true }))).toBeNull();
  });

  it("matches Cmd or Ctrl for CmdOrCtrl, and nothing extra", () => {
    const c = parseCombo("CmdOrCtrl+K")!;
    expect(eventMatches(c, ev("k", "KeyK", { ctrl: true }))).toBe(true);
    expect(eventMatches(c, ev("k", "KeyK", { meta: true }))).toBe(true);
    expect(eventMatches(c, ev("k", "KeyK", { ctrl: true, shift: true }))).toBe(false);
    expect(eventMatches(c, ev("k", "KeyK"))).toBe(false);
  });

  it("matches events that carry no code", () => {
    const c = parseCombo("CmdOrCtrl+Backquote")!;
    const e = { key: "`", ctrlKey: true, metaKey: false, shiftKey: false };
    expect(eventMatches(c, e)).toBe(true);
  });
});

describe("isUsableCombo", () => {
  it("needs a modifier or a function key", () => {
    expect(isUsableCombo(parseCombo("K")!)).toBe(false);
    expect(isUsableCombo(parseCombo("Shift+K")!)).toBe(false);
    expect(isUsableCombo(parseCombo("Alt+K")!)).toBe(true);
    expect(isUsableCombo(parseCombo("F2")!)).toBe(true);
  });
});

describe("displayCombo", () => {
  it("reads naturally on each platform", () => {
    expect(displayCombo("CmdOrCtrl+Shift+T", false)).toBe("Ctrl+Shift+T");
    expect(displayCombo("CmdOrCtrl+Shift+T", true)).toBe("⇧⌘T");
    expect(displayCombo("CmdOrCtrl+Backquote", false)).toBe("Ctrl+`");
  });
});
