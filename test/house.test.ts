import { expect, test } from "bun:test";
import type { Begin, End, Stroke } from "../src/core/types";
import { House } from "../src/stage/house";

const begin = (stream: string, at = 0): Begin => ({ type: "begin", stream, at, from: "claude", seed: 1 });
const end = (stream: string, at = 0): End => ({ type: "end", stream, at, how: "done", asked: false });
const stroke = (stream: string, at = 0, begins = false): Stroke => ({
  type: "stroke", stream, at, chars: 10, words: 2, lines: 0, place: "prose", level: 0, ordinal: 0, opens: false, begins,
  stop: "word", past: 0, indent: 0, asking: false, sentence: 0, block: 0, sofar: 0, total: 0, grain: 0.5,
});
const types = (list: { event: { type: string } }[]): string[] => list.map((x) => x.event.type);

test("a reply is introduced with its first text, not before", () => {
  const h = new House();
  expect(h.admit(begin("a"), 0, 10)).toEqual([]);
  expect(types(h.admit(stroke("a", 1, true), 1, 10))).toEqual(["begin", "stroke"]);
  expect(types(h.admit(stroke("a", 2), 2, 10))).toEqual(["stroke"]);
  expect(types(h.admit(end("a", 3), 3, 10))).toEqual(["end"]);
});

test("a reply nobody heard has no ending", () => {
  const h = new House();
  h.wish({ muted: true });
  h.admit(begin("a"), 0, 10);
  expect(h.admit(stroke("a", 1, true), 1, 10)).toEqual([]);
  expect(h.admit(end("a", 2), 2, 10)).toEqual([]);
  expect(h.level(2)).toBe(0);
});

test("other sound stops it, and it comes back on a new sentence", () => {
  const h = new House();
  h.admit(begin("a"), 0, 10);
  h.admit(stroke("a", 0, true), 0, 10);
  expect(h.outside(true, 1)).toBe(true);
  expect(h.outside(true, 2)).toBe(false);
  expect(h.admit(stroke("a", 3, true), 3, 10)).toEqual([]);
  h.outside(false, 10);
  // A call has pauses.
  expect(h.admit(stroke("a", 12, true), 12, 10)).toEqual([]);
  expect(h.admit(stroke("a", 95, true), 95, 10)).toEqual([]);
  expect(h.admit(stroke("a", 101, false), 101, 10)).toEqual([]);
  expect(types(h.admit(stroke("a", 102, true), 102, 10))).toEqual(["begin", "stroke"]);
});

test("changing tabs is a walk to the next room", () => {
  const h = new House();
  h.admit(begin("a"), 0, 10);
  h.admit(stroke("a", 0, true), 0, 10);
  h.look("a", false, 0);
  const near = [0.1, 1, 2, 6].map((t) => h.admit(stroke("a", t), t, 10)[0]!.scene.near);
  expect(near[0]).toBeGreaterThan(0.85);
  expect(near[3]).toBeLessThan(0.02);
  for (let i = 1; i < near.length; i++) expect(near[i]!).toBeLessThan(near[i - 1]!);
});

test("three chairs, kept while you sit, and one more for whoever you're watching", () => {
  const h = new House();
  for (const s of ["a", "b", "c", "d"]) {
    h.admit(begin(s), 0, 10);
    h.look(s, false, 0);
  }
  const seats = ["a", "b", "c"].map((s) => h.admit(stroke(s, 1, true), 1, 10)[1]!.scene.seat);
  expect(seats).toEqual([0, 1, 2]);
  expect(h.admit(stroke("d", 1, true), 1, 10)).toEqual([]);
  h.admit(end("b", 2), 2, 10);
  expect(h.admit(stroke("a", 2), 2, 10)[0]!.scene.seat).toBe(0);
  expect(h.admit(stroke("d", 3, true), 3, 10)[1]!.scene.seat).toBe(1);
  h.admit(begin("e", 4), 4, 10);
  h.look("e", true, 4);
  expect(h.admit(stroke("e", 4, true), 4, 10)[1]!.scene.seat).toBe(3);
});

