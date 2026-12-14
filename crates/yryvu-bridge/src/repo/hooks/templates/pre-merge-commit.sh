#!/bin/sh
# pre-merge-commit: runs before Git creates a merge commit (not for fast-forwards).
# Exit with a non-zero status to stop the merge. `git merge --no-verify` skips it.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

# Example: run the same checks as pre-commit.
# hooks_dir=$(dirname "$0")
# [ -x "$hooks_dir/pre-commit" ] && exec "$hooks_dir/pre-commit"

# Example: run the tests before merging.
# npm test || exit 1

exit 0
