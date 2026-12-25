// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createResource, createRoot } from "solid-js";
import { describe, expect, it } from "vitest";

import { valueOf } from "../resource";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("valueOf", () => {
  it("lets a view move on from loading to the error when a request fails", async () => {
    const drawn: string[] = [];
    const dispose = createRoot((d) => {
      const [details] = createResource<string>(async () => {
        throw new Error("commit not found");
      });
      createEffect(() => {
        const value = valueOf(details);
        drawn.push(details.loading ? "loading" : (value ?? String(details.error)));
      });
      return d;
    });
    await settle();
    expect(drawn[drawn.length - 1]).toBe("Error: commit not found");
    dispose();
  });

  it("is the value of a request that worked", async () => {
    const [details, dispose] = createRoot((d) => [
      createResource(async () => "a commit")[0],
      d,
    ]);
    await settle();
    expect(valueOf(details)).toBe("a commit");
    dispose();
  });
});
