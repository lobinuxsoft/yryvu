// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Resource } from "solid-js";

/// The resource's value, or `undefined` when its last request failed.
/// Reading a failed resource throws, which stops the view halfway through
/// its update: the loading state stays on screen and the error next to it
/// never gets drawn.
export function valueOf<T>(resource: Resource<T>): T | undefined {
  return resource.error === undefined ? resource() : undefined;
}
