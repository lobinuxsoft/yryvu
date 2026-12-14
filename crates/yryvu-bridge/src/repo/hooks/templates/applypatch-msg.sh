#!/bin/sh
# applypatch-msg: runs during `git am`, with the message of the patch being applied.
#   $1 = file with the message. It can edit it.
# Exit with a non-zero status to stop applying the patch.
# Added by Yryvu. Edit freely: uncomment the example you want, delete the rest.

# Example: check the message with your commit-msg hook too.
# hooks_dir=$(dirname "$0")
# [ -x "$hooks_dir/commit-msg" ] && exec "$hooks_dir/commit-msg" "$1"

exit 0
