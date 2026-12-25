# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| Latest release on `main` | Yes |
| `development` branch | Best-effort |
| Older releases | No |

As an early-stage project, only the latest release receives security updates.

## Reporting a Vulnerability

**Please do NOT open a public issue.** Instead:

1. **Preferred**: Open a [private security advisory](https://github.com/lobinuxsoft/yryvu/security/advisories/new) on GitHub. The maintainer is notified privately and a CVE can be coordinated if needed.
2. **Alternative**: Contact the maintainer directly through a private GitHub Discussion message.
3. Include as much detail as possible: affected version, reproduction steps, expected vs. actual behaviour, and the impact you believe the issue has.

## Response Timeline

- **Acknowledgment**: within 72 hours
- **Initial assessment**: within 1 week
- **Coordinated disclosure timeline**: agreed with reporter after assessment

## Scope

This policy applies to:

- The Yryvu application source code (Rust backend, Tauri shell, SolidJS frontend)
- The git-backend implementation (`gix` + `git2` hybrid in `crates/yryvu-bridge/src/repo/`)
- The integrations layer (OAuth flow, PAT entry, keyring storage, sidecar config — `crates/yryvu-bridge/src/integrations/`)
- The undo log sidecar (`.git/yryvu-undo.json`)
- Any pre-built release binaries published from this repository

**Out of scope**:

- Third-party crates (`gix`, `git2`, `oauth2`, `keyring`, `tauri`, etc.) — report to their respective projects.
- User-supplied repository contents — Yryvu reads what `git` reads; if `git` parses it safely, Yryvu does too.
- The user's OS-level keyring backend (libsecret, macOS Keychain, Windows Credential Vault).

## Security Considerations

Yryvu handles several classes of sensitive data:

- **OAuth access tokens** (GitHub, GitLab, Bitbucket, Azure DevOps, Jira) — stored in the OS keyring under service `io.yryvu.integrations`. Never logged, never written to disk in plaintext.
- **Personal Access Tokens (PATs)** — same storage path as OAuth tokens.
- **OAuth client secrets** — baked into release binaries via build-time env vars (`CHAJA_*_OAUTH_CLIENT_SECRET`). Considered "extractable from the binary" by design (consistent with all desktop OAuth clients); never present in source code.
- **Local repository contents** — read with the same access the OS gives to the user.
- **Sidecar files** in `.git/` (e.g. `yryvu-undo.json`) and the app config dir (`integrations.json`) — written with `0600` permissions, atomic-write to prevent partial-write corruption.

### Best Practices for Users

1. Only authorize Yryvu to access repositories / orgs you trust.
2. Use OAuth (preferred) over PATs when possible — narrower scopes + revocable per-app.
3. Revoke OAuth grants you no longer use from your provider's settings page.
4. Keep the application updated (release notes call out security fixes explicitly).

## Known Limitations

Checked on 2026-12-24 with `cargo audit`. Everything fixable inside the current version ranges is fixed. These findings remain, and each has its reason in [`.cargo/audit.toml`](.cargo/audit.toml):

- **gix 0.68** pulls in gix-features without SHA-1 collision detection, plus smaller issues in gix-date, gix-worktree-state and faster-hex. The fix is a gix major upgrade, tracked as a follow-up. Yryvu checks out files through git2, not gix-worktree-state.
- **git2 0.19** has four unsoundness advisories in APIs Yryvu doesn't call (`Remote::list()`, buffer-created blame hunks, `Buf`, `DiffBinaryFile::data()`). The fix is git2 0.22, tracked as a follow-up.
- **ssh-key 0.6** (key generation and SSH commit signing) depends on `rsa`, `crypto-bigint` and `curve25519-dalek` versions with timing or AVX-512 advisories. The fixed versions need ssh-key 0.7, which isn't a stable release yet. These affect local key operations only.
- **Tauri 2's own dependencies** (quick-xml, glib 0.18, zbus/zvariant, proc-macro-error) move when Tauri moves.
- **chrono** is marked unmaintained, with no replacement published.

Release builds are made by GitHub Actions pinned to commit SHAs, and workflows run with read-only tokens except for the steps that publish a release.

## Recognition

Contributors who responsibly report valid issues will be credited in release notes (unless they prefer anonymity).
