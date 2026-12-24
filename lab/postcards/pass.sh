#!/bin/sh
# One pass: render the named replies and look at them. sh lab/postcards/pass.sh essay list code
cd "$(dirname "$0")/../.." || exit 1
files=""
for r in "$@"; do
  case $r in *@*) near="--near ${r#*@}"; id=${r%@*}; tail="-near${r#*@}" ;; *) near=""; id=$r; tail="" ;; esac
  bun lab/render.ts postcards "$id" $near || exit 1
  files="$files .out/postcards-$id$tail.wav"
done
bun lab/ears.ts $files
