// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from "@tauri-apps/api/core";

/** Mirrors `ssh_keygen::GenerateSshKeyRequest`. */
export interface GenerateSshKeyRequest {
  /** "ed25519" (default, instant) or "rsa4096" (seconds — spinner). */
  algorithm: "ed25519" | "rsa4096";
  /** Key comment, conventionally user@host or an email. */
  comment: string;
  /** Empty string = unencrypted private key. */
  passphrase: string;
  /** File stem under ~/.ssh, e.g. "yryvu_github". */
  fileName: string;
}

/** Mirrors `ssh_keygen::GeneratedSshKey`. */
export interface GeneratedSshKey {
  /** OpenSSH one-liner ready to paste into the provider settings. */
  publicKey: string;
  privateKeyPath: string;
  /** SHA256:… fingerprint. */
  fingerprint: string;
}

/** Mirrors `ssh_keygen::SshTestResult`. */
export interface SshTestResult {
  authenticated: boolean;
  /** Provider banner or ssh's own error text. */
  message: string;
}

/// Generate an SSH keypair under ~/.ssh (private key written 0600).
export function generateSshKey(
  req: GenerateSshKeyRequest,
): Promise<GeneratedSshKey> {
  return invoke<GeneratedSshKey>("generate_ssh_key", { req });
}

/// Verify SSH auth against `git@{host}` via the real `ssh -T` binary.
/// Provider-agnostic: exit 255 = failed, anything else = authenticated.
/// `privateKeyPath` pins the test to that identity (`-i` +
/// `IdentitiesOnly`) — without it a custom-named key outside the agent
/// false-negatives even when correctly installed on the provider.
export function testSshConnection(
  host: string,
  privateKeyPath?: string,
): Promise<SshTestResult> {
  return invoke<SshTestResult>("test_ssh_connection", {
    host,
    privateKeyPath: privateKeyPath ?? null,
  });
}

/// Append a Host block (IdentityFile + AddKeysToAgent yes) to
/// ~/.ssh/config so ssh and terminal git find the generated key.
/// Resolves false when the host is already configured by the user.
export function ensureSshConfigEntry(
  host: string,
  privateKeyPath: string,
): Promise<boolean> {
  return invoke<boolean>("ensure_ssh_config_entry", { host, privateKeyPath });
}

/// Load a private key into the running ssh-agent (non-interactive —
/// passphrase-protected keys reject with ssh-add's error).
export function addSshKeyToAgent(privateKeyPath: string): Promise<void> {
  return invoke<void>("add_ssh_key_to_agent", { privateKeyPath });
}

/// Read the `.pub` sibling of a generated private key (the private key
/// never crosses IPC).
export function readSshPublicKey(privateKeyPath: string): Promise<string> {
  return invoke<string>("read_ssh_public_key", { privateKeyPath });
}

/// Answer a Trust-On-First-Use prompt for an unknown SSH host (#508). A
/// fetch/push is blocked in the backend waiting on this: `true` trusts
/// the host (its key is appended to known_hosts) and lets the operation
/// proceed, `false` aborts it. Fire-and-forget — resolves immediately.
export function sshTofuResolve(
  sessionId: string,
  accept: boolean,
): Promise<void> {
  return invoke<void>("ssh_tofu_resolve", { sessionId, accept });
}

/// Answer the passphrase prompt for an encrypted SSH key (#508). The
/// fetch/push that asked is blocked waiting on this. `null` cancels: the
/// key is skipped and the operation tries the next credential. The
/// passphrase is kept in memory for that one operation only.
export function sshPassphraseResolve(
  sessionId: string,
  passphrase: string | null,
): Promise<void> {
  return invoke<void>("ssh_passphrase_resolve", { sessionId, passphrase });
}
