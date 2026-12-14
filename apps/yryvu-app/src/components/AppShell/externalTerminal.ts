// SPDX-License-Identifier: AGPL-3.0-or-later

import { openExternalTerminal } from "../../ipc";
import { openPreferences, repoPath } from "../../state";
import { notify } from "../Notifications";
import { isNotConfigured } from "./externalTerminalError";

/**
 * View > Open External Terminal (GitKraken's "Open External Terminal"):
 * opens the terminal from Preferences > Tools in the active repo. With
 * none set, it says so and opens that section, like GitKraken's warning.
 */
export async function openExternalTerminalForRepo(path = repoPath()): Promise<void> {
  if (!path) {
    notify.info("No repository open", {
      message: "Open a repository to start a terminal in it.",
    });
    return;
  }
  try {
    await openExternalTerminal(path);
  } catch (err) {
    if (isNotConfigured(err)) {
      notify.info("Choose a terminal first", {
        message: "Set the terminal to open in Preferences > Tools.",
      });
      openPreferences("tools");
      return;
    }
    notify.error("Couldn't open the terminal", { message: String(err) });
  }
}
