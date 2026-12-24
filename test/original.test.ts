import { expect, test } from "bun:test";
import { AT_HAND, type Note, type Stroke } from "../src/core/types";
import { ORIGINALS } from "../src/directions/original";
import { rng } from "../src/music/rng";
import { compose } from "../src/stage/perform";
import { carryState, flourishNotes } from "../video/score/v1/core/engine";
import { initMapping, mapChunk, releaseScale } from "../video/score/v1/core/mapping";
import { INSTRUMENTS } from "../video/score/v1/instruments";

/** How the first version chose up or down: from the text itself. */
function hash(str: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
const near = (n: number): number => Math.round(n * 1e6) / 1e6;

test("the six are the first version's six", () => {
  expect(ORIGINALS.map((d) => d.id)).toEqual(INSTRUMENTS.map((i) => i.id));
  expect(ORIGINALS.map((d) => d.name)).toEqual(INSTRUMENTS.map((i) => i.label.toLowerCase()));
});

test.each(INSTRUMENTS.map((i) => [i.id, i] as const))("%s plays the first version's notes, one for one", (id, inst) => {
  const r = rng(7);
  const events = [];
  const was: number[][] = [];
  let state = initMapping();
  let at = 0;
  for (let reply = 0; reply < 6; reply++) {
    const stream = `r${reply}`;
    for (let i = 0; i < 120; i++) {
      at += 0.02 + r() * 0.4;
      const chars = Math.ceil(Math.exp(r() * 8.5));
      const text = `${i} ${Math.floor(r() * 1e9)}`;
      const code = r() < 0.3;
      const ends = !code && r() < 0.2;
      events.push({ type: "stroke", stream, at, chars, place: code ? "code" : "prose", stop: ends ? "sentence" : "word", past: 0, grain: hash(text, state.count) } as Stroke);
      const next = mapChunk(state, { text, chars, isCode: code, endsSentence: ends, at }, inst);
      state = next.state;
      for (const n of next.notes) was.push([n.atSec, n.midi, n.gain, n.bright, inst.release * releaseScale(chars)]);
    }
    at += 1;
    events.push({ type: "end", stream, at, how: "done", asked: false } as const);
    for (const n of flourishNotes(at, inst)) was.push([n.atSec, n.midi, n.gain, n.bright, inst.release]);
    state = carryState(state);
  }
  const walk = ORIGINALS.find((d) => d.id === id)!.compose(1);
  const is = compose(walk, events, () => AT_HAND).filter((g): g is Note => g.type === "note").map((n) => [n.at, n.midi, n.hint!.gain!, n.hint!.bright!, n.hold]);
  was.sort((a, b) => a[0]! - b[0]!);
  expect(is.map((n) => n.map(near))).toEqual(was.map((n) => n.map(near)));
});
