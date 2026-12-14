// SPDX-License-Identifier: AGPL-3.0-or-later

import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { dismissToast, notify, updateToast } from "../Notifications";
import { lfsProgressText, type LfsProgress } from "./lfsProgressText";

/// Show Git LFS transfer progress (pull, push, the toolbar commands, a
/// diff Download) in one loading toast that follows the backend's
/// `lfs-progress` events and closes when the transfer ends (#21).
export async function listenLfsProgress(): Promise<UnlistenFn> {
  let toastId: string | null = null;
  return listen<LfsProgress>("lfs-progress", (e) => {
    const p = e.payload;
    if (p.done) {
      if (toastId) dismissToast(toastId);
      toastId = null;
      return;
    }
    const { title, message } = lfsProgressText(p);
    if (toastId) {
      updateToast(toastId, { title, message });
    } else {
      toastId = notify.loading(title, { message, category: "remoteSync" });
    }
  });
}
