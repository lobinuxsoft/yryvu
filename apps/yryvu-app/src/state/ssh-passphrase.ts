// SPDX-License-Identifier: AGPL-3.0-or-later

import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";

import { sshPassphraseResolve } from "../ipc/ssh";

/// Payload of the `ssh-passphrase-prompt` event. Must match
/// `PassphrasePrompt` in `crates/yryvu-bridge/src/repo/remote/passphrase.rs`.
export interface SshPassphrasePrompt {
  sessionId: string;
  host: string;
  /** File name of the key, e.g. `id_ed25519`. */
  keyName: string;
  /** The previous passphrase for this key was wrong. */
  retry: boolean;
}

/// Must match `SSH_PASSPHRASE_PROMPT_EVENT` in the backend.
const SSH_PASSPHRASE_PROMPT_EVENT = "ssh-passphrase-prompt";

/// Concurrent operations (fetch-all across several SSH remotes) can each
/// ask, so prompts queue and are shown one at a time.
const [queue, setQueue] = createSignal<SshPassphrasePrompt[]>([]);

/// The prompt currently awaiting an answer, or `null`.
export const currentPassphrasePrompt = () => queue()[0] ?? null;

let unlisten: UnlistenFn | null = null;

/// Subscribe to backend passphrase prompts. Idempotent.
export async function mountSshPassphraseListener(): Promise<void> {
  if (unlisten) return;
  unlisten = await listen<SshPassphrasePrompt>(
    SSH_PASSPHRASE_PROMPT_EVENT,
    (event) => {
      setQueue((q) => [...q, event.payload]);
    },
  );
}

/// Answer the current prompt and advance the queue. `null` cancels. The
/// string is handed straight to the backend and not kept here.
export function respondSshPassphrase(passphrase: string | null): void {
  const prompt = currentPassphrasePrompt();
  if (!prompt) return;
  void sshPassphraseResolve(prompt.sessionId, passphrase);
  setQueue((q) => q.slice(1));
}
