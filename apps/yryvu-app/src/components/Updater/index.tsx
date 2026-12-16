// SPDX-License-Identifier: AGPL-3.0-or-later

import { createResource, onCleanup, onMount, Show } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";

import { Dialog } from "../Dialog";
import { ProgressBar } from "../ProgressBar";
import {
  checkForUpdate,
  checkOnStart,
  closeUpdateDialog,
  dialogOpen,
  failure,
  found,
  installUpdate,
  phase,
  received,
  RECHECK_INTERVAL_MS,
  recheckForUpdate,
  selfUpdateSupported,
  total,
} from "../../state/updater";

const RELEASES_URL = "https://github.com/lobinuxsoft/yryvu/releases/latest";
const STARTUP_DELAY_MS = 5000;

export function Updater() {
  const [supported] = createResource(selfUpdateSupported);

  onMount(() => {
    if (import.meta.env.DEV) return;
    const timer = checkOnStart()
      ? setTimeout(() => void checkForUpdate(false), STARTUP_DELAY_MS)
      : undefined;
    // A long session still learns about a release (#577). The same
    // preference turns it off, read on every tick so the toggle applies
    // without a restart.
    const interval = setInterval(() => {
      if (checkOnStart()) void recheckForUpdate();
    }, RECHECK_INTERVAL_MS);
    onCleanup(() => {
      clearTimeout(timer);
      clearInterval(interval);
    });
  });

  const busy = () => phase() === "downloading";
  const percent = () => (total() > 0 ? (received() / total()) * 100 : 0);

  return (
    <Dialog
      open={dialogOpen()}
      title="Update available"
      onClose={() => !busy() && closeUpdateDialog()}
      footer={
        <>
          <button
            class="dialog__btn"
            type="button"
            data-dismiss
            onClick={closeUpdateDialog}
            disabled={busy()}
          >
            Later
          </button>
          <Show
            when={supported()}
            fallback={
              <button
                class="dialog__btn dialog__btn--primary"
                type="button"
                onClick={() => void openUrl(RELEASES_URL)}
              >
                Open release page
              </button>
            }
          >
            <button
              class="dialog__btn dialog__btn--primary"
              type="button"
              onClick={() => void installUpdate()}
              disabled={busy()}
            >
              {busy() ? "Updating…" : "Install and restart"}
            </button>
          </Show>
        </>
      }
    >
      <div class="updater">
        <p class="updater__version">
          Yryvu {found()?.version} is available (you have {found()?.currentVersion}).
        </p>
        <Show when={found()?.body}>
          <pre class="updater__notes">{found()?.body}</pre>
        </Show>
        <Show when={!supported()}>
          <p class="updater__hint">
            This install is managed by your package manager, so Yryvu can't
            replace itself. Download the new version from the release page.
          </p>
        </Show>
        <Show when={busy()}>
          <ProgressBar
            label="Downloading"
            percent={percent()}
            indeterminate={total() === 0}
          />
        </Show>
        <Show when={phase() === "error"}>
          <p class="updater__error">{failure()}</p>
        </Show>
      </div>
    </Dialog>
  );
}
