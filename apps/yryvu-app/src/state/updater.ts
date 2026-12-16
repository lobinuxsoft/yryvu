// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { createSignal } from "solid-js";

import { persistedBool } from "./storage";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "error";

/// Preferences > General > Check for updates on startup.
export const [checkOnStart, setCheckOnStart] = persistedBool("updateCheck", true);

const [phase, setPhase] = createSignal<UpdatePhase>("idle");
const [found, setFound] = createSignal<Update | null>(null);
const [failure, setFailure] = createSignal("");
const [received, setReceived] = createSignal(0);
const [total, setTotal] = createSignal(0);
const [dialogOpen, setDialogOpen] = createSignal(false);

export { phase, found, failure, received, total, dialogOpen };

export function closeUpdateDialog(): void {
  setDialogOpen(false);
}

/// The AppImage and the Windows installer can replace themselves; a
/// `.deb` can only point at the release page.
export function selfUpdateSupported(): Promise<boolean> {
  return invoke<boolean>("self_update_supported");
}

/// Ask the release feed for a newer version. A manual check opens the
/// dialog when one exists; the startup check stays silent otherwise.
export async function checkForUpdate(manual: boolean): Promise<void> {
  if (phase() === "checking" || phase() === "downloading") return;
  setPhase("checking");
  try {
    const update = await check();
    setFound(update);
    setPhase(update ? "available" : "current");
    if (update) setDialogOpen(true);
  } catch (err) {
    setFailure(String(err));
    setPhase(manual ? "error" : "idle");
  }
}

/// Download, verify the signature, install and restart.
export async function installUpdate(): Promise<void> {
  const update = found();
  if (!update || phase() === "downloading") return;
  setPhase("downloading");
  setReceived(0);
  setTotal(0);
  try {
    await update.downloadAndInstall((event) => {
      if (event.event === "Started") setTotal(event.data.contentLength ?? 0);
      else if (event.event === "Progress") setReceived((n) => n + event.data.chunkLength);
    });
    await relaunch();
  } catch (err) {
    setFailure(String(err));
    setPhase("error");
  }
}
