# the plan

What it's for: you hear your ai's reply arrive, as music, without watching it.

What's good about it: the stream is the instrument. Every note is a piece of the reply landing. No loops, no backing track, and nothing plays unless text arrives.

When an idea disagrees with those two sentences, the sentences win.

## round two

Round one (tag `round-one`) had five delicate sounds, a glass website and a page for terminals. It was the wrong thing: a real chat should sound like an orchestra, and the site should stay the simple page it was.

So:

- **The site is the original page, in a dark room.** The same name, line, green button and chat, and the same few paragraphs under it. jass wanted it more dramatic: "like a hollow space with the text actually appearing like it would in an AI chat with the instruments, just flying and playing like a ghost is playing it around it."
  - the room is empty until you press play, and empty again at the end
  - the light in it comes from the newest words
  - an instrument pops in on its first note and pops out when its part is over. It never does anything that isn't a note you can hear
  - there's one instrument for each part you can hear. One piano is one piano. A one-line answer is four of them and six for its last chord, a long one gets to about twenty. A phone gets one of each at most
  - all of it is made in code: twenty-one instruments, no models to license. three.js draws it, and the extension doesn't have it
  - it loads after the page. No 3d, and you still get the chat and the music. Reduced motion, and they stay where they appear
- **Same name, new look.** Three others were tried (tutti, orchestrion, ghost note) and jass kept this one. In the lettering each i is a typing cursor with a note for its dot, and the icon is the same two things put together: a note whose stem is the cursor. The colours stay
- **One demo, in that chat.** Press play, a reply streams in, the orchestra plays it live with the extension's own engine. Or paste your own text.
- **The orchestra is the default and the main job.** Real recordings of a real orchestra (VSCO 2 CE, CC0). Sections come in for a reason:
  - a short reply is a few players
  - prose: strings, and a tune that moves between them and the winds
  - a heading, or a big point: brass
  - a list: harp and winds, a step up for each item
  - code: low strings and timpani
  - thinking: low, soft, held
  - the end of a sentence: a breath. The end of the reply: a cadence, as big as the reply was
- **The original's six voices stay**, sounding like the original.
- **Kept from round one**: the part that reads nine chat sites without keeping their words, the hidden page that plays, being quiet for a call, the bench for measuring what nobody here can hear.
- **Gone**: the five sounds, the glass, the stage, the choosing page, the terminal page.

## how it's measured

Nobody making this can hear, so everything below is a number and none of it says it sounds good.

- `bun lab/score.ts <reply>` prints who plays when, against the text
- `bun lab/balance.ts <reply>` prints how loud each family is, second by second
- `test/orchestra.test.ts` holds it to: nothing without text, half the notes inside a quarter of a second of their text, brass at a heading, nobody holding a note a semitone from anybody, no clipping, an ending
- `bun bench/room.ts` checks the instruments on the page against the notes: who came in, how late, whether there are as many as there are parts, and whether the room is empty at the end
- `bun lab/nine.ts` puts three replies through the original, round one and this, and writes a page to listen to them on
