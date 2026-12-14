// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * First-run tutorial (#101). Opens once on its own, the first time a
 * repository is showing, until the user finishes or skips it; Help →
 * Show Tutorial runs it again from the first step.
 */

import { createSignal } from "solid-js";

import { STEPS } from "../components/Tutorial/steps";
import { mutatePreferences, preferences } from "./preferences";

/// Index of the step on screen, or null when the tutorial is closed.
export const [tutorialStep, setTutorialStep] = createSignal<number | null>(null);

let autoStarted = false;

export function startTutorial(): void {
  setTutorialStep(0);
}

export function nextTutorialStep(): void {
  const i = tutorialStep();
  if (i === null) return;
  if (i + 1 >= STEPS.length) {
    void closeTutorial();
    return;
  }
  setTutorialStep(i + 1);
}

export function previousTutorialStep(): void {
  const i = tutorialStep();
  if (i !== null && i > 0) setTutorialStep(i - 1);
}

/// Finish or skip: both close it and keep it from opening on its own.
export async function closeTutorial(): Promise<void> {
  setTutorialStep(null);
  if (preferences()?.general.tutorialDismissed) return;
  try {
    await mutatePreferences((current) => ({
      ...current,
      general: { ...current.general, tutorialDismissed: true },
    }));
  } catch (e) {
    console.warn("could not save that the tutorial was seen", e);
  }
}

/// Open the tutorial once per session if it was never finished or
/// skipped. Call when a repository is showing.
export function maybeAutoStartTutorial(): void {
  if (autoStarted) return;
  const prefs = preferences();
  if (!prefs || prefs.general.tutorialDismissed) return;
  autoStarted = true;
  startTutorial();
}
