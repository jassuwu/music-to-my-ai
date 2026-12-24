# listening to the terminal

```
bun run listen           claude code and codex, as they write things down
bun run listen --demo    made-up agents. nothing of yours is opened
```

Open http://localhost:4502 and leave the tab open. Ctrl-c in the terminal stops it. `PORT=4600 bun run listen` puts it somewhere else.

Turn the sound on when you like. Browsers want a click for that, and for nothing else: who's doing what is on the page before you've touched it.

## what you see

The page is a sentence, one line for each agent, in glass.

| | |
|---|---|
| two is waiting for you | in front, as big as there's room for, and amber. No note is ever amber, and this light doesn't go out |
| one is writing code | lit from underneath by its own notes, a letter at a time. What it wrote trails behind, one pill for each word, and no words |
| one is still running something | the same thing for three minutes. It stays up until it's finished, if that takes all afternoon |
| three is done | small, dark, at the back. After a few seconds it shares a line with the others who are |
| four stopped halfway | cracked. You pressed escape, or it ran into something, or its window closed |
| all 3 are done, 12 minutes ago | nobody's working and nobody needs you. The lights go down |
| nobody yet. i'm listening. | the water's there to play with |
| i can't hear them any more | the lights go out. `bun run listen` starts it again, and the page finds it by itself |

Press a line to sit next to that one. It comes closer and gets louder, and the others move back. Press it again, or escape, to get up.

Everybody is counted, always. When there are a lot of them the lines get smaller, then the finished share one, then helpers go with whoever they're helping ("one and 3 helpers"), and when even that isn't enough whoever has been quiet longest is in "and 4 more are working". A helper that's finished has handed it over, so it leaves.

The words are real text as well, in a list, for a screen reader or a browser with its own colours. Somebody waiting is announced, politely, and it's in the tab's title. If you've asked for less movement nothing slides, melts or drifts, and a new message still changes the letters it lights and leaves its pills.

It's drawn as little as it can be. Sixty frames a second while a line is on the move, thirty while it's only water and lights, and about eight seconds after the last thing happened the water comes to rest and nothing is drawn at all until the next one, or your pointer.

## what you hear

| | |
|---|---|
| it was thinking | one note, usually low |
| it's talking | a short phrase, played when the message lands |
| editing | dry notes, a handful of lines each, the indent is the tune |
| running something | one tap, then nothing until it says something else |
| waiting for you | the phrase lifts and doesn't come down |
| finished | it comes home |
| a helper (a subagent) | further off, and it never comes home. Only the agent you're talking to can |

Three agents are heard at once, and a fourth if it's finishing or needs you. One that's been quiet for 20 seconds gives up its chair if someone wants it. The more of them are talking, the further back they all stand, and further back means softer and fewer notes. Six made-up agents came to about 100 to 130 notes a minute, with a third of the time silent. One chat reply is 120 to 170.

## when you hear it

Neither tool writes as it goes, so this can't either.

**Claude Code** writes a whole message at once: thinking, text and tool calls in a single append, about a third of a second after the last of it is finished. I watched 40 messages with more than one part. All 40 landed whole. The first part had been ready for 2 seconds in the middle case, 24 in one out of ten, 59 at worst.

**Codex** writes each item when it's finished: a paragraph, a thought, a command. That's from its source (`rollout/src/recorder.rs` and `policy.rs`), where the streaming events are listed as not saved. I haven't watched it happen, because Codex doesn't run on this account.

So a message that lands is one phrase, over in a second. It isn't unrolled to sound like typing. Why the phrase is cut the way it is, with the scores I compared, is at the top of `src/listen/landing.ts`.

A resumed session starts by copying its old lines into a new file. Anything more than two and a half minutes old is skipped, or you'd hear yesterday.

There can be thousands of old transcripts, and nearly all of them are finished. The ones being written are looked at eight times a second, anything from the last hour every two and a half seconds, and the rest take turns. So a new session is noticed within two and a half seconds and an old one you've picked up again within five, or under one if Claude Code has a process running for it. With 6,000 files that's 0.8% of a core. It was 6%.

I looked for something that really streams and doesn't need your setup changed. There isn't one. Codex's log database is written every ten seconds. Claude Code has a `MessageDisplay` hook that gets lines as they finish, but only in a terminal. Run through an app it fires once a message, which is what the transcript already gives. It would need an entry in `~/.claude/settings.json`, and `listen` has nothing to receive it yet.

## what it reads

- `~/.claude/projects`, the transcripts, from wherever they end when you start it
- `~/.claude/sessions/<number>.json`, where Claude Code notes whether each process is busy, idle or waiting. A permission prompt shows up nowhere else. One that crashed leaves its note behind, so i check there's still a process with that number
- `~/.codex/sessions`, the same as the first

It opens them to read. The only thing it writes is its own page, built into `.out/listen` in this repo. A line is parsed, turned into lengths and punctuation, and dropped. The page gets those numbers and a made-up name. Session ids and paths stay in the server, and errors print which line of mine broke and nothing else, because a JSON error quotes what it choked on.

The window you ran it in is told one more thing, once for each agent: `two is in music-to-my-ai (claude code)`. That's the name of the folder, so you know which one two is. The page asks for it when somebody's waiting for you or you point at a line, one name at a time, so it can say which window to go to. It isn't in what the page is told otherwise.

The server is on 127.0.0.1 and answers only its own page. Other people with an account on this Mac could open that page too. They'd get the rhythm, and the names of those folders.

## what it can't know

- **Which agent is which.** "two" is the second one that did something you'd see since you started it, and nobody else is two until you start it again. It knows which folder two is in. If you've got two of them in one folder, it can't tell you which window.
- **That one has died, if it's Codex.** Claude Code's processes can be checked. A Codex that crashed in the middle of something looks exactly like one that's busy, so it's "still running something" for six hours before i give up on it.
- **That Codex wants a yes.** It doesn't write approvals down. A question it asks with its own tool does count.
- **How a long command is going.** A test run is silent until the agent says something about it. The line says "still" after three minutes, and that's all anyone knows.
- **That you're on a call.** The extension can tell when another tab makes sound. A page can't. There's a mute button.
- **That the tab is asleep.** Chrome may put a quiet tab away. If it goes silent for good, reload it, or add localhost to the sites Chrome keeps active.
- **What happened while it was off.** Someone who was busy when you start it is "working" until they write something down.

## should the extension play this instead?

No, keep it separate.

The extension would have to be allowed to read a page on localhost, which adds a warning for everyone who installs it, for a feature that starts with cloning this repo. Two permissions and no network is worth more than that. And the hard part, reading files, can't move into an extension anyway.

What it costs is that they're two rooms. The extension hears this tab as another tab making sound and goes quiet, so while agents are talking you won't hear a chat reply. That's the right way round for now, and nobody had to build it.

I'd change my mind if you use both every day and miss the chat. Then the page should stay as it is and hand its strokes to the extension when there is one, so there's one player, one key and one set of chairs. It already speaks the same strokes.
