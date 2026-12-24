this reply. every time a few more characters of it land on the page, an orchestra plays them. nothing is looping underneath, and when the text stops, so does the music.

the strings carry ordinary sentences. they breathe at the full stops, and the tune moves to a flute or an oboe now and then. the longer an answer goes on, the more of them join in.

## a heading brings in the brass

so does a big point. it's the easiest way to hear a new part start without looking.

- a list goes to the harp and the woodwinds
- every item is a step up from the last one
- so you can hear how far down it you are

code is low strings and a drum:

```js
for (const chunk of reply) {
  if (!chunk.text) continue;
  orchestra.play(chunk);
}
```

that's the whole idea. the pace you're hearing is the pace it's being written, so a short answer is a few players and a long one gets everybody. and when it's finished, you'll hear it finish.
