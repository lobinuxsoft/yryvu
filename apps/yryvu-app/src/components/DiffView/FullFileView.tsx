// SPDX-License-Identifier: AGPL-3.0-or-later

import { For, type JSX, Show } from "solid-js";

import type { DiffHunk } from "../../ipc";
import { highlightLine } from "./highlight";
import { InlineBlame } from "./InlineBlame";
import type { InlineBlameSource } from "./inlineBlameIndex";
import { buildInlineMarkedLines, type LineMarker } from "./inlineProjection";

interface MarkerSigil {
  glyph: string;
  kind: LineMarker;
}

function sigil(marker: LineMarker): MarkerSigil {
  switch (marker) {
    case "added":
      return { glyph: "+", kind: "added" };
    case "removed":
      return { glyph: "-", kind: "removed" };
    default:
      return { glyph: " ", kind: "context" };
  }
}

interface InlineFullFileViewProps {
  fullContent: string;
  hunks: DiffHunk[];
  language?: string;
  /// Inline blame (#24), when the toggle is on.
  inlineBlame?: InlineBlameSource;
  repoPath?: string;
  onJumpToBlameCommit?: (sha: string) => void;
}

/// INLINE mode body. Full modified-side file with `+` / `-` / ` `
/// gutter markers. Shares the `.diff-line` styling with HUNK so colors
/// stay coherent.
export function InlineFullFileView(props: InlineFullFileViewProps): JSX.Element {
  const lines = () => buildInlineMarkedLines(props.fullContent, props.hunks);
  return (
    <div class="diff-file__inline-full">
      <For each={lines()}>
        {(line) => {
          const s = sigil(line.marker);
          const html = highlightLine(line.content, props.language);
          return (
            <div class="diff-line" data-kind={s.kind}>
              <span class="diff-line__gutter" />
              <span class="diff-line__no diff-line__no--old">
                {line.oldLineNo ?? ""}
              </span>
              <span class="diff-line__no diff-line__no--new">
                {line.newLineNo ?? ""}
              </span>
              <span class="diff-line__sigil">{s.glyph}</span>
              <span class="diff-line__content" innerHTML={html} />
              <Show when={props.inlineBlame}>
                {(src) => (
                  <InlineBlame
                    source={src()}
                    kind={line.marker}
                    oldNo={line.oldLineNo}
                    newNo={line.newLineNo}
                    repoPath={props.repoPath}
                    onJumpToCommit={props.onJumpToBlameCommit}
                  />
                )}
              </Show>
            </div>
          );
        }}
      </For>
    </div>
  );
}

interface ContentViewProps {
  content: string;
  language?: string;
}

/// CONTENT mode body. Plain file content, no diff markers, no gutter
/// sigil. Read-only — yryvu doesn't ship a Monaco editor surface yet,
/// so the dirty-file gate from GK's saga is a no-op here.
export function FileContentView(props: ContentViewProps): JSX.Element {
  const lines = () => {
    const split = props.content.split("\n");
    if (split.length > 0 && split[split.length - 1] === "") split.pop();
    return split;
  };
  return (
    <div class="diff-file__content-view">
      <For each={lines()}>
        {(line, idx) => {
          const html = highlightLine(line, props.language);
          return (
            <div class="diff-line" data-kind="context">
              <span class="diff-line__gutter" />
              <span class="diff-line__no diff-line__no--new">{idx() + 1}</span>
              <span class="diff-line__sigil"> </span>
              <span class="diff-line__content" innerHTML={html} />
            </div>
          );
        }}
      </For>
    </div>
  );
}

interface FullFileMissingProps {
  /// Reason we couldn't render the full file. Drives copy.
  reason: "binary" | "truncated" | "missing" | "loading" | "error";
  /// Optional error string when `reason === "error"`.
  detail?: string;
  /// File size in bytes for `binary` / `truncated` reasons.
  size?: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FullFileMissing(props: FullFileMissingProps): JSX.Element {
  switch (props.reason) {
    case "binary":
      return (
        <div class="diff-file__notice">
          Binary file — full content view not available
          {props.size ? ` (${formatBytes(props.size)}).` : "."}
        </div>
      );
    case "truncated":
      return (
        <div class="diff-file__notice">
          File too large ({props.size ? formatBytes(props.size) : "unknown"}) —
          full content view truncated. Switch to Hunk view or open externally.
        </div>
      );
    case "missing":
      return (
        <div class="diff-file__notice">
          File not present at the requested revision.
        </div>
      );
    case "loading":
      return <div class="diff-file__notice">Loading file content…</div>;
    case "error":
      return (
        <div class="diff-file__notice diff-file__notice--error">
          Failed to load file content
          {props.detail ? `: ${props.detail}` : "."}
        </div>
      );
  }
}
