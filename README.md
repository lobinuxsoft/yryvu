<div align="center">

<img src="site/assets/img/yryvu.webp" width="180" alt="The Yryvu logo, a black vulture with blue-violet plumage">

# Yryvu

**A Git client for Linux and Windows. It draws your repository as a graph, lets you work on it by hand and undoes what you just did.**

Developed by [lobinuxsoft](https://github.com/lobinuxsoft)

[Website](https://lobinuxsoft.github.io/yryvu/) · [Guide](https://lobinuxsoft.github.io/yryvu/guide.html) · [Download](https://github.com/lobinuxsoft/yryvu/releases/latest) · [Changelog](CHANGELOG.md)

</div>

![The Yryvu window, with branches on the left, the commit graph in the middle and the changed files on the right](site/assets/shots/graph.webp)

Yryvu is the Guaraní name of the black vulture, *Coragyps atratus*. The app is written in Rust with Tauri 2 and SolidJS.

## What it does

| | |
|---|---|
| **Stage a file, a hunk or a line**<br>Commit with amend, co-authors, templates and GPG or SSH signing.<br><br>![Staging a hunk and committing it](site/assets/shots/staging.gif) | **Drag a branch onto another**<br>Merge, rebase, fast-forward or cherry-pick from the graph.<br><br>![Dragging a branch onto main to merge it](site/assets/shots/drag-merge.gif) |
| **Undo and redo**<br>Commits, merges, resets, checkouts, stashes and more.<br><br>![Undoing and redoing a merge](site/assets/shots/undo.gif) | **Interactive rebase**<br>Reorder, reword, edit, squash, fix up or drop.<br><br>![Editing the list of an interactive rebase](site/assets/shots/rebase.gif) |
| **Conflict resolver**<br>Ours, theirs, the common ancestor and the output together.<br><br>![The conflict resolver](site/assets/shots/conflicts.webp) | **Search with `Ctrl+P`**<br>Commits by message, author or SHA, and files, branches, tags and stashes.<br><br>![Searching from the command palette](site/assets/shots/palette.gif) |

It also has:

- **Your uncommitted changes** as the top node of the graph, and filters by author, message, date, SHA or path.
- **Diffs** by hunk, inline, side by side or full file, with blame, image comparison and Markdown preview.
- **Pull requests and issues** from GitHub.com, GitLab.com and Codeberg: open, review and merge them, with a view that sorts the open ones by what needs you first. Self-hosted servers can be connected to clone from them.
- **Worktrees, submodules, stashes, patches and Git LFS** (LFS needs the `git-lfs` program).
- **Git Flow and GitHub Flow** operations.
- **Git hooks** with starter templates, and **SSH** keys generated and hosts confirmed from the app.
- **Profiles** with their own name, email and accounts.
- **Keyboard shortcuts** you can change and export.
- **Activity timeline** and an **integrated terminal**.
- **Eleven themes**, ten dark and one light, and [your own](docs/themes/CHEATSHEET.md).

## Website and guide

[lobinuxsoft.github.io/yryvu](https://lobinuxsoft.github.io/yryvu/) shows the features, and its [guide](https://lobinuxsoft.github.io/yryvu/guide.html) goes from opening a repository to rebasing one. The source is in [`site`](site).

## Install

Get the file for your system from the [latest release](https://github.com/lobinuxsoft/yryvu/releases/latest):

| System | File | Updates |
|---|---|---|
| Linux with glibc 2.39 or newer | `Yryvu_*_amd64.AppImage` | From inside the app |
| Debian 13, Ubuntu 24.04 and newer | `Yryvu_*_amd64.deb` | The app tells you, you install the new `.deb` |
| Windows, 64-bit | `Yryvu_*_x64_en-US.msi` | From inside the app |

Ubuntu 24.04, Debian 13 and Fedora 40 are the oldest releases with that glibc. `ldd --version` shows yours.

`checksums-sha256.txt`, next to them, lets you verify the download. For the AppImage, make it executable first:

```bash
chmod +x Yryvu_*_amd64.AppImage
./Yryvu_*_amd64.AppImage
```

## Build from source

You need Rust 1.85 or newer through [`rustup`](https://rustup.rs), [Bun](https://bun.sh) and, on Linux, the libraries Tauri uses:

```bash
sudo apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libsoup-3.0-dev
```

Then:

```bash
git clone https://github.com/lobinuxsoft/yryvu.git
cd yryvu/apps/yryvu-app
bun install
bun tauri dev
```

Signing in to GitHub from a build of your own needs an OAuth app; access tokens work without one. See [CONTRIBUTING.md](CONTRIBUTING.md#oauth-secrets-for-testing-the-integrations-panel).

### How the code is organised

- [`crates/yryvu-bridge`](crates/yryvu-bridge): the Git backend and the commands the interface calls. It uses [`gix`](https://github.com/Byron/gitoxide) first and [`git2`](https://github.com/rust-lang/git2-rs) where `gix` does not cover an operation yet.
- [`crates/graph-core`](crates/graph-core): places commits in the lanes of the graph. It has no interface code, so it can be tested alone.
- [`apps/yryvu-app`](apps/yryvu-app): the SolidJS interface and the Tauri shell.
- [`site`](site): the website and guide, plain HTML and CSS.

## Documentation

- [`CONTRIBUTING.md`](CONTRIBUTING.md): workflow, code standards and development setup
- [`docs/ROADMAP.md`](docs/ROADMAP.md) and [`docs/PROGRESS.md`](docs/PROGRESS.md): plan and current state
- [`docs/themes`](docs/themes): how to write a theme
- [`docs/research`](docs/research): notes on the interface patterns Yryvu draws from
- [`SECURITY.md`](SECURITY.md): how to report a vulnerability
- [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)

## Author

Yryvu and its website are developed by [lobinuxsoft](https://github.com/lobinuxsoft). Ideas and bug reports are welcome: **Help > Report an Issue** in the app, or the [issues](https://github.com/lobinuxsoft/yryvu/issues) here.

## License

[AGPL-3.0-or-later](LICENSE)
