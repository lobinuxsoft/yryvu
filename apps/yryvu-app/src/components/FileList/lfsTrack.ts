// SPDX-License-Identifier: AGPL-3.0-or-later

/// One "Track with LFS" entry in a changed file's context menu.
export interface LfsTrackEntry {
  label: string;
  /// What `git lfs track` gets.
  pattern: string;
}

/// Files whose LFS entries GitKraken leaves out: they configure Git
/// itself and must stay plain text.
const NEVER_TRACKED = new Set([".gitattributes", ".gitignore"]);

/// The LFS entries for `path` (repo-relative, `/` separators), as in
/// GitKraken's LFS submenu: the file itself, every file with its
/// extension, every file in its folder. Empty for Git's own files.
export function lfsTrackEntries(path: string): LfsTrackEntry[] {
  const slash = path.lastIndexOf("/");
  const name = path.slice(slash + 1);
  if (name === "" || NEVER_TRACKED.has(name)) return [];

  const entries: LfsTrackEntry[] = [
    { label: `Track '${path}' with LFS`, pattern: path },
  ];
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot);
    entries.push({
      label: `Track all '${ext}' files with LFS`,
      pattern: `*${ext}`,
    });
  }
  if (slash > 0) {
    const folder = path.slice(0, slash);
    entries.push({
      label: `Track all files in '${folder}/' with LFS`,
      pattern: `${folder}/**`,
    });
  }
  return entries;
}
