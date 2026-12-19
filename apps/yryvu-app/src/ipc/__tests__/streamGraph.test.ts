// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";

/// Each `new Channel()` is recorded so a test can push batches into the
/// channel of a specific stream, the way the backend does.
const channels: { onmessage?: (msg: unknown) => void }[] = [];
const invoke = vi.fn((_cmd: string, _args?: unknown) => Promise.resolve());

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage?: (msg: unknown) => void;
    constructor() {
      channels.push(this);
    }
  },
  invoke: (cmd: string, args?: unknown) => invoke(cmd, args),
}));

const { streamGraph } = await import("../commits");

const row = (sha: string) => ({ sha }) as never;

describe("streamGraph", () => {
  beforeEach(() => {
    channels.length = 0;
    invoke.mockClear();
  });

  it("passes its own channel to stream_graph", () => {
    streamGraph("/repo", () => {}, { limit: 10 });
    expect(invoke).toHaveBeenCalledWith(
      "stream_graph",
      expect.objectContaining({ repoPath: "/repo", limit: 10, onBatch: channels[0] }),
    );
  });

  it("never mixes batches of an older stream into a newer one", async () => {
    const oldRows: unknown[] = [];
    const newRows: unknown[] = [];
    const old = streamGraph("/repo", (r) => oldRows.push(...r));
    const fresh = streamGraph("/repo", (r) => newRows.push(...r));
    old.stop();

    // The old walk is still running in the backend and finishes first.
    channels[0].onmessage?.({ rows: [row("stale")], done: true, pinnedSha: null });
    channels[1].onmessage?.({ rows: [row("a")], done: false, pinnedSha: null });
    channels[1].onmessage?.({ rows: [row("b")], done: true, pinnedSha: null });

    await fresh.promise;
    expect(newRows).toEqual([row("a"), row("b")]);
    expect(oldRows).toEqual([]);
  });

  it("rejects when the command fails", async () => {
    invoke.mockImplementationOnce(() => Promise.reject(new Error("boom")));
    const handle = streamGraph("/repo", () => {});
    await expect(handle.promise).rejects.toThrow("boom");
  });
});
