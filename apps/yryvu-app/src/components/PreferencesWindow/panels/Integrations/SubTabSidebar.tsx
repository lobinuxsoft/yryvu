// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, type JSX } from "solid-js";

import { Tooltip } from "../../../Tooltip";
import { VISIBLE_PROVIDERS, type IntegrationType } from "./providerTable";
import { integrationState } from "./state";
import { isIntegrationConfigured } from "./tokenStorage";

/**
 * Provider sub-tab sidebar — the left rail inside Preferences >
 * Integrations. Mirror of `bundle:119112`'s
 * `orderedIntegrationSubTabTypes` rendering. Each row shows the
 * provider's badge + label + a tiny status dot reflecting the
 * current connection state so the user can see at a glance which
 * providers are connected.
 */
export function SubTabSidebar(props: {
  active: IntegrationType;
  onSelect: (type: IntegrationType) => void;
}): JSX.Element {
  return (
    <nav class="integrations-subtab" aria-label="Integration providers">
      <For each={VISIBLE_PROVIDERS}>
        {(provider) => {
          const isActive = () => props.active === provider.type;
          // "Connected" indicator dot reflects either the live mocked
          // state (just-connected, before persistence completes) OR
          // the persisted backend `configured` flag — whichever fires
          // first wins, which gives a snappy response on save.
          const isConnected = () =>
            integrationState(provider.type)().tag === "connected" ||
            isIntegrationConfigured(provider.type)();
          return (
            <button
              type="button"
              class="integrations-subtab__item"
              classList={{
                "integrations-subtab__item--active": isActive(),
              }}
              role="tab"
              aria-selected={isActive()}
              tabIndex={isActive() ? 0 : -1}
              onClick={() => props.onSelect(provider.type)}
            >
              <span
                class="integrations-provider-badge integrations-provider-badge--sm"
                style={{ background: provider.colorAccent }}
                aria-hidden="true"
              >
                {provider.initials}
              </span>
              <span class="integrations-subtab__label">{provider.label}</span>
              <Tooltip text={isConnected() ? "Connected" : "Not connected"}>
                <span
                  class="integrations-subtab__indicator"
                  classList={{
                    "integrations-subtab__indicator--connected": isConnected(),
                  }}
                  aria-label={isConnected() ? "Connected" : "Not connected"}
                />
              </Tooltip>
            </button>
          );
        }}
      </For>
    </nav>
  );
}
