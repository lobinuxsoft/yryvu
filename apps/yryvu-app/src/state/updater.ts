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

/// Preferences > General > Check for updates automatically: the startup
/// check and the periodic one.
export const [checkOnStart, setCheckOnStart] = persistedBool("updateCheck", true);

const [phase, setPhase] = createSignal<UpdatePhase>("idle");
const [found, setFound] = createSignal<Update | null>(null);
const [failure, setFailure] = createSignal("");
const [received, setReceived] = createSignal(0);
const [total, setTotal] = createSignal(0);
const [dialogOpen, setDialogOpen] = createSignal(false);

export { phase, found, failure, received, total, dialogOpen };

/// How often the app looks again while it stays open (#577).
export const RECHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/// A newer release is known and not installed yet. Drives the dot on the
/// About button and the status-bar segment, which stay after **Later**.
export function updateAvailable(): boolean {
  return phase() === "available" && found() !== null;
}

export function closeUpdateDialog(): void {
  setDialogOpen(false);
}

/// Bring back the dialog that **Later** closed.
export function openUpdateDialog(): void {
  if (found()) setDialogOpen(true);
}

/// Swap the known update, releasing the Rust-side handle of the old one.
function keep(update: Update | null): void {
  const previous = found();
  setFound(update);
  if (previous && previous !== update) void previous.close().catch(() => {});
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
    keep(update);
    setPhase(update ? "available" : "current");
    if (update) setDialogOpen(true);
  } catch (err) {
    setFailure(String(err));
    setPhase(manual ? "error" : "idle");
  }
}

let rechecking = false;

/// The periodic check: never opens the dialog and never shows "checking",
/// so an indicator already on screen doesn't flicker. A failure leaves
/// the state as it was; the next tick tries again.
export async function recheckForUpdate(): Promise<void> {
  if (rechecking || phase() === "checking" || phase() === "downloading") return;
  rechecking = true;
  try {
    const update = await check();
    // A manual check or an install started meanwhile owns the state now.
    if (phase() === "checking" || phase() === "downloading") {
      void update?.close().catch(() => {});
      return;
    }
    keep(update);
    if (update) setPhase("available");
    else if (phase() === "available") setPhase("current");
  } catch {
    // Offline or the feed is down: stay silent.
  } finally {
    rechecking = false;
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
