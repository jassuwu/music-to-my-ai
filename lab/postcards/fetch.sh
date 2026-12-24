#!/bin/sh
# The originals behind assets/packs/vibes and marimba, and the tines the kalimba
# is measured against, into .cache/vcsl. About 60 MB. All CC0.
cd "$(dirname "$0")/../.." || exit 1
[ -d .cache/vcsl ] || git clone -q --filter=blob:none --no-checkout --depth 1 https://github.com/sgossner/VCSL .cache/vcsl
cd .cache/vcsl && git sparse-checkout set --no-cone '/Idiophones/Plucked Idiophones/' '/Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/' '/Idiophones/Struck Idiophones/Marimba/' && git checkout -q
