# packs

A pack is one instrument's recordings. `assets/packs/<id>/` has the files and a `pack.json`, and `bun run build` copies the packs of the voices in `src/directions/index.ts`.

`pack.json` has `id`, `rate`, `source`, `url`, `licence` and a zone per file:

| field | |
|---|---|
| `file` | next to `pack.json` |
| `root` | the note in it, MIDI, fractions allowed |
| `vel` | how hard it was played, 0-1 |
| `take` | which of several takes of the same note |
| `kind` | `note`, `release` or `noise` |
| `level` | how loud it is, dBFS RMS. The build stops without it |
| `inst`, `art`, `loop`, `ready`, `peak` | only in the orchestra. `Zone` in `src/core/types.ts` says what they are |

## what may ship

The licence has to allow passing on the recordings themselves inside a product: CC0, public domain, MIT, CC BY with the credit in the pack. Not NonCommercial, not ShareAlike, not "royalty free" libraries that forbid it, not anything whose licence you couldn't find and read. `bun run check` fails if a pack doesn't say.
