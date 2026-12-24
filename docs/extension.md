# the extension

How it fits together, what it asks for, what it keeps, and what nobody has tested.

## the parts

| part | where | how long it lives | what it does |
|---|---|---|---|
| content | `src/extension/page.ts`, `src/sites/`, `src/read/` | as long as the chat tab | finds the reply, turns each new bit of text into a stroke: how long, how it ended, what kind of block |
| player | `src/extension/player.ts` | until 30 s pass without a sound | the one hidden page that plays, for every tab at once |
| background | `src/extension/background.ts` | a few seconds at a time | opens the player, notices other tabs making sound, mutes on the shortcut |
| popup | `src/popup/` | while it's open | the settings, and a line saying why it's silent when there's a reason |

Tabs talk to the player down their own port, so a reply never waits for the background to wake. When the stop button appears on a chat page the player starts opening, before there's any text. If Chrome has closed the player, the next bit of text opens another, and the tab tells it how the reply began.

## what it asks for

- **`storage`** for the settings: muted, volume, voice, play over other tabs, which sites to leave alone.
- **`offscreen`** because a background worker can't play sound, and a chat page can only play after a click.
- **Nine exact addresses**, listed in `src/sites/index.ts`. No wildcards, no other hosts. This is the one Chrome warns about when you install it.

`bun run check` and `test/manifest.test.ts` fail if that list grows, if a web page could reach the extension, or if its content policy would let it call out.

## what it keeps

The text goes into `Reader` in the tab and strokes come out. A stroke has lengths, punctuation class, position and time, and one random number. The conversation's address becomes one of 256 numbers, so it can't be looked up either. No stroke is kept once it's played.

The settings are in `storage.local`. Version one's were in `storage.sync`; they're read once, and left there. Its default was the kalimba, so that becomes the orchestra. Any other voice was a choice and stays.

Until the browser closes, in `storage.session`, which is memory:

- how many minutes it has played, so it can get quieter over a long day. Not from a private window
- how long some other tab has been making sound, so it can tell a call from a ping
- the numbers of the tabs that were open before it was installed or updated, so the popup can say they need a reload

Muted means it doesn't look at the page.

## what each page is trusted for

| site | whose word it takes | what would break it |
|---|---|---|
| claude | `data-is-streaming` on the reply, "false" once at the end | that attribute going. Then it goes by class names, and believes them once there's a stop button or three bits of text in two seconds |
| chatgpt | the turn's `data-testid`, and the copy button under it for "done" | those test ids changing. Without the button it waits 2.5 s after the stop button goes |
| the other seven | the last thing shaped like an answer, and any button labelled "stop" | a page in another language with no such label. It then waits 6 s of quiet to call it done |

When it can't tell, it stays silent. Text in a side panel (artifacts, canvas) is silent while it's written.

## when it gets out of the way

Another tab makes sound and it stops, unless "play over other tabs" is ticked. A ping, and it's back four seconds later. Anything longer than a ping might be a call, and a call's tab is silent while you're the one talking, so it waits: a minute after a "hello", a minute and a half after more than that. If it comes back in the middle of a conversation it waits twice as long next time, up to ten minutes. `src/stage/manners.ts`, and `nice bun test/third/day.ts` prints how that goes over sixty made-up days.

It gets one wrong. You present for ten minutes and everyone's on mute: nobody makes a sound, so as far as it can tell there's no call, and it plays. It can't hear a call in a desktop app either. That's what the shortcut's for.

A reply you stop with esc sounds finished, not stopped. Telling them apart would mean listening for keys on a page where you type private things, so it doesn't.

## what Chrome does, from its docs and source

- It closes the player after 30 s without audible sound, even in the middle of a reply that has gone quiet.
- ⌘⇧M and Ctrl+Shift+M open Chrome's profile menu, and it won't give those to an extension. So the shortcut is ⌥⇧M, Alt+Shift+M elsewhere. The command is still called `toggle-mute`, so a shortcut someone picked for version one should still be theirs.
- `AudioContext` is asked for 48 kHz and Chrome converts to whatever the speakers want.
- `light-dark()` in the popup needs Chrome 123, so the manifest says so.

## the bench

`bun run bench` puts the built extension on pretend chat pages, in one tab. `bun bench/cost.ts` measures what reading the page costs it: about 0.1 ms per bit of text on a page with 200 messages, a third of a percent of a core. It needs `CHROME=` or a headless Chrome in `~/.t3/tools`.

## not tested

Everything above ran against a pretend Chrome (`bench/chrome.ts`) and pretend pages. Nobody has yet:

- loaded this version in a real Chrome, or read a real reply on any of the nine sites. The pages are copied from what `tracker/tickets/0006` and `0017` saw
- checked that the hidden page may play without a click. The docs say so
- waited out the real 30 seconds, or put the background to sleep
- seen how slowly a hidden tab really delivers text
- updated it over version one, or under an open tab
- heard it on 44.1 kHz speakers, or on headphones that change mode for a call
- used it in a private window, in Edge, Brave or Arc, or with a real screen reader
