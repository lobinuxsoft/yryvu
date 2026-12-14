#!/bin/sh
# post-merge: runs after a merge, including the merge that `git pull` does.
#   $1 = 1 when it was a squash merge.
# It can't stop the merge.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

# Remind you to install dependencies when a lock file changed.
changed=$(git diff --name-only ORIG_HEAD HEAD 2>/dev/null)
for lock in package-lock.json yarn.lock pnpm-lock.yaml bun.lock bun.lockb Cargo.lock poetry.lock Gemfile.lock composer.lock; do
  if printf '%s\n' "$changed" | grep -qE "(^|/)$lock\$"; then
    echo "post-merge: $lock changed; you may need to install dependencies." >&2
  fi
done

# Example: update submodules after every pull.
# git submodule update --init --recursive

exit 0
