// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  For,
  Show,
  createEffect,
  createResource,
  createSignal,
  type JSX,
} from "solid-js";

import {
  exportGpgPublicKey,
  globalGitSettings,
  listGpgKeys,
  setGlobalGitSetting,
  type GlobalGitKey,
  type GlobalGitSettings,
  type GpgKeyInfo,
  type GpgPreferences,
} from "../../../ipc";
import { preferences, updatePreferences } from "../../../state/preferences";
import { notify } from "../../Notifications";
import { GenerateGpgKeyDialog } from "../../RightPanel/GenerateGpgKeyDialog";

/// Empty / whitespace input → `null` (mirrors `Tools.tsx` convention).
function normalize(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed.length === 0 ? null : trimmed;
}

type BoolField = Exclude<keyof GpgPreferences, "signingKeyId">;

/// Each toggle is kept in Yryvu's preferences; the ones with a `git`
/// entry are also written to the global `.gitconfig`, and their state
/// is read back from there, so Git in the terminal behaves the same.
const TOGGLES: ReadonlyArray<{
  field: BoolField;
  label: string;
  hint: string;
  git?: {
    key: GlobalGitKey;
    on: string;
    read: (g: GlobalGitSettings) => boolean;
  };
}> = [
  {
    field: "signCommitsByDefault",
    label: "Sign commits by default",
    hint: "Starts every commit with Sign commit ticked in the commit panel.",
  },
  {
    field: "signTagsByDefault",
    label: "Sign tags by default",
    hint: "Signs every annotated tag, from Yryvu or the terminal (tag.forceSignAnnotated).",
    git: {
      key: "tag.forceSignAnnotated",
      on: "true",
      read: (g) => g.forceSignAnnotated === true,
    },
  },
  {
    field: "sshSigningEnabled",
    label: "Use SSH signing",
    hint: "Sign with an SSH key instead of GPG (gpg.format=ssh). Put the path of your SSH public key in Key identifier. Needs Git 2.34 or newer.",
    git: {
      key: "gpg.format",
      on: "ssh",
      read: (g) => g.gpgFormat === "ssh",
    },
  },
];

/**
 * GPG signing preferences panel (issue #104, subset).
 *
 * Like GitKraken, the signing key, the SSH format and tag signing are
 * written to the global `.gitconfig` (`user.signingkey`, `gpg.format`,
 * `tag.forceSignAnnotated`) and read back from it; "Sign commits by
 * default" only presets the commit panel's Sign checkbox. Keys can be
 * picked from the gpg keyring, generated, and exported.
 *
 * Toggle rows reuse `.notifications-panel__*` styling, key-id input
 * reuses `.tools-panel__input` — both shapes are identical to the
 * existing Tools / Notifications panels.
 */
