// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/// Mirrors `yryvu_bridge::repo::hooks::HookEntry`. The `path` field is
/// the absolute on-disk path, already accounting for the `.disabled`
/// suffix when applicable — the frontend doesn't need to recompute it.
export interface HookEntry {
  name: string;
  enabled: boolean;
  path: string;
}

/// List the hooks in the active hooks directory for a repo. Resolves
/// `core.hooksPath` first; falls back to `<repo>/.git/hooks`. Empty
/// vec when the directory doesn't exist.
export function listHooks(repoPath: string): Promise<HookEntry[]> {
  return invoke<HookEntry[]>("list_hooks", { repoPath });
}

/// Toggle a hook by renaming the file to/from the `.disabled` suffix.
/// Idempotent — calling with the current state is a no-op. Errors with
/// NotFound when neither the active nor `.disabled` file exists.
export function setHookEnabled(
  repoPath: string,
  name: string,
  enabled: boolean,
): Promise<void> {
  return invoke<void>("set_hook_enabled", { repoPath, name, enabled });
}

/// Open a hook script with the OS default app for shell scripts. The
/// backend resolves the on-disk file (active or `.disabled`) before
/// delegating to `tauri-plugin-opener`.
export function openHookScript(repoPath: string, name: string): Promise<void> {
  return invoke<void>("open_hook_script", { repoPath, name });
}

/// Mirrors `yryvu_bridge::repo::hooks::HookState`.
export type HookState = "active" | "disabled" | "notExecutable" | "missing";

/// One row of the hooks overview. `known` means it's one of the hooks
/// Git runs (and so has a starter template); other scripts found in the
/// folder come last with `known: false`.
export interface HookStatus {
  name: string;
  state: HookState;
  known: boolean;
  path: string | null;
}

/// Mirrors `yryvu_bridge::repo::hooks::HooksOverview`.
export interface HooksOverview {
  dir: string;
  /** `core.hooksPath` points somewhere other than `.git/hooks`. */
  customDir: boolean;
  /** Husky, lefthook or pre-commit when their scripts are detected. */
  manager: string | null;
  hooks: HookStatus[];
}

/// Every hook Git knows about with its state, plus any other script in
/// the hooks folder.
export function hooksOverview(repoPath: string): Promise<HooksOverview> {
  return invoke<HooksOverview>("hooks_overview", { repoPath });
}

/// Write Yryvu's starter script for `name` and open it in the OS
/// editor. Refuses when a script (active or disabled) already exists.
export function installHookTemplate(
  repoPath: string,
  name: string,
): Promise<void> {
  return invoke<void>("install_hook_template", { repoPath, name });
}

/// Add the missing exec bit so Git runs the script (Linux and macOS).
export function makeHookExecutable(
  repoPath: string,
  name: string,
): Promise<void> {
  return invoke<void>("make_hook_executable", { repoPath, name });
}

/// Set this repo's `core.hooksPath`, or clear it with `null`.
export function setHooksPath(
  repoPath: string,
  dir: string | null,
): Promise<void> {
  return invoke<void>("set_hooks_path", { repoPath, dir });
}
