// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal, type JSX, Match, Switch } from "solid-js";

import { getCommitDetails } from "../../ipc/commits";
import { Tooltip } from "../Tooltip";
import { formatDate } from "./BlameView";
import {
  annotationFor,
  annotationLabel,
  annotationTitle,
  type InlineBlameSource,
  type LineKindForBlame,
} from "./inlineBlameIndex";

/// Full commit messages already fetched for the hover, by `repo\0sha`.
/// Shared by every annotation so a run of lines from one commit asks once.
const messages = new Map<string, Promise<string>>();

function fullMessage(repo: string, sha: string): Promise<string> {
  const key = `${repo}\0${sha}`;
  let p = messages.get(key);
  if (!p) {
    p = getCommitDetails(repo, sha)
      .then((d) => (d.body ? `${d.summary}\n\n${d.body}` : d.summary))
      .catch(() => "");
    messages.set(key, p);
  }
  return p;
}

export interface InlineBlameProps {
  source: InlineBlameSource;
  kind: LineKindForBlame;
  oldNo: number | null | undefined;
  newNo: number | null | undefined;
  repoPath?: string;
  onJumpToCommit?: (sha: string) => void;
}

/// End-of-line blame annotation for the diff modes (#24). The slot is
/// always rendered while inline blame is on, with a fixed width, so the
/// lines don't reflow when the blame arrives.
export function InlineBlame(props: InlineBlameProps): JSX.Element {
  const annotation = () => annotationFor(props.source, props.kind, props.oldNo, props.newNo);
  const [message, setMessage] = createSignal<string | null>(null);

  const loadMessage = (sha: string) => {
    if (message() !== null || !props.repoPath) return;
    void fullMessage(props.repoPath, sha).then(setMessage);
  };

  return (
    <span class="diff-line__blame">
      <Switch>
        <Match when={annotation() === "uncommitted"}>
          <span class="diff-line__blame-text diff-line__blame-text--wip">
            Not committed yet
          </span>
        </Match>
        <Match when={typeof annotation() === "object" && annotation()}>
          {(a) => {
            const blame = a() as Exclude<ReturnType<typeof annotation>, "uncommitted" | undefined>;
            const title = () => {
              const base = annotationTitle(blame, formatDate);
              const full = message();
              if (!full) return base;
              return `${full}\n\n${base.split("\n").slice(1).join("\n")}`;
            };
            return (
              <Tooltip text={title()}>
                <button
                  type="button"
                  class="diff-line__blame-text"
                  onMouseEnter={() => loadMessage(blame.sha)}
                  onFocus={() => loadMessage(blame.sha)}
                  onClick={() => props.onJumpToCommit?.(blame.sha)}
                >
                  {annotationLabel(blame, formatDate)}
                </button>
              </Tooltip>
            );
          }}
        </Match>
      </Switch>
    </span>
  );
}
