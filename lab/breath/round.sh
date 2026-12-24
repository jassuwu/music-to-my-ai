#!/bin/sh
# Render some replies and weigh them, three at a time, in one slot of the queue.
#   heavy lab/breath/round.sh essay list code …      (none: all of them)
cd "$(dirname "$0")/../.." || exit 1
[ $# -gt 0 ] || set -- $(ls lab/replies | sed 's/\.md$//')
printf '%s\n' "$@" | xargs -P 3 -n 1 sh -c 'bun lab/render.ts breath "$0" > /dev/null'
files=$(for r in "$@"; do echo ".out/breath-$r.wav"; done)
printf '%s\n' $files | xargs -P 3 -n 3 bun lab/ears.ts > .out/breath-ears.txt
printf '%s\n' $files | xargs -P 3 -n 4 bun lab/breath/arrivals.ts > .out/breath-arrivals.txt
