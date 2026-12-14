// SPDX-License-Identifier: AGPL-3.0-or-later

/// Mirrors `yryvu_bridge::repo::lfs_progress::LfsProgress`.
export interface LfsProgress {
  direction: string;
  files: number;
  filesDone: number;
  bytes: number;
  bytesSeen: number;
  done: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/// The progress toast's text (#21). git-lfs only reports a file's size
/// once it starts on it, so the byte total covers the files started so
/// far.
export function lfsProgressText(p: LfsProgress): { title: string; message: string } {
  const title = p.direction === "upload" ? "Uploading LFS files" : "Downloading LFS files";
  const files = p.files === 1 ? "1 file" : `${p.files} files`;
  return {
    title,
    message: `${formatBytes(p.bytes)} of ${formatBytes(p.bytesSeen)} · ${p.filesDone} of ${files}`,
  };
}
