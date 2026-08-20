---
id: 19
title: Launch video — the extension scores its own demo
labels: [wayfinder:build]
status: open
assignee: jass
blocked-by: []
---

## Question

[Publishing](0018-publishing.md) parked a demo video for twitter with "the page is the demo". The page is a demo you have to press play on. A launch needs something that plays itself, on a timeline, with sound — and for a product whose entire claim is that a stream makes music, a video is the only artefact that can show the claim and be the claim at the same time.

The question was never "how do we edit a video". It was: can the soundtrack be the product's actual output rather than a stock bed under a screen recording?

## Decisions

**The soundtrack is rendered by the extension.** `video/score/render-score.ts` imports `src/core/mapping`, `src/core/sampler`, `src/instruments` and `src/core/engine` unmodified, points the sampler's `chrome.runtime.getURL` at `assets/` the way `site/demo.ts` does, and plays the whole film through an `OfflineAudioContext`. Every pitch, gain, octave drop, burst-thin and reverb tail in the video came out of the shipped mapping. There is no music in this video that a user could not produce by installing it.

**One timeline, read twice.** `video/src/timeline.ts` is the script: an ordered list of blocks that expands into Chunk arrivals with times on the frame grid. The audio renderer feeds those Chunks to `mapChunk`; the picture reveals the same Chunks' text at the same times. Sync is structural — there is no offset to nudge, and no way for the note and the word to disagree. Editing the copy re-times the music.

**The tag is the slide switcher.** `Engine.onStreamEnd`'s rising three notes already exist to say "that reply is over". The closing slides are each their own Stream, so the sound that switches a slide is the sound the product makes at the end of every answer, not a transition effect chosen to sit near it. This is why `flourishNotes` and `carryState` were lifted out of `Engine` into exported functions: the video plays the shipped ending rather than a copy of it that can drift.

**The mute is demonstrated by muting.** ⌘⇧M is named, then fired: the master gain goes to zero while the text keeps arriving, and the piano roll keeps drawing marks — hollow ones, struck and inaudible. The popup's slider and mute checkbox read the same events that automate the master gain, because the extension keeps them separate and multiplies them, so the knob is where it is *because of* the level.

**The picture is rebuilt, not recorded.** A screen recording would have fixed the camera, the pacing and the audio to one take. The chat page, the popup and the piano roll are Remotion components using jass.gg's tokens — the same two neutrals, the same invariant lime that may fill and rule and never be body text, the same absence of borders, cards and rounded corners. Baskervville and Geist Mono stand in for the paper and machine roles the site falls back to system faces for, since a video has no download budget to protect.

**Remotion, in `video/`, with its own `package.json`.** Same reasoning as the site: the extension's build stays `bun build` and nothing else. The video needs React, a renderer and Chrome; none of that belongs anywhere near a content script. `bun` runs the score renderer (`bun run score`), `npx remotion render` renders the picture.

**Two cuts.** 1920×1080 for the site, the README and twitter's player; 1080×1920 for phones. Same timeline, same score, different `layoutFor()` — a re-layout, not a crop.

**The flood replaced the code block.** The first cuts made the "big text, big sound" point twice: once with a 626-character code block arriving in a single callback, once with a paragraph dumping fast. Two climaxes is no climax, and the code block was the one that needed a special case in the script. So the reply accelerates through four gears while the Chunks get fatter: 191, 490, 1,410 and 3,254 characters a second. The last three Chunks are 627, 563 and 654 characters, all well past the 318 where `weightOf` crosses 0.8 and the mapping writes a sub-octave underneath. The heaviest notes in the film are produced by prose being long, which is the thing the film is claiming. `video/` no longer renders code at all.

**The Voice changes inside the flood, and bass cannot have the peak.** Someone clicking through the roster mid-answer is an ordinary thing to do, so the popup opens before the flood starts and the Voice changes at every gear — kalimba, harp, piano, kalimba. The walk keeps its place across a switch; only the recording underneath it changes, which is exactly what the film says while it happens. Bass was the obvious pick for the heaviest gear and it is wrong: its base sits at MIDI 40, so a sub-octave lands 8 semitones from the nearest sample, past `mapChunk`'s 5-semitone artifact budget, and the guard correctly refuses it. The result was the film's biggest arrivals landing on the roster's quietest voice with no bottom under them. Measured: peak went from −7.3 dBFS on kalimba to −10.3 on bass. Bass gets its turn in the popup instead, where its register is the point rather than a problem.

**The ending reformats the line, and the selection is the finish.** The end card is one line, because printing the name over the address says "music to my ai" twice and calls the second one a link. The two halves sit in different roles because they are different kinds of thing: a name is the paper role, the way jass.gg sets its h1, and an address is a fact, like every hostname in the popup and the stamp in the footer, so it is machine. The tag hands one role to the other, hyphens materialise in the gaps, and `.jass.gg` opens off the end. Monospace is what makes that read as one object changing rather than two swapping, since a space and a hyphen are the same advance and nothing has to move to make room.

Then it gets highlighted. An underline was the first answer and it was wrong twice: jass.gg draws that on hover and nobody is hovering, and the descenders of `j` and `gg` sit on top of the rule. `::selection` is the site's other lime job, it needs no clearance under the baseline, and a highlighted address is what someone does a second before copying it.

**Cut for a stranger, not for the repo.** The first assembly was 38s and correct about everything: it named the chunk rate, printed `1 callback · 626 chars · weight 0.95 · −1 octave · + sub-octave` under the code block, counted "chunks in, notes out", and spent two of its four slides on the tuned/generic adapter split. All of that is true and none of it survives someone deciding in three seconds whether to keep watching. jass: "it's nice that it gets everything right but idk… think of the users." The reply lost 42% of its characters, the code block went from fifteen lines to nine, the annotations went entirely, the counter became "47 notes so far", and four slides became two plus the end card, then one. 28s. The spine is unchanged — silence, one note, it is the text, it gets busy, a big block lands heavy, the controls, the mute, the tag — because the spine was never the dense part.

## Open

- `node-web-audio-api`'s `AudioParam.setTargetAtTime` returns values on the order of 1e38. The score renderer substitutes a 60ms linear ramp for `Engine.setVolume`'s 20ms exponential approach; it is the only line in the render path that is not the shipped one. Worth an upstream issue.
- The film is silent for its first ~2.5 seconds by design. Twitter autoplays muted, so the first frames need to earn a tap without sound. Open: whether to burn a "sound on" mark into them.
- Integrated loudness is −18.5 LUFS against the −14 platforms sit at, and LRA is 9.7. Raising it means either losing headroom or limiting the range, and the range is the demo. Open.
- The film never says "chrome extension" and never names itself until the last card. Open whether a stranger needs either earlier.
- The landing page demo was retuned alongside it (`site/demo.ts`): 6.6 Chunks/sec instead of 4.8, smaller and more uneven Chunk targets, and a chain of timeouts instead of one interval so the gap between Chunks varies. One fixed interval is what made it read as a typewriter — a metronome the ear stops listening to. Same footprint, 18 notes instead of 14.
