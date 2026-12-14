#!/bin/sh
# post-checkout: runs after switching branches or checking out files.
#   $1 = previous commit, $2 = new commit, $3 = 1 for a branch switch, 0 for files.
# It can't stop the checkout.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

[ "$3" = "1" ] || exit 0

# Remind you to install dependencies when a lock file changed.
changed=$(git diff --name-only "$1" "$2" 2>/dev/null)
for lock in package-lock.json yarn.lock pnpm-lock.yaml bun.lock bun.lockb Cargo.lock poetry.lock Gemfile.lock composer.lock; do
  if printf '%s\n' "$changed" | grep -qE "(^|/)$lock\$"; then
    echo "post-checkout: $lock changed; you may need to install dependencies." >&2
  fi
done

# Example: install them automatically instead.
# printf '%s\n' "$changed" | grep -q 'package-lock.json' && npm install

exit 0
