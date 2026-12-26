// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { redact } from "../redact";

describe("redact", () => {
  it.each([
    ["failed to open '/home/ada/secret project/.git/HEAD': denied", "failed to open <name>: denied"],
    ["could not read /home/ada/work/.git/index.lock", "could not read <path>"],
    ["could not read ~/work/notes", "could not read <path>"],
    ["cannot open C:\\Users\\Ada\\work\\a.txt now", "cannot open <path> now"],
    ["cannot open \\\\nas\\team\\repo", "cannot open <path>"],
    ["cannot delete feature/payroll", "cannot delete <path>"],
    ["fetch https://ada:hunter2@git.acme.com/x.git failed", "fetch <url> failed"],
    ["push to git@github.com:ada/secret.git rejected", "push to <url> rejected"],
    ["push to ssh://git@10.0.0.4:22/x rejected", "push to <url> rejected"],
    ["no signing key for ada@example.com", "no signing key for <email>"],
    ["could not resolve git.acme.com", "could not resolve <name>"],
    ["connection to 192.168.0.12:3000 refused", "connection to <host> refused"],
    ["bad credentials ghp_abc123DEF456", "bad credentials <secret>"],
    ["header Authorization: Bearer abc.def", "header Authorization: Bearer <secret>"],
    ["object 0123456789abcdef0123456789abcdef01234567 missing", "object <secret> missing"],
    ["conflict in secret-plan.md", "conflict in <name>"],
  ])("hides what names the user's work: %s", (input, output) => {
    expect(redact(input)).toBe(output);
  });

  it("hides the names it is told about, longest first", () => {
    const text = "payroll is locked by payroll-2027";
    expect(redact(text, ["payroll", "payroll-2027"])).toBe("<name> is locked by <name>");
  });

  it("keeps the part that explains the error", () => {
    const text = "Couldn't push: remote didn't answer (code=-9; class=Reference), git 2.51.0";
    expect(redact(text)).toBe(text);
  });
});
