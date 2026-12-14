// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";

vi.mock("../../../state/preferences", () => ({ preferences: () => undefined }));

describe("updateToast", () => {
  it("changes a shown toast and its history entry in place", async () => {
    const store = await import("../store");
    const id = store.notify("loading", "Downloading LFS files", { message: "0 B" });
    store.updateToast(id, { message: "1.0 MB" });
    expect(store.activeToasts().find((t) => t.id === id)?.message).toBe("1.0 MB");
    expect(store.history().find((t) => t.id === id)?.message).toBe("1.0 MB");
    store.updateToast("", { message: "ignored" });
    expect(store.activeToasts().find((t) => t.id === id)?.title).toBe("Downloading LFS files");
  });
});
