// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

import { dismissToast, notify } from "../../components/Notifications/store";

/**
 * Provider requests (GitHub, GitLab, Gitea) never time out on their own
 * while waiting for the server to answer: if the server stays silent,
 * the user decides when to give up. After `SLOW_REQUEST_MS` a toast with
 * a Cancel button appears; pressing it ends the request in the backend
 * (which closes the connection) and the call rejects with
 * `REQUEST_CANCELLED`.
 */
export const SLOW_REQUEST_MS = 5000;

/// Error text the backend returns for a cancelled request.
export const REQUEST_CANCELLED = "Request cancelled.";

let seq = 0;

function nextOpId(): string {
  seq += 1;
  return `provider-${Date.now().toString(36)}-${seq}`;
}

/// `invoke` for a provider command: tags the call so it can be cancelled
/// and offers Cancel once it has been waiting a while.
export function invokeProvider<T>(
  command: string,
  args: Record<string, unknown>,
): Promise<T> {
  const opId = nextOpId();
  let toastId: string | undefined;
  const timer = setTimeout(() => {
    toastId = notify("loading", "Waiting for the server to answer…", {
      message: "It hasn't replied yet. You can keep waiting or cancel.",
      duration: "forever",
      actions: [
        {
          label: "Cancel",
          onClick: () => {
            void invoke<boolean>("cancel_provider_request", { opId }).catch(
              (err: unknown) => console.warn("could not cancel request", err),
            );
          },
        },
      ],
    });
  }, SLOW_REQUEST_MS);
  return invoke<T>(command, { ...args, opId }).finally(() => {
    clearTimeout(timer);
    if (toastId !== undefined) dismissToast(toastId);
  });
}

/// True when `err` is the rejection of a request the user cancelled.
export function isRequestCancelled(err: unknown): boolean {
  return String(err).includes(REQUEST_CANCELLED);
}
