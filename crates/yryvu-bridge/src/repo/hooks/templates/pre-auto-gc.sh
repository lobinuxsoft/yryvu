#!/bin/sh
# pre-auto-gc: runs before Git cleans up the repository on its own (`git gc --auto`).
# Exit with a non-zero status to skip the cleanup this time.
# Added by Yryvu. Edit freely: uncomment the example you want, delete the rest.

# Example: skip the cleanup while running on battery (Linux).
# if [ "$(cat /sys/class/power_supply/AC/online 2>/dev/null)" = "0" ]; then
#   echo "pre-auto-gc: on battery, skipping cleanup." >&2
#   exit 1
# fi

exit 0
