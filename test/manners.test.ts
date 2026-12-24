import { expect, test } from "bun:test";
import { freeAt, noise, QUIET, type Noise } from "../src/stage/manners";

/** On and off, in seconds. */
const after = (times: readonly number[], from: Noise = QUIET): Noise => times.reduce((n, t, i) => noise(n, i % 2 === 0, t), from);

test("a ping is over a moment after it's over", () => {
  expect(freeAt(QUIET)).toBeLessThan(0);
  expect(freeAt(after([100, 101]))).toBe(105);
  expect(freeAt(after([100]))).toBe(Infinity);
});

test("a few pings an hour are still pings", () => {
  const n = after([0, 1, 900, 901, 1800, 1801, 2700, 2701]);
  expect(freeAt(n)).toBe(2705);
});

test("a call isn't over because it's your turn to talk", () => {
  // They say something short every so often. You do most of it.
  const n = after([0, 3, 20, 22, 70, 72, 130, 131]);
  expect(freeAt(n)).toBeGreaterThan(131 + 80);
});

test("coming back too early makes it wait longer next time, up to a point", () => {
  let n = after([0, 60]);
  const waits: number[] = [];
  for (let i = 0; i < 6; i++) {
    const free = freeAt(n);
    waits.push(free - n.at);
    n = noise(noise(n, true, free + 20), false, free + 50);
  }
  expect(waits).toEqual([90, 180, 360, 600, 600, 600]);
  // Tomorrow it's forgotten.
  const later = noise(noise(n, true, n.at + 4000), false, n.at + 4060);
  expect(freeAt(later) - later.at).toBe(90);
});

test("told twice is told once", () => {
  const n = after([10]);
  expect(noise(n, true, 50)).toBe(n);
});
