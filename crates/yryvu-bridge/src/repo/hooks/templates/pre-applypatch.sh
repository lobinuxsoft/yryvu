#!/bin/sh
# pre-applypatch: runs during `git am`, after the patch is applied and before it is committed.
# Exit with a non-zero status to stop before the commit.
# Added by Yryvu. Edit freely: uncomment the example you want, delete the rest.

# Example: run your pre-commit checks on the applied patch.
# hooks_dir=$(dirname "$0")
# [ -x "$hooks_dir/pre-commit" ] && exec "$hooks_dir/pre-commit"

exit 0
