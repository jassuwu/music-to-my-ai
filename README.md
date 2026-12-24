# music to my ai

your ai talks, this plays it.

a chrome extension. when a reply streams in, every bit of text that lands plays a note, and the notes are a piece of music that knows what it's playing: you can hear it think, hear it write code, hear a list go by, and hear when it's done without looking. nothing plays unless something is being written. no loop, no drone, no backing track.

[hear it before you install it](https://music-to-my-ai.jass.gg). that page runs this repo's band, not a recording. the zip is at the bottom of it.

## what you'll hear

| | |
|---|---|
| thinking | low and slow, like someone humming next door |
| talking | a tune. commas breathe, full stops don't quite close |
| code | dry and even, a line at a time |
| a list | one small figure, a step along each time |
| stuck | the last chord just hangs there |
| done | it comes home |
| your turn | it stops on the doorstep |

most of the day you aren't looking at the tab, so then it plays from the next room: softer, darker, fewer notes. it thins out as a reply gets long and as the day does. it stops for a call or a song in another tab. several replies at once play one piece.

pick a sound in the popup. there are a few and they're nothing like each other. `⌥⇧M` turns it off and on, `alt+shift+m` if you're not on a mac.

## what it knows

your words never leave the tab they're in. the part that plays gets told how long each bit was, how it ended and what kind of thing it was in. two permissions, no servers, no analytics, and `bun run check` fails if anything in `src/` tries to call out.

it can read nine chat sites and nothing else. it has to. that's where the replies are. [docs/extension.md](docs/extension.md) says exactly what it reads and what nobody has tested.

## works on

claude.ai and chatgpt.com it knows by shape, from when version one measured them live. this version has only met copies of them, so if one goes quiet, that's news. gemini, deepseek, grok, perplexity, mistral, t3.chat and chatjimmy it works out as it goes: text that keeps growing and never shrinks is a reply.

## agents in a terminal

`bun run listen`, then http://localhost:4502. claude code and codex, each one a line of glass, all of them one piece of music. it reads what they write down, on your mac, and sends it nowhere. they write a message at a time, not a word at a time, so that's how it plays. `--demo` makes some agents up. [docs/listen.md](docs/listen.md) has the rest.

## build it

```
bun install
bun run build     # dist/, load unpacked at chrome://extensions
bun test          # includes three simulated working days
bun run check     # permissions, privacy, licences, versions
bun run package   # the zip
bun run site      # dist-site/. add --serve to look at it, /choose to compare sounds
bun run pick      # which sound goes first
bun run bench     # fake chat pages that stream like the real ones
```

releasing is a tag. bump the version in `manifest.json` and `package.json`, push `v2.3.4`, and the workflow builds the zip and cuts the release.

## where things are

`src/read` turns text into strokes. `src/directions` are the sounds, each a composer and an instrument. `src/stage` is the band, the room and the thing that decides when to be quiet. `src/extension` is the bit chrome sees. `lab/` is how you work on music you can't hear: it renders replies to audio, measures them, and [puts a whole working day through in a second](docs/day.md). [docs/sound.md](docs/sound.md) is how to make a new sound. `video/` is version one's film and still runs version one's engine.

## credits

every recording and its licence is in [docs/credits.md](docs/credits.md). some sounds have none and are worked out as they play. letters on the site are m plus rounded 1c. it's by [jass](https://jass.gg).
