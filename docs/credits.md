# where every sound came from

Each pack's `pack.json` says the same thing next to the files, and `bun run check` fails if one doesn't.

| voice | recordings | licence |
|---|---|---|
| orchestra | [VSCO 2 CE](https://github.com/sgossner/VSCO-2-CE), Versilian Studios | CC0 1.0 |
| kalimba, piano, acoustic guitar, bass, harp, sitar | [gleitz/midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), a render of the FluidR3 GM soundfont | MIT |

The six are the first version's files, unchanged. The film in `video/` uses the same ones.

## the page

The name is drawn from the outlines of Baskervville (SIL OFL 1.1), jass.gg's own typeface, with its two i's drawn by hand. No font is shipped.

The room and the twenty-one instruments in it are made in `site/room/`, in code. [three.js](https://threejs.org) (MIT) draws them; its licence is at the top of the built `room.js`. The extension has neither.
