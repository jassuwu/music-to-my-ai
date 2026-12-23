#!/bin/sh
# One heavy job at a time, across every worktree of this project.
#   lab/heavy.sh bun lab/render.ts felt essay
# The Mac is shared: rendering, encoding and analysis all go through here.
LOCK=/tmp/music-to-my-ai.heavy
while ! mkdir "$LOCK" 2>/dev/null; do
  pid=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then rm -rf "$LOCK"; continue; fi
  sleep 1
done
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT INT TERM
nice -n 10 "$@"
