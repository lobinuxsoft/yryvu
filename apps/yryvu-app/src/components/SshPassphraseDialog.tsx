// SPDX-License-Identifier: AGPL-3.0-or-later

import { createEffect, createSignal, Show } from "solid-js";

import { Dialog } from "./Dialog";
import {
  currentPassphrasePrompt,
  respondSshPassphrase,
} from "../state/ssh-passphrase";

/// Passphrase prompt for an encrypted SSH key with no agent (#508).
///
/// Raised when a fetch/push/clone reaches an on-disk key that is
/// passphrase-protected. The backend has blocked the operation waiting on
/// the answer. Cancel skips this key; the operation then tries the next
/// credential. The passphrase is used for that one operation and never
/// saved — the hint points at ssh-agent for not being asked again.
export function SshPassphraseDialog() {
  const prompt = currentPassphrasePrompt;
  const [value, setValue] = createSignal("");
  let input: HTMLInputElement | undefined;

  // Fresh, focused field for every prompt (including a retry after a
  // wrong passphrase), so nothing typed for one key leaks into the next.
  createEffect(() => {
    if (prompt()) {
      setValue("");
      queueMicrotask(() => input?.focus());
    }
  });

  const submit = () => {
    const pass = value();
    setValue("");
    respondSshPassphrase(pass === "" ? null : pass);
  };
  const cancel = () => {
    setValue("");
    respondSshPassphrase(null);
  };

  return (
    <Dialog
      open={prompt() !== null}
      title="SSH key passphrase"
      dismissOnBackdrop={false}
      onClose={cancel}
      footer={
        <>
          <button class="dialog__btn" type="button" onClick={cancel}>
            Skip key
          </button>
          <button
            class="dialog__btn dialog__btn--primary"
            type="button"
            disabled={value() === ""}
            onClick={submit}
          >
            Unlock
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value() !== "") submit();
        }}
      >
        <p>
          Enter the passphrase for <code>{prompt()?.keyName}</code> to connect
          to <code>{prompt()?.host}</code>.
        </p>
        <label class="dialog__field" style={{ "margin-top": "12px" }}>
          <span>Passphrase</span>
          <input
            ref={input}
            type="password"
            autocomplete="off"
            value={value()}
            onInput={(e) => setValue(e.currentTarget.value)}
          />
        </label>
        <Show when={prompt()?.retry}>
          <p class="dialog__error">Wrong passphrase, try again.</p>
        </Show>
        <p class="dialog__hint">
          Used for this operation only and never saved. To stop being asked,
          add the key to your SSH agent (<code>ssh-add</code>).
        </p>
      </form>
    </Dialog>
  );
}
