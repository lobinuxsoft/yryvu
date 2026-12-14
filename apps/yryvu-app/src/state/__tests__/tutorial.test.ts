// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";

let dismissed = false;
const mutate = vi.fn(async (f: (p: unknown) => unknown) => {
  const next = f({ general: { tutorialDismissed: dismissed } }) as {
    general: { tutorialDismissed: boolean };
  };
  dismissed = next.general.tutorialDismissed;
});

vi.mock("../preferences", () => ({
  preferences: () => ({ general: { tutorialDismissed: dismissed } }),
  mutatePreferences: (f: (p: unknown) => unknown) => mutate(f),
}));

const { STEPS } = await import("../../components/Tutorial/steps");
const tutorial = await import("../tutorial");

describe("tutorial state", () => {
  beforeEach(() => {
    dismissed = false;
    mutate.mockClear();
    tutorial.setTutorialStep(null);
  });

  it("walks forward and back, and not before the first step", () => {
    tutorial.startTutorial();
    expect(tutorial.tutorialStep()).toBe(0);
    tutorial.previousTutorialStep();
    expect(tutorial.tutorialStep()).toBe(0);
    tutorial.nextTutorialStep();
    tutorial.nextTutorialStep();
    expect(tutorial.tutorialStep()).toBe(2);
    tutorial.previousTutorialStep();
    expect(tutorial.tutorialStep()).toBe(1);
  });

  it("finishing after the last step closes it and remembers", async () => {
    tutorial.startTutorial();
    for (let i = 0; i < STEPS.length; i++) tutorial.nextTutorialStep();
    expect(tutorial.tutorialStep()).toBeNull();
    await vi.waitFor(() => expect(dismissed).toBe(true));
  });

  it("skipping remembers too, and only writes once", async () => {
    tutorial.startTutorial();
    await tutorial.closeTutorial();
    expect(dismissed).toBe(true);
    tutorial.startTutorial();
    await tutorial.closeTutorial();
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("starts on its own only once, and never after it was dismissed", () => {
    dismissed = true;
    tutorial.maybeAutoStartTutorial();
    expect(tutorial.tutorialStep()).toBeNull();
    dismissed = false;
    tutorial.maybeAutoStartTutorial();
    expect(tutorial.tutorialStep()).toBe(0);
    tutorial.setTutorialStep(null);
    tutorial.maybeAutoStartTutorial();
    expect(tutorial.tutorialStep()).toBeNull();
  });
});
