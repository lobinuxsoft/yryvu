#!/bin/sh
# post-rewrite: runs after `git commit --amend` or `git rebase` rewrote commits.
#   $1 = "amend" or "rebase". Each line on stdin is "<old id> <new id>".
# It can't undo the rewrite.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

# Example: list what was rewritten.
# while read -r old new _; do
#   echo "post-rewrite ($1): $(git log -1 --format=%s "$new") $old -> $new"
# done

exit 0
