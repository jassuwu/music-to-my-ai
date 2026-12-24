# the extension

How it fits together, what it asks for, and what nobody has tested. The sound is in `docs/sound.md`, the store in `docs/store.md`.

## the parts

| part | where | how long it lives | what it does |
|---|---|---|---|
| content | `src/extension/page.ts`, `src/sites/`, `src/read/` | as long as the chat tab | finds the reply, turns each new bit of text into a stroke: how long, how it ended, what kind of block |
| player | `src/extension/player.ts` | until 30 s pass without a sound | the one hidden page that plays, for every tab at once |
| background | `src/extension/background.ts` | a few seconds at a time | opens the player, notices other tabs making sound, holds the last reply in memory |
| popup | `src/popup/` | while it's open | settings, the picture, play again, save it |

Tabs talk to the player down their own port, so a reply never waits for the background to wake. When the stop button appears on a chat page the player starts opening, before there's any text. If Chrome has closed the player, the next bit of text opens another, and the tab tells it how the reply began.

## what it asks for

- **`storage`** for the settings: on, volume, which sound, only when I'm elsewhere, which sites to leave alone.
- **`offscreen`** because a background worker can't play sound, and a chat page can only play after a click.
- **Nine exact addresses**, listed in `src/sites/index.ts`. No wildcards, no other hosts. This is the one Chrome warns about when you install it.

`bun run check` and `test/manifest.test.ts` fail if that list grows, if a web page could reach the extension, or if its content policy would let it call out.

## what it knows

The text goes into `Reader` in the tab and strokes come out. A stroke has lengths, punctuation class, position and time. It used to carry a hash of the text, and a dictionary turned all 32 pieces of a test reply back into words. Now that number is random. The conversation's address becomes one of 256 numbers, so it can't be looked up either.

The strokes of the last reply stay in `storage.session`, which is memory, until the browser quits. Nothing is kept from a private window, not even how long it played, or from a site you told it to leave alone. Off means it doesn't look at the page.

In the same memory: how many minutes it has played today, so it can tire, and how long some other tab has been making sound, so it can tell a call from a ping.

Someone who already had your unlocked computer could learn how long the last reply was, when it came, and how long each piece of it was. Lengths say more than you'd think: people have guessed at text from the lengths of its pieces. So it's one reply, and it's gone when the browser closes.

## what each page is trusted for

| site | whose word it takes | what would break it |
|---|---|---|
| claude | `data-is-streaming` on the reply, "false" once at the end | that attribute going. Then it goes by class names, and believes them once there's a stop button or three bits of text in two seconds |
| chatgpt | the turn's `data-testid`, and the copy button under it for "done" | those test ids changing. Without the button it waits 2.5 s after the stop button goes |
| the other seven | the last thing shaped like an answer, and any button labelled "stop" | a page in another language with no such label. It then waits 6 s of quiet to call it done |

When it can't tell, it stays silent. Text in a side panel (artifacts, canvas) is silent while it's written.

## measured

In headless Chrome 159 against the pretend pages in `bench/`, on a busy Mac:

- Text to the first note: 55 ms, of which 24 is the sound hardware. From cold it's 58 if the stop button showed 0.7 s ahead, about 600 if nothing did.
- On a page with 200 messages and 44,000 elements: 0.10 to 0.15 ms per bit of text, under half a percent of a core.
- A long reply has to be counted again each time it grows: 0.1 ms at 2,000 characters, 2 at 48,000, 5 at 141,000. So the longer it takes to count, the less often it looks, down to four times a second.

Again with `bun bench/latency.ts` and `bun bench/cost.ts`. `bun bench/stills.ts` looks at the popup in light, dark, high contrast and by keyboard. All three need `CHROME=` or a headless Chrome in `~/.t3/tools`.

## when it gets out of the way

Another tab makes sound and it stops. A ping, and it's back four seconds later, however many of them there are. Anything longer than a ping might be a call, and a call's tab is silent while you're the one talking, so it waits: a minute after a "hello", a minute and a half after more than that. If it comes back in the middle of a conversation it waits twice as long next time, up to ten minutes. `src/stage/manners.ts`.

There's one it can't get right. You present for ten minutes and everyone's on mute: nobody makes a sound, so as far as it can tell there's no call, and it plays. Over a made-up 45 minute talk it played for 8 of them. That, too, is what the shortcut's for.

And one it gets half right. In a lively group chat the pings run into each other and sound like somebody talking. On a made-up day of that it kept quiet through a third of the replies, never for longer than nine minutes. `nice bun test/third/day.ts` prints the tables.

A tab you're not looking at plays from the next room. Opening the popup takes the keyboard from the page, but the page under it still counts as the one you're looking at, so nothing moves.

It can't hear a call in a desktop app either.

A reply you stop with esc sounds finished, not stopped. Telling them apart would mean listening for keys on a page where you type private things, so it doesn't.

## what Chrome does, from its docs and source

- It closes the player after 30 s without audible sound, even in the middle of a reply that has gone quiet.
- ⌘⇧M and Ctrl+Shift+M open Chrome's profile menu, and it won't give those to an extension. So the shortcut is ⌥⇧M, Alt+Shift+M elsewhere.
- `AudioContext` is asked for 48 kHz and Chrome converts to whatever the speakers want.
- `light-dark()` and `oklch(from ...)` in the popup need Chrome 131, so the manifest says so.

## not tested

Everything above ran against a pretend Chrome (`bench/chrome.ts`) and pretend pages. Nobody has yet:

- loaded this version in a real Chrome, or read a real reply on any of the nine sites. The pages are copied from what `tracker/tickets/0006` and `0017` saw
- checked that the hidden page may play without a click. The docs say so
- waited out the real 30 seconds, or put the background to sleep
- seen how slowly a hidden tab really delivers text
- updated it under an open tab. That tab needs a reload, before and after
- heard it on 44.1 kHz speakers, or on headphones that change mode for a call
- used it in a private window, in Edge, Brave or Arc, or with a real screen reader. Names and roles come from Chrome's own accessibility tree
