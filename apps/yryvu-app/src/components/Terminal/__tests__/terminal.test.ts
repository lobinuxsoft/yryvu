// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { detectPlatform, type KeyLike, terminalKeyAction } from "../keys";
import {
  clampTerminalHeight,
  sessionsToClose,
  shellLabel,
  terminalTheme,
} from "../theme";

function key(over: Partial<KeyLike>): KeyLike {
  return {
    type: "keydown",
    key: "c",
    code: "KeyC",
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...over,
  };
}

describe("terminalKeyAction", () => {
  it("sends Ctrl+C to the shell on Linux, even with a selection", () => {
    expect(terminalKeyAction(key({ ctrlKey: true }), "linux", true)).toBe("shell");
  });

  it("copies with Ctrl+Shift+C and pastes with Ctrl+Shift+V on Linux and Windows", () => {
    for (const p of ["linux", "windows"] as const) {
      expect(terminalKeyAction(key({ ctrlKey: true, shiftKey: true, key: "C" }), p, true)).toBe(
        "copy",
      );
      expect(
        terminalKeyAction(key({ ctrlKey: true, shiftKey: true, key: "V", code: "KeyV" }), p, false),
      ).toBe("paste");
      expect(terminalKeyAction(key({ ctrlKey: true, key: "v", code: "KeyV" }), p, false)).toBe(
        "native",
      );
    }
  });

  it("copies with Ctrl+C on Windows only when text is selected", () => {
    expect(terminalKeyAction(key({ ctrlKey: true }), "windows", true)).toBe("copy");
    expect(terminalKeyAction(key({ ctrlKey: true }), "windows", false)).toBe("shell");
  });

  it("leaves Cmd shortcuts to the app on macOS and sends Ctrl to the shell", () => {
    expect(terminalKeyAction(key({ metaKey: true }), "mac", true)).toBe("native");
    expect(terminalKeyAction(key({ metaKey: true, key: "v" }), "mac", false)).toBe("native");
    expect(terminalKeyAction(key({ ctrlKey: true }), "mac", true)).toBe("shell");
  });

  it("keeps the panel toggle for the app", () => {
    const toggle = key({ ctrlKey: true, key: "`", code: "Backquote" });
    expect(terminalKeyAction(toggle, "linux", false)).toBe("native");
    expect(terminalKeyAction({ ...toggle, ctrlKey: false, metaKey: true }, "mac", false)).toBe(
      "native",
    );
  });

  it("ignores key-up and plain typing", () => {
    expect(terminalKeyAction(key({ type: "keyup", ctrlKey: true, shiftKey: true }), "linux", true))
      .toBe("shell");
    expect(terminalKeyAction(key({}), "windows", true)).toBe("shell");
    expect(terminalKeyAction(key({ ctrlKey: true, key: "k", code: "KeyK" }), "linux", false)).toBe(
      "shell",
    );
  });
});

describe("detectPlatform", () => {
  it("reads the user agent", () => {
    expect(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe("mac");
    expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("windows");
    expect(detectPlatform("Mozilla/5.0 (X11; Fedora; Linux x86_64)")).toBe("linux");
  });
});

describe("terminalTheme", () => {
  it("maps theme tokens and tints the selection", () => {
    const vars: Record<string, string> = {
      "--bg-0": "#0d101b",
      "--fg-0": " #caedf2 ",
      "--accent": "#5b64b8",
      "--danger": "#c66594",
    };
    const theme = terminalTheme((n) => vars[n] ?? "");
    expect(theme.background).toBe("#0d101b");
    expect(theme.foreground).toBe("#caedf2");
    expect(theme.selectionBackground).toBe("#5b64b855");
    expect(theme.red).toBe("#c66594");
    expect("green" in theme).toBe(false);
  });

  it("uses a non-hex accent as is", () => {
    const theme = terminalTheme((n) => (n === "--accent" ? "rgb(1, 2, 3)" : ""));
    expect(theme.selectionBackground).toBe("rgb(1, 2, 3)");
  });
});

describe("helpers", () => {
  it("labels the shell by its file name", () => {
    expect(shellLabel("/usr/bin/zsh")).toBe("zsh");
    expect(shellLabel("C:\\Program Files\\PowerShell\\7\\pwsh.exe")).toBe("pwsh");
    expect(shellLabel("cmd.exe")).toBe("cmd");
  });

  it("closes terminals whose repo tab is gone", () => {
    expect(sessionsToClose(["/a", "/b", "/c"], ["/b"])).toEqual(["/a", "/c"]);
    expect(sessionsToClose([], ["/b"])).toEqual([]);
  });
});

describe("clampTerminalHeight", () => {
  it("keeps the panel between its floor and the space available", () => {
    expect(clampTerminalHeight(50, 600)).toBe(120);
    expect(clampTerminalHeight(300, 600)).toBe(300);
    expect(clampTerminalHeight(900, 600)).toBe(600);
  });

  it("never drops below the floor when the window is tiny", () => {
    expect(clampTerminalHeight(300, 40)).toBe(120);
  });
});
