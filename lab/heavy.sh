#!/bin/sh
# One heavy job at a time, across every worktree of this project.
#   lab/heavy.sh bun lab/day.ts felt
# The Mac is shared. Anything over ~20 seconds of work goes through here.
LOCK=/tmp/music-to-my-ai.heavy
while ! mkdir "$LOCK" 2>/dev/null; do
  pid=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then rm -rf "$LOCK"; continue; fi
  sleep 1
done
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT INT TERM
nice -n 10 "$@"
