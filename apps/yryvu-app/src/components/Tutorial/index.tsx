// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";

import {
  closeTutorial,
  nextTutorialStep,
  previousTutorialStep,
  tutorialStep,
} from "../../state/tutorial";
import { type Box, clipToViewport, placeCard, unionBox } from "./placement";
import { STEPS } from "./steps";

const PAD = 6;

function measure(selectors: readonly string[]): Box | null {
  const boxes: Box[] = [];
  for (const sel of selectors) {
    for (const el of Array.from(document.querySelectorAll(sel))) {
      const r = el.getBoundingClientRect();
      boxes.push({ left: r.left, top: r.top, width: r.width, height: r.height });
    }
  }
  const box = unionBox(boxes);
  if (!box) return null;
  return clipToViewport(
    {
      left: box.left - PAD,
      top: box.top - PAD,
      width: box.width + PAD * 2,
      height: box.height + PAD * 2,
    },
    window.innerWidth,
    window.innerHeight,
  );
}

/**
 * First-run tutorial overlay (#101): dims the window, highlights one
 * part of it and explains it in a small card. Esc skips; arrow keys
 * move between steps.
 */
export function Tutorial() {
  const [target, setTarget] = createSignal<Box | null>(null);
  const [cardPos, setCardPos] = createSignal({ left: 0, top: 0 });
  let cardEl: HTMLDivElement | undefined;
  let nextBtn: HTMLButtonElement | undefined;

  const step = () => {
    const i = tutorialStep();
    return i === null ? null : STEPS[i];
  };

  const remeasure = () => {
    const s = step();
    if (!s) return;
    const box = measure(s.targets);
    setTarget(box);
    const card = cardEl?.getBoundingClientRect();
    setCardPos(
      placeCard(
        box,
        { width: card?.width ?? 340, height: card?.height ?? 180 },
        window.innerWidth,
        window.innerHeight,
      ),
    );
  };

  createEffect(() => {
    if (tutorialStep() === null) return;
    // Measure after the card renders the new step's text.
    requestAnimationFrame(() => {
      remeasure();
      nextBtn?.focus();
    });
    // Panels can open, close or resize under the overlay.
    const timer = window.setInterval(remeasure, 400);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        void closeTutorial();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        nextTutorialStep();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        previousTutorialStep();
      }
    };
    window.addEventListener("resize", remeasure);
    window.addEventListener("keydown", onKey, true);
    onCleanup(() => {
      window.clearInterval(timer);
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("keydown", onKey, true);
    });
  });

  return (
    <Show when={step()}>
      {(s) => {
        const index = () => tutorialStep() ?? 0;
        const isLast = () => index() === STEPS.length - 1;
        return (
          <Portal>
            <div class="tutorial" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
              <Show when={target()} fallback={<div class="tutorial__backdrop" />}>
                {(box) => (
                  <div
                    class="tutorial__spotlight"
                    style={{
                      left: `${box().left}px`,
                      top: `${box().top}px`,
                      width: `${box().width}px`,
                      height: `${box().height}px`,
                    }}
                  />
                )}
              </Show>
              <div
                class="tutorial__card"
                ref={cardEl}
                style={{ left: `${cardPos().left}px`, top: `${cardPos().top}px` }}
              >
                <div class="tutorial__count">
                  {index() + 1} of {STEPS.length}
                </div>
                <h2 class="tutorial__title" id="tutorial-title">
                  {s().title}
                </h2>
                <p class="tutorial__body">{s().body}</p>
                <Show when={!target() && s().whenMissing}>
                  <p class="tutorial__hint">{s().whenMissing}</p>
                </Show>
                <div class="tutorial__actions">
                  <button
                    type="button"
                    class="dialog__btn tutorial__skip"
                    onClick={() => void closeTutorial()}
                  >
                    Skip tutorial
                  </button>
                  <Show when={index() > 0}>
                    <button type="button" class="dialog__btn" onClick={previousTutorialStep}>
                      Back
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="dialog__btn dialog__btn--primary"
                    ref={nextBtn}
                    onClick={nextTutorialStep}
                  >
                    {isLast() ? "Finish" : "Next"}
                  </button>
                </div>
              </div>
            </div>
          </Portal>
        );
      }}
    </Show>
  );
}
