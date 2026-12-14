#!/bin/sh
# pre-rebase: runs before a rebase starts.
#   $1 = branch it rebases onto, $2 = branch being rebased (empty for the current one).
# Exit with a non-zero status to stop the rebase.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

# Example: refuse to rebase a branch that is already on a remote.
# branch=${2:-$(git symbolic-ref --short HEAD 2>/dev/null)}
# if [ -n "$branch" ] && git branch -r --contains "$branch" | grep -q .; then
#   echo "pre-rebase: $branch is already pushed; rebasing it rewrites shared history." >&2
#   exit 1
# fi

exit 0