export function GpgPanel(): JSX.Element {
  const [keyIdLocal, setKeyIdLocal] = createSignal("");
  const [generateOpen, setGenerateOpen] = createSignal(false);
  const [armored, setArmored] = createSignal<string | null>(null);
  const [keyringNonce, setKeyringNonce] = createSignal(0);

  // Enumerate secret keys from the user's gpg keyring so the panel can
  // show an existing-keys picker instead of forcing manual fingerprint
  // entry. Re-fetched after Generate succeeds via `keyringNonce`.
  const [keyring] = createResource<GpgKeyInfo[], number>(keyringNonce, () =>
    listGpgKeys().catch(() => [] as GpgKeyInfo[]),
  );
  // The global `.gitconfig` is the source of truth for the key, the
  // format and tag signing; Git and the terminal read the same file.
  const [git, { refetch: refetchGit }] = createResource<GlobalGitSettings | null>(
    () => globalGitSettings().catch(() => null),
  );

  createEffect(() => {
    const prefs = preferences();
    if (!prefs || git.loading) return;
    setKeyIdLocal(git()?.signingKey ?? prefs.gpg.signingKeyId ?? "");
  });

  const persist = (patch: Partial<GpgPreferences>) => {
    if (!preferences()) return;
    void updatePreferences({ gpg: patch });
  };

  async function writeGit(key: GlobalGitKey, value: string | null) {
    try {
      await setGlobalGitSetting(key, value);
    } catch (e) {
      notify.error("Could not update your Git config", {
        message: String(e),
        category: "commit",
      });
    }
    await refetchGit();
  }

  async function saveKey(raw: string) {
    const value = normalize(raw);
    persist({ signingKeyId: value });
    await writeGit("user.signingkey", value);
  }

  const ready = () => preferences() !== undefined;
  const hasKey = () => keyIdLocal().trim().length > 0;

  async function copyPublicKey() {
    const selector = keyIdLocal().trim();
    if (!selector) return;
    try {
      const text = await exportGpgPublicKey(selector);
      setArmored(text);
      await navigator.clipboard.writeText(text);
      notify.success("Public key copied to clipboard", {
        message: "Paste into GitHub → Settings → SSH and GPG keys",
        category: "commit",
      });
    } catch (e) {
      notify.error("Could not export public key", {
        message: String(e),
        category: "commit",
      });
    }
  }

  const boolValue = (row: (typeof TOGGLES)[number]): boolean => {
    const g = git();
    if (row.git && g) return row.git.read(g);
    const prefs = preferences();
    return prefs ? prefs.gpg[row.field] : false;
  };

  const setToggle = (row: (typeof TOGGLES)[number], checked: boolean) => {
    persist({ [row.field]: checked });
    if (row.git) void writeGit(row.git.key, checked ? row.git.on : null);
  };

  return (
    <div class="preferences__section-body">
      <h3 class="preferences__section-title">Signing key</h3>
      <p class="ui-panel__helper">
        The key Git signs with: a GPG fingerprint, a{" "}
        <code>name@example.com</code> address, or the path of an SSH public
        key. It's saved as <code>user.signingkey</code> in your global{" "}
        <code>.gitconfig</code>, so Git in the terminal uses it too. A
        repository's own setting still wins inside that repository.
      </p>

      <div class="tools-panel__field">
        <label class="ui-panel__label" for="gpg-panel-key-id">
          Key identifier
        </label>
        <input
          id="gpg-panel-key-id"
          class="tools-panel__input"
          type="text"
          placeholder="ABCD1234EF567890"
          value={keyIdLocal()}
          disabled={!ready()}
          onInput={(e) => setKeyIdLocal(e.currentTarget.value)}
          onChange={(e) => void saveKey(e.currentTarget.value)}
        />
      </div>

      <Show when={(keyring() ?? []).length > 0}>
        <div class="gpg-panel__keyring">
          <h4 class="ui-panel__label">Keys in your gpg keyring</h4>
          <For each={keyring() ?? []}>
            {(k) => (
              <button
                type="button"
                class="gpg-panel__keyring-row"
                data-selected={
                  keyIdLocal().trim() === k.fingerprint ||
                  keyIdLocal().trim() === k.keyId
                    ? "true"
                    : "false"
                }
                onClick={() => {
                  setKeyIdLocal(k.fingerprint);
                  void (async () => {
                    await saveKey(k.fingerprint);
                    // A key from the gpg keyring signs with GPG, not SSH.
                    if (git()?.gpgFormat === "ssh") {
                      persist({ sshSigningEnabled: false });
                      await writeGit("gpg.format", null);
                    }
                  })();
                }}
              >
                <span class="gpg-panel__keyring-uid">{k.uid}</span>
                <code class="gpg-panel__keyring-id">{k.keyId}</code>
              </button>
            )}
          </For>
        </div>
      </Show>

      <div class="gpg-panel__actions">
        <button
          type="button"
          class="dialog__btn"
          disabled={!ready()}
          onClick={() => setGenerateOpen(true)}
        >
          Generate new GPG Key
        </button>
        <button
          type="button"
          class="dialog__btn"
          disabled={!ready()}
          onClick={() => setKeyringNonce((n) => n + 1)}
        >
          Reload GPG keys
        </button>
        <button
          type="button"
          class="dialog__btn dialog__btn--primary"
          disabled={!ready() || !hasKey()}
          onClick={() => void copyPublicKey()}
        >
          Copy public key
        </button>
      </div>
      <Show when={armored()}>
        <textarea
          class="dialog__armored"
          readonly
          rows="12"
          value={armored() ?? ""}
        />
      </Show>

      <h3 class="preferences__section-title gpg-panel__sub-heading">
        Defaults
      </h3>

      <div class="notifications-panel__rows">
        <For each={TOGGLES}>
          {(row) => (
            <label class="notifications-panel__row">
              <input
                type="checkbox"
                class="notifications-panel__toggle"
                checked={boolValue(row)}
                disabled={!ready() || git.loading}
                onChange={(e) => setToggle(row, e.currentTarget.checked)}
              />
              <span class="notifications-panel__label">
                <span class="notifications-panel__label-text">{row.label}</span>
                <span class="notifications-panel__hint">{row.hint}</span>
              </span>
            </label>
          )}
        </For>
      </div>

      <GenerateGpgKeyDialog
        open={generateOpen()}
        defaultName=""
        defaultEmail=""
        repoPath={null}
        onClose={() => setGenerateOpen(false)}
        onGenerated={() => {
          setGenerateOpen(false);
          // Refresh the keyring listing so the new key shows up
          // immediately as a picker row.
          setKeyringNonce((n) => n + 1);
        }}
      />
    </div>
  );
}
