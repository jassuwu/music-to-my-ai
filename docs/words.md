# every line someone reads

All of it is a draft. Change it where it lives, then change it here.

## the front page, `site/index.html` and `site/main.ts`

- music to my ai
- your ai talks, this plays it. a chrome extension for claude and chatgpt. · get it
- buttons: turn the sound on · one moment · this browser won't let me make sound · what is this? · think · write code · make a list · ask me something · a poem
- mute · muted
- when the words are hidden: give me the words back
- the box: type something, or paste it
- after you've typed: copy a link that plays it · play it again · copied. send it to someone · it's in the address bar now
- if you pasted a lot: the first 1,500 letters of it.
- when you open one: somebody typed this for you. · hear it
- when it's broken: that link got cut short on its way here. so this is only me.
- **you can hear what it's doing.** if it sounds unfinished, it is. that's all there is to learn. the colours are the notes. press a row to hear it.
- thinking: low and slow, like someone humming next door.
- talking: a tune. commas breathe. full stops don't quite close.
- code: dry and even, a line at a time. the indents are the melody.
- a list: a short riff, one step over each time.
- stuck: the last chord just hangs there.
- done: it comes home. go and look.
- your turn: it stops on the doorstep. it asked you something.
- **all day, though.** most of the day you're not looking at the tab. then it plays from the next room: softer, darker, fewer notes. the endings still carry. · button: hear it leave the room
- a long reply thins out as it goes. a call or a song in another tab, and it stops. two replies at once play one piece, not two. a call where everyone's on mute while you talk sounds like nothing to me, though. there's a key for that: ⌥⇧M, or alt+shift+M.
- and nothing plays unless something is being written. no loop, no drone, no backing track.
- **this is all of it.** once it's in chrome, click its icon and you get this. it's the real one, plugged into this page. pick another sound, or shut me up. (and the popup, working)
- **the words stay put.** they never leave the tab they're in. the part that plays gets told how long each bit was, when it came, how it ended, and what kind of thing it was. none of that leaves your computer either. · button: show me what it's told
- it can read nine chat sites, and nothing else. it has to. that's where the replies are.
- **yours live in a terminal?** it plays claude code and codex too. every agent gets a line, all of them play one piece, and whoever's waiting for you gets the big letters. (a picture of it) that one comes with the source, not the extension: `bun run listen`. here's how.
- **get it.** it's a chrome extension, so it needs chrome, on a computer. download the zip and unzip it somewhere it can stay. chrome runs it from there. open chrome://extensions and turn on developer mode, top right. press "load unpacked" and pick the folder. reload your chat, or it won't know i'm here. then ask it something. its icon hides behind the puzzle piece, next to the address bar.
- it's made for claude.ai and chatgpt.com. gemini, deepseek, grok, perplexity, mistral, t3.chat and chatjimmy should work too. if one doesn't, tell me.
- a toy by jass. source, and where every sound came from, is on github. what it knows.

What the glass says, `site/replies/`. Each has the question it answers.

- what am i listening to? / me, talking. every word or so plays a note. / nobody wrote the tune. and when i'm done, you can tell.
- what's 17 times 23? / seventeen twenties is 340. seventeen threes is 51. so 391. let me go round once more before i say it out loud. / it's 391. i checked.
- deal the cards fairly / a shuffle, nine lines
- what should i pack? / for a weekend: one coat, the good headphones, a book you won't open, less than that
- book me a table / sure. is this the kind of dinner where you want to talk, or the kind where you want to eat?
- a poem about buses / you wait an hour / for the fifty-two, / then two of them, / then rain. / the driver nods. / he's waited too. / he'll wait for you / again.
- why do bridges hum? / the wind has to go round them, and it lets go a little on one side, then a little on the other. every time it lets go, the bridge gets a nudge. if the nudges come as fast as the bridge likes to swing, it sings.
- why won't it save? / something still has the file open. i'm looking for whoever has it, and … it was me.
- rename it everywhere / nine files, forty places. nothing's broken, and the tests agree. it's done.

The long ones on /choose are in `lab/replies/`, made up too.

## the clip and the picture, `site/replies/clip.md` and `promo.md`

