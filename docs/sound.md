# how to make a direction

You're writing one answer to "what should this sound like": a **composer** (events in, notes out) and an **instrument** (notes in, samples out). Read `docs/furthest.md` and `src/core/types.ts` first. They're short.

What jass said about the first version: *"aight"*. About this one: *"make it actually a good extension that people might actually consider using daily."* On earlier rounds: *"i want this to feel nicer, more soothing, and maybe upbeat"*, and of every version that smoothed the notes onto a grid or ran an arpeggio off a buffer, that it sounded like *music playing alongside the stream*. The hit when text lands is the point. Keep it.

## what the first version got wrong

Measured, not guessed: it walks up and down a pentatonic scale by coin toss. Every note is the same length, the same tone, one of ten pitches. No bass, no harmony, no phrases, no rests. Notes don't know about each other. A question sounds like a statement, code sounds like a poem, and it ends every reply with the same three rising notes whatever was said.

## what every direction has to say

Same meanings in all of them, in your own instrument's terms.

| what's happening | what it should feel like |
|---|---|
| thinking | low, covered, slow, going nowhere in particular. You could mistake it for the room |
| the answer begins | the lid opens. Clearly a beginning, never a chime |
| prose | phrases, with a melody you could hum and something quieter under it. Commas breathe, full stops land but don't close |
| a question | leans upward from the moment it reads like one, and ends unfinished |
| a heading | a new place. The harmony moves house |
| a list | one short figure per item, each item a step along from the last. By item three you know |
| a table | rows, strummed |
| code | dry, even, narrow. A line is the unit, indentation is the contour. Hundreds of lines have to stay kind |
| a big lump of text | one gesture with real weight, a roll or a deep chord, not a loud note |
| stuck | the last thing just hangs. No new sound. If your notes die in a second, make an unresolved ending ring longer |
| moving again | picks up where it left off, as if it had taken a breath |
| done | it comes home. The last chunk landed a moment ago and now you know it was the last: resolve it. Then let go of the pedal |
| done, and it asked you something | a cadence that stops on the doorstep. Must not be mistakable for done, or for stuck |
| stopped by hand | a hand on the strings |

## rules

1. Every note is caused by a stroke or by the end. `note.cause` says which. `tick()` only releases what a stroke already caused. Nothing starts because time passed.
2. A note sounds when its text lands: median lag under 20 ms, 95% under 120 ms. The rest of a rolled chord or a flourish can take longer, up to about 0.6 s, if its first note was on time. A cluster of pieces inside 60 ms is a strum, not a pile.
3. Never more than about 6 onsets a second for longer than a second, whatever the site does. `music/gather` merges what's too close. Fast sites deliver 60 pieces a second, slow ones 4.
4. The gap grows as a reply goes on, so a long one thins out. `scene.near` near 0 and `scene.tired` near 1 thin it further.
5. Quiet. With master volume 1 and `near: 1`, the `essay` recording lands at -27 LUFS integrated, give or take 1. `near: 0` is 8 to 12 LU under that. True peak under -9 dBFS. The limiter does nothing.
6. Same seed and same events give the same notes. A different seed gives a different piece with the same meanings. No `Math.random`, no `Date`.
7. No allocation in `render()`. It runs on an audio thread. At least 25x real time alone on this Mac with 20 notes ringing.
8. Two streams at once are one ensemble: same harmony, different register and side, the nearer one leading. `scene.voices` and `scene.seat` tell you.
9. Under headphones, all day: nothing hard left or right, nothing piercing (little energy above 5 kHz), no clicks, no low rumble.

## working blind

Nobody here can hear, you included. So:

- `nice -n 10 bun lab/render.ts <direction> <reply>` renders one reply to `.out/`, with a json of every note. Anything that takes more than about 20 seconds (a whole day, a batch, encoding a pack) goes through `lab/heavy.sh <command>`, which lets one run at a time across all our worktrees. The Mac is shared with nine other projects, so wall-clock speeds here mean little; measure cpu time.
- Most of what makes music good is in the notes, before any sound. Print the score and read it as a musician would. Voice leading, where the melody peaks, whether the phrase breathes, whether bar nine is bar one again.
- Then `nice bun lab/ears.ts .out/<dir>-<reply>.wav …`: a table of numbers for each, and a PNG with the spectrogram, your notes and the text on one time axis. Look at it. Compare with recordings of real playing you can cite.
- `nice bun lab/day.ts <direction>` puts a whole working day through it in three seconds: how much repeats, how it thins out, how busy its worst minute is. `test/day.test.ts` holds everyone to it. Attack shape, how partials decay, how much is under the melody, how much silence there is.
- Don't write that it sounds good. Write what you measured and what you'd expect someone to hear.

Things that give away a machine: every note at the same strength; every chord struck dead together; pitch in one octave; no rests; the bass moving as often as the tune; a reverb doing the work the notes should; a melody that never repeats an idea (a tune is mostly a small idea, said again, slightly changed); and an idea that comes back exactly the same every time.

## where things go

You own `src/directions/<id>/` and `assets/packs/<your packs>/` and nothing else. Add your one line to `src/directions/index.ts`. If something in `src/dsp`, `src/music` or `lab` is wrong or missing, copy it into your folder, fix it there, and say so in your report. Put tests in `test/<id>.test.ts` (`bun test`).
