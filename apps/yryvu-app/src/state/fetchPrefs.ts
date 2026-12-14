// SPDX-License-Identifier: AGPL-3.0-or-later

import { preferences } from "./preferences";

/// Preferences > General > Prune on fetch, for every fetch Yryvu runs.
export function pruneOnFetch(): boolean {
  return preferences()?.general.autoPrune ?? true;
}
