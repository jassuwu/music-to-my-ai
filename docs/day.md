# a working day

The thing most likely to be wrong with this is that it's pleasant for a minute and unbearable by lunch. So before anything else was finished, a day got built: `lab/day.ts` makes up half nine to half six with bursts of replies, two or three tabs at once, long agent runs, lunch, two calls and a few songs from another tab, and plays all of it through the house and a sound. It takes a second. `nice bun lab/day.ts [sounds] [--seed n] [--no-house] [--audio]`.

Seed 1: 182 replies, 63 minutes of writing.

| | felt | nylon | postcards | breath | raga | the old one |
|---|---|---|---|---|---|---|
| openings heard before, % | 12 | 7 | 4 | 15 | 6 | 57 |
| endings heard before, % | 19 | 3 | 23 | 9 | 19 | 80 |
| six-note tunes heard before, % | 16 | 6 | 8 | 10 | 10 | 89 |
| onsets a second, first ten replies | 2.8 | 2.4 | 2.9 | 2.4 | 2.0 | 2.8 |
| onsets a second, last ten | 2.4 | 1.9 | 2.5 | 1.9 | 1.5 | 2.6 |
| notes over someone else's sound | 0 | 0 | 0 | 0 | 0 | 0 |
| minutes of sound | 37 | 36 | 36 | 35 | 36 | 36 |

"Heard before" ignores the key: the same tune a tone higher is the same tune.

## what it changed

- Without the house, between 760 and 1520 notes a day land on top of a call or a song. That's why the house exists, and why the extension asks Chrome which tabs are audible.
- 42 to 52 % of notes come from a tab you're looking at. The rest are from the next room, so the next room had to be good, not just quieter.
- It found a note with no pitch: a table in a chord with three fingers, once in about ten thousand notes. That would have been a day of silence from a filter full of NaN. There's a guard now, and `test/day.test.ts` plays three days per sound on every run.
- It made the first piano's last chord the same shape a quarter of the time. It comes home several ways now. Not every way: done has to be recognisable.
- The longest it plays without eight seconds off is 1.1 minutes. Most of the day is silence, and that's the point.

## what it can't say

Whether any of it is nice. It counts.

The raga repeats 90 % of its bass lines. That's its drone string and is meant, but if one of these gets on your nerves by Thursday, look there first.
