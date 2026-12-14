#!/bin/sh
# prepare-commit-msg: runs after Git prepares the default message and before
# the editor opens, so it can fill the message in.
#   $1 = file with the message, $2 = where it came from (message, template,
#   merge, squash, commit), $3 = commit id when amending.
# Added by Yryvu. Edit freely: uncomment the examples you want, delete the rest.

msg_file="$1"
source="$2"

# Example: start the message with the issue number from branches like
# "123-fix-login" or "feature/123-fix-login".
# if [ -z "$source" ]; then
#   branch=$(git symbolic-ref --short HEAD 2>/dev/null)
#   issue=$(printf '%s' "$branch" | sed -n 's|^\([^/]*/\)\{0,1\}\([0-9][0-9]*\)-.*|\2|p')
#   if [ -n "$issue" ]; then
#     printf '#%s ' "$issue" | cat - "$msg_file" > "$msg_file.tmp" && mv "$msg_file.tmp" "$msg_file"
#   fi
# fi

: "$msg_file" "$source"
exit 0
