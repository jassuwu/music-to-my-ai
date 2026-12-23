# packs

A pack is one instrument's recordings, small enough to ship. `assets/packs/<id>/`:

- `recipe.json` where every file came from and how it was cut. Rebuild with `bun scripts/pack.ts assets/packs/<id>/recipe.json`.
- `pack.json` written by the script: source, author, url, licence, and a zone per file with its **measured** pitch and level.
- `*.ogg` opus, trimmed so the attack is at zero.

Originals go in `.cache/<library>/` (not in git). Fetch only the files you need:

```
git clone --filter=blob:none --no-checkout --depth 1 https://github.com/sgossner/VCSL .cache/vcsl
cd .cache/vcsl && git ls-tree -r HEAD --name-only | grep -i vibra
git sparse-checkout set --no-cone '/Idiophones/Struck Idiophones/Vibraphone/' && git checkout
```

## what may ship

The licence has to allow redistributing the recordings themselves inside a product. CC0 and public domain first, then CC BY or MIT with the credit written in the pack. Not allowed: "royalty free" libraries that forbid redistributing samples, NonCommercial, ShareAlike, anything whose licence you couldn't find and read. Link the page that states it.

Known good: VCSL and VSCO 2 CE (CC0), University of Iowa Musical Instrument Samples (free for any use), Salamander Grand (check which licence the copy you download carries), FreePats (per instrument, check).

## size

All packs together under 12 MB on disk, and under 40 MB decoded for whichever direction is playing. A pack that needs more is keeping seconds nobody hears.
