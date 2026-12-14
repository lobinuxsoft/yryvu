#!/bin/sh
# commit-msg: runs after you write the commit message. It can check or edit it.
#   $1 = file with the message.
# Exit with a non-zero status to stop the commit. `git commit --no-verify` skips it.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

msg_file="$1"
subject=$(sed -n '/^[^#]/{p;q;}' "$msg_file")

# Warn (without stopping the commit) when the first line is long.
if [ "${#subject}" -gt 72 ]; then
  echo "commit-msg: the first line has ${#subject} characters; 72 or fewer reads best." >&2
fi

# Example: require Conventional Commits ("feat: ...", "fix(ui): ...").
# if ! printf '%s' "$subject" | grep -qE '^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))?!?: .+'; then
#   echo "commit-msg: use the form 'type(scope): description', for example 'fix(ui): align toolbar'." >&2
#   exit 1
# fi

# Example: refuse work-in-progress commits.
# case "$subject" in
#   WIP*|wip*) echo "commit-msg: finish the work before committing." >&2; exit 1 ;;
# esac

exit 0
