// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Git-domain icons: branches, remotes, pull requests, tags, commit
 * markers. Status indicators (check / dash / alert) live in
 * `./status.tsx`; toolbar actions (stash, undo/redo, arrows) live in
 * `./actions.tsx`.
 */

import { base, type IconProps } from "./_base";

export const IconBranch = (p?: IconProps) =>
  base(
    <>
      <circle cx="4" cy="3" r="1.5" />
      <circle cx="4" cy="13" r="1.5" />
      <circle cx="12" cy="6" r="1.5" />
      <path d="M4 4.5v7" />
      <path d="M4 9c0-2 2-2.5 4-2.5h2.5" />
    </>,
    p,
  );

export const IconCloud = (p?: IconProps) =>
  base(
    <path d="M4.5 12a3 3 0 0 1 .3-5.98 4 4 0 0 1 7.7 1.5A2.5 2.5 0 0 1 12 12z" />,
    p,
  );

export const IconTag = (p?: IconProps) =>
  base(
    <>
      <path d="M2 2.5h5l6.5 6.5a1 1 0 0 1 0 1.4l-3.1 3.1a1 1 0 0 1-1.4 0L2.5 7V2.5z" />
      <circle cx="5" cy="5" r="0.8" fill="currentColor" />
    </>,
    p,
  );

export const IconCodeCommit = (p?: IconProps) =>
  base(
    <>
      <circle cx="8" cy="8" r="2.5" />
      <path d="M1.5 8h3.5" />
      <path d="M11 8h3.5" />
    </>,
    p,
  );
