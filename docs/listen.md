# listening to the terminal

```
bun run listen           claude code and codex, as they write things down
bun run listen --demo    made-up agents. nothing of yours is opened
```

Open http://localhost:4502, click the ball, leave the tab open. Each agent is a line of glass. Click one to sit next to it and the others move back. Ctrl-c in the terminal stops it.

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

I looked for something that really streams and doesn't need your setup changed. There isn't one. Codex's log database is written every ten seconds. Claude Code has a `MessageDisplay` hook that gets lines as they finish, but only in a terminal. Run through an app it fires once a message, which is what the transcript already gives. It would need an entry in `~/.claude/settings.json`, and `listen` has nothing to receive it yet.

## what it reads

- `~/.claude/projects`, the transcripts, from wherever they end when you start it
- `~/.claude/sessions/<number>.json`, where Claude Code notes whether each process is busy, idle or waiting. A permission prompt shows up nowhere else
- `~/.codex/sessions`, the same as the first

It opens them to read. The only thing it writes is its own page, built into `.out/listen` in this repo. A line is parsed, turned into lengths and punctuation, and dropped. The page gets those numbers and a made-up name. Session ids, paths and project names stay in the server, and errors print where they happened and nothing else, because a JSON error quotes what it choked on.

The server is on 127.0.0.1 and answers only its own page. Other people with an account on this Mac could open that page too. They'd get the rhythm.

## what it can't know

- **Which agent is which.** "two" is the second one that spoke since you started it. Putting a project's name on the page would mean sending one.
- **That Codex wants a yes.** It doesn't write approvals down. A question it asks with its own tool does count.
- **How a long command is going.** A test run is silent until the agent says something about it.
- **That you're on a call.** The extension can tell when another tab makes sound. A page can't. There's a mute button.
- **That the tab is asleep.** Chrome may put a quiet tab away. If it goes silent for good, reload it, or add localhost to the sites Chrome keeps active.

## should the extension play this instead?

No, keep it separate.

The extension would have to be allowed to read a page on localhost, which adds a warning for everyone who installs it, for a feature that starts with cloning this repo. Two permissions and no network is worth more than that. And the hard part, reading files, can't move into an extension anyway.

What it costs is that they're two rooms. The extension hears this tab as another tab making sound and goes quiet, so while agents are talking you won't hear a chat reply. That's the right way round for now, and nobody had to build it.

I'd change my mind if you use both every day and miss the chat. Then the page should stay as it is and hand its strokes to the extension when there is one, so there's one player, one key and one set of chairs. It already speaks the same strokes.
