// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createSignal, For, Match, Switch } from "solid-js";

import { Dialog } from "./Dialog";
import {
  answerDeepLink,
  currentDeepLinkPrompt,
  type DeepLinkPrompt,
} from "../state/deepLinkPrompt";

/// Questions a `yryvu://repolink` can need answered before it opens
/// (#520): repo not found, several matches, remote missing, target
/// missing. Cancel, Escape or the backdrop abandon the link.
export function DeepLinkPromptDialog() {
  const prompt = currentDeepLinkPrompt;
  const [picked, setPicked] = createSignal("");
  const [remoteName, setRemoteName] = createSignal("");

  // Reset the inputs for each new prompt.
  createEffect(() => {
    const p = prompt();
    setPicked(p?.kind === "pick" ? p.paths[0] : "");
    setRemoteName(p?.kind === "addRemote" ? p.name : "");
  });

  const title = (p: DeepLinkPrompt | null) => {
    switch (p?.kind) {
      case "notFound":
        return "Repository not found";
      case "pick":
        return "Choose a repository";
      case "addRemote":
        return "Add the linked remote?";
      case "fetch":
        return "Fetch to find the link target?";
      default:
        return "";
    }
  };

  // Typed views of the current prompt, one per kind.
  const ofKind =
    <K extends DeepLinkPrompt["kind"]>(kind: K) =>
    () => {
      const p = prompt();
      return p?.kind === kind
        ? (p as Extract<DeepLinkPrompt, { kind: K }>)
        : undefined;
    };
  const notFound = ofKind("notFound");
  const pick = ofKind("pick");
  const addRemote = ofKind("addRemote");
  const fetchTarget = ofKind("fetch");

  const cancel = () => answerDeepLink(null);
  const btn = "dialog__btn";
  const primary = "dialog__btn dialog__btn--primary";

  const footer = () => (
    <>
      <button class={btn} type="button" data-dismiss onClick={cancel}>
        Cancel
      </button>
      <Switch>
        <Match when={notFound()}>
          <button
            class={btn}
            type="button"
            onClick={() => answerDeepLink({ kind: "notFound", choice: "open" })}
          >
            Open existing…
          </button>
          <button
            class={primary}
            type="button"
            onClick={() =>
              answerDeepLink({ kind: "notFound", choice: "clone" })
            }
          >
            Clone…
          </button>
        </Match>
        <Match when={pick()}>
          <button
            class={primary}
            type="button"
            disabled={!picked()}
            onClick={() => answerDeepLink({ kind: "pick", path: picked() })}
          >
            Open
          </button>
        </Match>
        <Match when={addRemote()}>
          <button
            class={primary}
            type="button"
            disabled={!remoteName().trim()}
            onClick={() =>
              answerDeepLink({ kind: "addRemote", name: remoteName() })
            }
          >
            Add remote
          </button>
        </Match>
        <Match when={fetchTarget()}>
          <button
            class={primary}
            type="button"
            onClick={() => answerDeepLink({ kind: "fetch" })}
          >
            Fetch
          </button>
        </Match>
      </Switch>
    </>
  );

  return (
    <Dialog
      open={prompt() !== null}
      title={title(prompt())}
      onClose={cancel}
      footer={footer()}
    >
      <Switch>
        <Match when={notFound()}>
          {(p) => (
            <p>
              None of the repositories opened in yryvu has the remote{" "}
              <code>{p().url}</code>. Open the folder where you already have it,
              or clone it.
            </p>
          )}
        </Match>
        <Match when={pick()}>
          {(p) => (
            <div class="dialog__field">
              <label for="deeplink-pick">
                More than one repository matches this link:
              </label>
              <select
                id="deeplink-pick"
                value={picked()}
                onChange={(e) => setPicked(e.currentTarget.value)}
              >
                <For each={p().paths}>
                  {(path) => <option value={path}>{path}</option>}
                </For>
              </select>
            </div>
          )}
        </Match>
        <Match when={addRemote()}>
          {(p) => (
            <>
              <p>
                <code>{p().repo}</code> has this repository's history but no
                remote for <code>{p().url}</code>.
              </p>
              <div class="dialog__field">
                <label for="deeplink-remote">Remote name</label>
                <input
                  id="deeplink-remote"
                  type="text"
                  value={remoteName()}
                  onInput={(e) => setRemoteName(e.currentTarget.value)}
                />
              </div>
            </>
          )}
        </Match>
        <Match when={fetchTarget()}>
          {(p) => (
            <p>
              The link points to {p().what}, which isn't in{" "}
              <code>{p().repo}</code> yet. Fetch from its remotes and look
              again?
            </p>
          )}
        </Match>
      </Switch>
    </Dialog>
  );
}
