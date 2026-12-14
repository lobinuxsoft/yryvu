#!/bin/sh
# pre-commit: runs before Git creates a commit, before you write the message.
# Exit with a non-zero status to stop the commit. `git commit --no-verify` skips it.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

# Stop the commit when the staged changes still contain conflict markers.
if git diff --cached -U0 --no-color | grep -qE '^\+(<<<<<<<|>>>>>>>)( |$)'; then
  echo "pre-commit: the staged changes still contain conflict markers:" >&2
  git diff --cached --name-only -G '^(<<<<<<<|>>>>>>>)( |$)' >&2
  exit 1
fi

# Example: stop on trailing whitespace and other whitespace errors.
# git diff --cached --check || exit 1

# Example: run your linter or formatter check.
# npm run lint || exit 1
# cargo fmt --all -- --check || exit 1

# Example: refuse files bigger than 5 MB.
# git diff --cached --name-only --diff-filter=AM | while IFS= read -r f; do
#   if [ "$(wc -c < "$f")" -gt 5242880 ]; then echo "pre-commit: $f is over 5 MB" >&2; exit 1; fi
# done || exit 1

exit 0
