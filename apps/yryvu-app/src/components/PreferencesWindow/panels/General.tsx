// SPDX-License-Identifier: AGPL-3.0-or-later

import { Show, createEffect, createResource, createSignal, type JSX } from "solid-js";

import {
  globalGitSettings,
  setGlobalGitSetting,
  type GlobalGitSettings,
} from "../../../ipc";
import { preferences, updatePreferences } from "../../../state/preferences";
import {
  checkBranchName,
  fieldErrorMessage,
} from "../../Onboarding/InitDialog/validation";
import {
  AUTO_FETCH_MAX_SECS,
  AUTO_FETCH_MIN_SECS,
  intervalMinutes,
} from "../../AppShell/autoFetchSchedule";
import { checkOnStart, setCheckOnStart } from "../../../state/updater";
import { AUTOCRLF_OPTIONS, isWindows } from "./generalOptions";

/**
 * General preferences (issue #102), the GitKraken options Yryvu can
 * honour: background fetch and prune, the branch new repositories
 * start on, and the global Git settings for line endings
 * (`core.autocrlf`) and, on Windows, long paths (`core.longpaths`). The
 * Git ones are written to your global `.gitconfig`, so the terminal and
 * other tools see the same value.
 */
export function GeneralPanel(): JSX.Element {
  const [branchLocal, setBranchLocal] = createSignal("");
  const [branchError, setBranchError] = createSignal<string | null>(null);
  const [gitError, setGitError] = createSignal<string | null>(null);
  const [git, { refetch }] = createResource<GlobalGitSettings | null>(async () => {
    try {
      return await globalGitSettings();
    } catch (err) {
      setGitError(String(err));
      return null;
    }
  });

  createEffect(() => {
    const prefs = preferences();
    if (prefs) setBranchLocal(prefs.general.defaultBranchName ?? "main");
  });

  const saveBranch = (raw: string) => {
    const err = fieldErrorMessage(checkBranchName(raw));
    if (err) {
      setBranchError(err);
      return;
    }
    setBranchError(null);
    void updatePreferences({ general: { defaultBranchName: raw.trim() } });
  };

  const saveGit = async (key: "core.autocrlf" | "core.longpaths", value: string | null) => {
    setGitError(null);
    try {
      await setGlobalGitSetting(key, value);
    } catch (err) {
      setGitError(String(err));
    }
    await refetch();
  };

  const general = () => preferences()?.general;
  const [minutesLocal, setMinutesLocal] = createSignal("10");
  createEffect(() => {
    const g = general();
    if (g) setMinutesLocal(String(intervalMinutes(g.autoFetchIntervalSecs)));
  });
  const saveMinutes = (raw: string) => {
    const mins = Math.round(Number(raw));
    const secs = Number.isFinite(mins)
      ? Math.min(Math.max(mins * 60, AUTO_FETCH_MIN_SECS), AUTO_FETCH_MAX_SECS)
      : 600;
    setMinutesLocal(String(secs / 60));
    void updatePreferences({ general: { autoFetchIntervalSecs: secs } });
  };

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Fetching</h3>
      <label class="notifications-panel__row">
        <input
          type="checkbox"
          class="notifications-panel__toggle"
          checked={general()?.autoFetchEnabled ?? true}
          disabled={!general()}
          onChange={(e) =>
            void updatePreferences({
              general: { autoFetchEnabled: e.currentTarget.checked },
            })
          }
        />
        <span class="notifications-panel__label">
          <span class="notifications-panel__label-text">Fetch automatically</span>
          <span class="notifications-panel__hint">
            Fetches every remote of the open repository in the background.
            It never asks for an SSH passphrase; fetch by hand for those.
          </span>
        </span>
      </label>
      <div class="editor-panel__field editor-panel__field--narrow">
        <label class="ui-panel__label" for="general-fetch-minutes">
          Every (minutes)
        </label>
        <input
          id="general-fetch-minutes"
          class="editor-panel__input editor-panel__input--numeric"
          type="number"
          min={AUTO_FETCH_MIN_SECS / 60}
          max={AUTO_FETCH_MAX_SECS / 60}
          step={1}
          value={minutesLocal()}
          disabled={!general() || general()?.autoFetchEnabled === false}
          onInput={(e) => setMinutesLocal(e.currentTarget.value)}
          onChange={(e) => saveMinutes(e.currentTarget.value)}
        />
      </div>
      <label class="notifications-panel__row">
        <input
          type="checkbox"
          class="notifications-panel__toggle"
          checked={general()?.autoPrune ?? true}
          disabled={!general()}
          onChange={(e) =>
            void updatePreferences({
              general: { autoPrune: e.currentTarget.checked },
            })
          }
        />
        <span class="notifications-panel__label">
          <span class="notifications-panel__label-text">Prune on fetch</span>
          <span class="notifications-panel__hint">
            Removes remote branches that were deleted on the remote, on
            every fetch (automatic or by hand).
          </span>
        </span>
      </label>

      <label class="notifications-panel__row">
        <input
          type="checkbox"
          class="notifications-panel__toggle"
          checked={checkOnStart()}
          onChange={(e) => setCheckOnStart(e.currentTarget.checked)}
        />
        <span class="notifications-panel__label">
          <span class="notifications-panel__label-text">Check for updates automatically</span>
          <span class="notifications-panel__hint">
            Looks for a newer release a few seconds after launch and every
            6 hours while Yryvu stays open. You can also check from About.
          </span>
        </span>
      </label>

      <h3 class="preferences__section-title">New repositories</h3>
      <div class="tools-panel__field">
        <label class="ui-panel__label" for="general-default-branch">
          Default branch name
        </label>
        <input
          id="general-default-branch"
          class="tools-panel__input"
          type="text"
          placeholder="main"
          value={branchLocal()}
          disabled={!preferences()}
          onInput={(e) => setBranchLocal(e.currentTarget.value)}
          onChange={(e) => saveBranch(e.currentTarget.value)}
        />
        <p class="ui-panel__helper">
          {branchError() ?? "The branch File > Init Repo starts on."}
        </p>
      </div>

      <h3 class="preferences__section-title">Git settings</h3>
      <p class="ui-panel__helper">
        Saved in your global <code>.gitconfig</code>, so they apply to every
        repository and to Git in the terminal too.
      </p>

      <div class="tools-panel__field">
        <label class="ui-panel__label" for="general-autocrlf">
          Line endings (core.autocrlf)
        </label>
        <select
          id="general-autocrlf"
          class="editor-panel__select"
          disabled={git.loading || !git()}
          value={git()?.autocrlf ?? ""}
          onChange={(e) =>
            void saveGit("core.autocrlf", e.currentTarget.value || null)
          }
        >
          {AUTOCRLF_OPTIONS.map((o) => (
            <option value={o.value} selected={(git()?.autocrlf ?? "") === o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      <Show when={isWindows()}>
        <label class="notifications-panel__row">
          <input
            type="checkbox"
            class="notifications-panel__toggle"
            checked={git()?.longpaths ?? false}
            disabled={git.loading || !git()}
            onChange={(e) =>
              void saveGit("core.longpaths", e.currentTarget.checked ? "true" : null)
            }
          />
          <span class="notifications-panel__label">
            <span class="notifications-panel__label-text">Allow long paths</span>
            <span class="notifications-panel__hint">
              Lets Git handle files whose full path is longer than 260
              characters (core.longpaths).
            </span>
          </span>
        </label>
      </Show>

      <Show when={gitError()}>
        {(msg) => <p class="githooks-panel__error">{msg()}</p>}
      </Show>
    </div>
  );
}
