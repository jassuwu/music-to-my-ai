import { expect, setDefaultTimeout, test } from "bun:test";
import { AT_HAND, type ReplyEvent, type Stroke } from "../src/core/types";
import { direction } from "../src/directions";
import { render, score } from "../src/stage/perform";
import { loadPacks } from "../lab/packs";

setDefaultTimeout(120_000);
const RATE = 24000;
const say = (at: number, over: Partial<Stroke>): Stroke => ({
  type: "stroke", stream: "a", at, chars: 28, words: 5, lines: 0, place: "prose", level: 0, ordinal: 0, opens: false, begins: false,
  stop: "word", past: 0, indent: 0, asking: false, sentence: 0, block: 0, sofar: 0, total: Math.round(at * 150), grain: (at * 7.31) % 1, ...over,
});
/** The loudest tenth of the 0.4 s windows in a stretch, dB, with the rumble taken off as an ear would. */
const level = (x: Float32Array, from: number, to: number, rumble = 100): number => {
  const all: number[] = [];
  let low = 0;
  const y = x.map((v) => v - (low += (v - low) * (1 - Math.exp((-2 * Math.PI * rumble) / RATE))));
  for (let t = from; t + 0.4 < to; t += 0.1) {
    let s = 0;
    for (let i = Math.round(t * RATE); i < (t + 0.4) * RATE; i++) s += y[i]! ** 2;
    all.push(10 * Math.log10(s / (0.4 * RATE) + 1e-14));
  }
  all.sort((a, b) => a - b);
  return all[Math.floor(all.length * 0.9)]!;
};

// Next door is 8 to 12 dB down. If code were too, a reply that got to its code
// would sound like it had left the room, and the prose after it would jump out.
test.each(["felt", "nylon", "postcards", "breath", "raga"])("%s: code is quieter than prose, and still here", async (id) => {
  const d = direction(id);
  const packs = await loadPacks(d.packs);
  const gaps: number[] = [];
  for (let seed = 1; seed <= 2; seed++) {
    const ev: ReplyEvent[] = [{ type: "begin", stream: "a", at: 0, from: "", seed }];
    for (let i = 0; i < 40; i++) ev.push(say(0.1 + i * 0.2, { opens: i === 0, begins: i === 0, stop: i % 9 === 8 ? "sentence" : i % 5 === 4 ? "clause" : "word", sentence: Math.floor(i / 9), sofar: (i % 9) * 28 }));
    for (let i = 0; i < 32; i++) ev.push(say(9.5 + i * 0.25, { place: "code", block: 1, lines: 1, stop: "line", begins: true, opens: i === 0, indent: [0, 1, 2, 2, 1, 0][i % 6]! }));
    const { l } = render(d.build(RATE, packs, seed), score(d, ev, seed, () => AT_HAND), { rate: RATE, from: 0, seconds: 18 });
    gaps.push(level(l, 0.5, 8.1) - level(l, 11, 17.5));
  }
  const gap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThan(10);
});

// Quiet, but not so quiet that it sounds like nothing is happening. Then the lid comes off, and that has to be plain.
test.each(["felt", "nylon", "postcards", "breath", "raga"])("%s: thinking is about 10 dB under the answer, and the answer steps out of it", async (id) => {
  const d = direction(id);
  const packs = await loadPacks(d.packs);
  const gaps: number[] = [];
  for (let seed = 1; seed <= 3; seed++) {
    const ev: ReplyEvent[] = [{ type: "begin", stream: "a", at: 0, from: "", seed }];
    for (let i = 0; i < 50; i++) ev.push(say(0.1 + i * 0.2, { place: "thinking", opens: i === 0, begins: i % 9 === 0 }));
    for (let i = 0; i < 40; i++) ev.push(say(10.6 + i * 0.2, { block: 1, opens: i === 0, begins: i % 9 === 0, stop: i % 9 === 8 ? "sentence" : i % 5 === 4 ? "clause" : "word", sentence: Math.floor(i / 9), sofar: (i % 9) * 28 }));
    const { l, r } = render(d.build(RATE, packs, seed), score(d, ev, seed, () => AT_HAND), { rate: RATE, from: 0, seconds: 19 });
    // Some of these sit a little to one side, and most are low, so only what a loudness meter leaves out is left out.
    const both = (from: number, to: number): number => 10 * Math.log10((10 ** (level(l, from, to, 38) / 10) + 10 ** (level(r, from, to, 38) / 10)) / 2);
    const thinking = both(0.5, 10.5);
    gaps.push(both(11, 18.6) - thinking);
    expect(both(10.6, 11.6) - thinking).toBeGreaterThan(5);
  }
  // 9 to 11 over real replies. These strokes are more even than any of those, so there's a little either side.
  const gap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  expect(gap).toBeGreaterThan(8.5);
  expect(gap).toBeLessThan(11.5);
});
