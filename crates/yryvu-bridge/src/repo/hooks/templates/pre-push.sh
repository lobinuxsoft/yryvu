#!/bin/sh
# pre-push: runs before `git push` sends anything.
#   $1 = remote name, $2 = remote URL.
#   Each line on stdin is "<local ref> <local id> <remote ref> <remote id>".
# Exit with a non-zero status to stop the push. `git push --no-verify` skips it.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

remote="$1"
zero=$(git hash-object --stdin </dev/null | tr '0-9a-f' '0')

while read -r local_ref local_sha remote_ref remote_sha; do
  # Deleting a remote branch: nothing to check.
  [ "$local_sha" = "$zero" ] && continue

  if [ "$remote_sha" = "$zero" ]; then
    range="$local_sha --not --remotes=$remote"
  else
    range="$remote_sha..$local_sha"
  fi

  # Stop the push when it still has "fixup!" or "squash!" commits to fold in.
  # shellcheck disable=SC2086
  pending=$(git rev-list -E --grep='^(fixup|squash)! ' $range)
  if [ -n "$pending" ]; then
    echo "pre-push: $local_ref still has fixup!/squash! commits; run an autosquash rebase first." >&2
    exit 1
  fi

  # Example: refuse direct pushes to main or master.
  # case "$remote_ref" in
  #   refs/heads/main|refs/heads/master)
  #     echo "pre-push: push to a branch and open a pull request instead." >&2
  #     exit 1 ;;
  # esac

  : "$remote_ref"
done

# Example: run the tests before every push.
# npm test || exit 1
# cargo test --workspace || exit 1

exit 0