test("only when I'm not looking", () => {
  const h = new House();
  h.wish({ away: true });
  h.admit(begin("a"), 0, 10);
  expect(h.admit(stroke("a", 1, true), 1, 10)).toEqual([]);
  h.look("a", false, 2);
  expect(types(h.admit(stroke("a", 3, true), 3, 10))).toEqual(["begin", "stroke"]);
  h.look("a", true, 4);
  // Looking again: let go of it rather than leave it hanging.
  const out = h.admit(stroke("a", 5), 5, 10);
  expect(types(out)).toEqual(["end"]);
});

test("gets tired with use, recovers with quiet, and sleeps it off", () => {
  const h = new House();
  expect(h.tired(0)).toBe(0);
  let now = 0;
  const work = (minutes: number, share: number): void => {
    for (let i = 0; i < minutes * 6; i++) {
      now += 10;
      h.sounded(10 * share, now);
    }
  };
  work(30, 0.15);
  const morning = h.tired(now);
  work(120, 0.15);
  const noon = h.tired(now);
  expect(morning).toBeGreaterThan(0.05);
  expect(noon).toBeGreaterThan(morning);
  now += 45 * 60;
  expect(h.tired(now)).toBeLessThan(noon * 0.75);
  now += 10 * 3600;
  expect(h.tired(now)).toBeLessThan(0.01);
});

test("a tired house is quieter but never gone", () => {
  const h = new House();
  h.wish({ volume: 0.6 });
  const fresh = h.level(0);
  expect(fresh).toBeCloseTo(1, 1);
  for (let t = 0; t < 7200; t += 10) h.sounded(10, t);
  const worn = h.level(7200);
  expect(20 * Math.log10(worn / fresh)).toBeCloseTo(-5, 0);
});

test("someone who plays music in a tab all day can say so", () => {
  const h = new House();
  h.outside(true, 1);
  expect(h.quiet(100)).toBe(true);
  h.wish({ over: true });
  expect(h.quiet(100)).toBe(false);
  expect(h.outside(true, 101)).toBe(false);
});

test("someone who has gone quiet gives up the chair, to anyone, and can have it back", () => {
  const h = new House();
  for (const s of ["a", "b", "c", "d"]) {
    h.admit(begin(s), 0, 10);
    h.look(s, 0.7, 0);
  }
  for (const s of ["a", "b", "c"]) h.admit(stroke(s, 1, true), 1, 10);
  h.admit(stroke("b", 12), 12, 10);
  h.admit(stroke("c", 14), 14, 10);
  h.look("d", 0.2, 14);
  // Nobody has been quiet long enough yet.
  expect(h.admit(stroke("d", 15, true), 15, 10)).toEqual([]);
  const out = h.admit(stroke("d", 22, true), 22, 10);
  expect(out.map((x) => [x.event.type, x.event.stream])).toEqual([["end", "a"], ["begin", "d"], ["stroke", "d"]]);
  expect(out[2]!.scene.seat).toBe(0);
  expect(h.voices).toBe(3);
  // It wasn't finished, so its own ending isn't owed. Its next sentence is.
  expect(h.admit(stroke("a", 23), 23, 10)).toEqual([]);
  expect(h.admit(stroke("a", 24, true), 24, 10).map((x) => x.event.stream)).toEqual(["d", "a", "a"]);
});

test("someone nearer takes the furthest chair, never the other way round", () => {
  const h = new House();
  for (const [s, near] of [["a", 0.7], ["b", 0.2], ["c", 0.7], ["d", 0.7], ["e", 0.2]] as const) {
    h.admit(begin(s), 0, 10);
    h.look(s, near, 0);
  }
  for (const s of ["a", "b", "c"]) h.admit(stroke(s, 1, true), 1, 10);
  expect(h.admit(stroke("e", 2, true), 2, 10)).toEqual([]);
  expect(h.admit(stroke("d", 2, true), 2, 10).map((x) => [x.event.type, x.event.stream])).toEqual([["end", "b"], ["begin", "d"], ["stroke", "d"]]);
  expect(h.admit(stroke("b", 3, true), 3, 10)).toEqual([]);
});