- what am i listening to? / me, talking. every word or so plays a note. / `while (typing) { keep(it, dry); }` / and when i'm done, you can tell.
- what's that sound? / your ai, talking.

## the sounds, `src/directions/*/index.ts`

- felt piano: a soft upright, late at night.
- nylon: a nylon guitar on a porch. plucked, dry, a bit sunny.
- postcards: vibraphone, marimba, kalimba. the upbeat one.
- breath: four soft clarinets. long notes, no hurry.
- raga: one long string, playing the raga that belongs to the hour.

## choosing, `site/choose.html` and `site/choose.ts`

- pick a sound. same replies, six ways. switch in the middle of a word if you like. on a keyboard: a number for the sound, r for the same bit again, space to stop. · turn the sound on
- a short answer · talking · code · a list · thinks, gets stuck, finishes · asks you something
- the old one: version one, to compare with
- from the next room · from the start · stop
- only on your own computer: this one? bun run pick raga (copy · copied · couldn't) in the folder this came from, and it's what everyone hears first.

## what it knows, `site/privacy.html`

The whole page. It's also in `docs/store.md`, with everything the store's form asks for.

## the popup, `src/popup`

- on · off
- volume · only when you're looking at something else · play over other tabs · not on claude.ai
- play the last one again · stop · save it · 40% · saved · couldn't
- on and off: ⌥⇧M · on and off: no shortcut yet
- when you rest on them: the last one, as a wav file · change the shortcut
- claude.ai is talking. (or thinking, making a list, quoting, drawing a table, writing code, using a tool) · claude.ai, chatgpt.com, all at once.
- claude.ai is talking. you're looking at it, so i'm not playing.
- waiting for claude.ai to say something.
- after any of those, if it's turned all the way down: the volume's at nothing.
- off. nothing is being read.
- another tab has the floor, so i'm not playing.
- the last one, again. · a made-up one, so you can hear it.
- not playing claude.ai. you said.
- can't read this page. if it's one of the nine i know, reload it.
- this browser has nowhere for me to play from. chrome does.
- the browser isn't letting any sound out. are your speakers there?
- something of mine broke. give it half a minute, then try again.
- the file it saves: a reply, felt piano.wav
- the icon's description, in chrome's own list: your ai talks, this plays it. you can hear it think, hear it write code, and hear when it's done.
- the shortcut's, in chrome's own list: turn the music on or off
- on the front page it's plugged into the page, so: this page is talking. · waiting for this page to say something. · not on this page

## the terminal's page, `src/listen`

N is a number, or a name for a made-up one.

- music to my ai · your agents talk, this plays it. it gets the rhythm of what they write, never the words.
- N is working (or thinking, talking, writing code, running something) · N is still running something
- N is waiting for you · two and three are waiting for you · 2 more are waiting for you
- N is done, just now (a minute ago, 5 minutes ago, an hour ago, 2 hours ago) · N stopped halfway · both are done · all four are done · the rest are done
- N's helper · N and its helper · N and 3 helpers · N's helpers are still at it · and 3 more are working
- nobody yet. i'm listening. · start claude code or codex in a terminal. or put your hand in the water. · they'll be along. until then there's the water.
- press one to sit next to it. the others move back. · N is in music-to-my-ai. press it to sit next to it. · you're sitting next to N, in music-to-my-ai. press it again to get up.
- when someone's waiting: N is in music-to-my-ai. · two is in kitchen, four is in shed.
- i can't hear them any more · the window i run in has closed, or i broke. this starts me again: bun run listen
- turn the sound on · it's silent until you click. browsers insist. · one moment · this browser won't let me · everything else still works.
- play them here instead · another tab of mine has the sound. · the sound broke. reload me.
- volume · mute · muted · nobody here is real. it's a demo.
- the tab's title and what a screen reader says: everyone's done · i can't hear them · i can't hear your agents any more. bun run listen starts me again. · your agents. press one to sit next to it
- in the terminal: reading along. leave it open in a tab. · made-up agents. nothing of yours is open. · N is in kitchen (claude code) · N is in a folder it didn't mention · N is in kitchen, which isn't real either · something is already on port 4502. probably me, in another window. · something went wrong at … i'm not saying more, it might quote you.
