#!/bin/sh
# The originals behind assets/packs/postcards, into .cache. Safe to run again:
# half a file is picked up where it stopped.
cd "$(dirname "$0")/../.." || exit 1
mkdir -p .cache/iowa
B="https://theremin.music.uiowa.edu/sound%20files/MIS/Percussion"
get() {
  for _ in 1 2 3 4 5 6 7 8; do
    curl -sSL -C - -m 300 -o ".cache/iowa/$2" "$1" && [ "$(curl -sIL "$1" | tr -d '\r' | awk 'tolower($1)=="content-length:"{print $2}' | tail -1)" = "$(stat -f %z ".cache/iowa/$2")" ] && { echo "$2 done"; return; }
  done
  echo "$2 FAILED"
}
for d in pp mf; do
  for r in C3B3 C4B4 C5B5 C6F6; do get "$B/Vibraphone/Vibraphone.sustain.$d.$r.aif" "vib.$d.$r.aif" & done
  for r in C2B2 C3B3 C4B4 C5B5; do get "$B/Marimba/Marimba.yarn.$d.$r.aif" "mar.$d.$r.aif" & done
done
wait
[ -d .cache/vcsl ] || git clone -q --filter=blob:none --no-checkout --depth 1 https://github.com/sgossner/VCSL .cache/vcsl
cd .cache/vcsl && git sparse-checkout set --no-cone '/Idiophones/Plucked Idiophones/' '/Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/' '/Idiophones/Struck Idiophones/Marimba/' && git checkout -q
echo "vcsl done"
