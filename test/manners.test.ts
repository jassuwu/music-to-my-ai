import { expect, test } from "bun:test";
import { left, noise, QUIET, type Noise } from "../src/stage/manners";

/** On and off, in seconds. */
const after = (times: readonly number[], from: Noise = QUIET): Noise => times.reduce((n, t, i) => noise(n, i % 2 === 0, t), from);

test("a ping is over a moment after it's over", () => {
  expect(left(QUIET, 0)).toBe(0);
  expect(left(after([100, 103]), 103)).toBe(4);
  expect(left(after([100, 103]), 108)).toBe(0);
  expect(left(after([100]), 200)).toBe(Infinity);
});

test("pings are pings, however many", () => {
  let n = QUIET;
  for (let t = 0; t < 3600; t += 45) n = noise(noise(n, true, t), false, t + 3);
  expect(left(n, n.at)).toBe(4);
});

test("a long chime every few minutes doesn't take the afternoon", () => {
  let n = QUIET;
  let silent = 0;
  for (let t = 0; t < 4 * 3600; t += 240) {
    n = noise(noise(n, true, t), false, t + 4.5);
    silent += 4.5 + Math.min(235.5, left(n, t + 4.5));
  }
  expect(silent / (4 * 3600)).toBeLessThan(0.45);
});

test("a call isn't over because it's your turn to talk", () => {
  // They say hello, and then something short every so often. You do most of it.
  expect(left(after([0, 4]), 4)).toBeGreaterThanOrEqual(60);
  const n = after([0, 5, 20, 24, 70, 73, 130, 133]);
  expect(left(n, 133)).toBeGreaterThan(80);
});

test("coming back too early makes it wait longer next time, up to a point", () => {
  let n = after([0, 60]);
  const waits: number[] = [];
  for (let i = 0; i < 6; i++) {
    const hold = left(n, n.at);
    waits.push(hold);
    n = noise(noise(n, true, n.at + hold + 20), false, n.at + hold + 50);
  }
  expect(waits).toEqual([90, 180, 360, 600, 600, 600]);
  // A ping in between isn't them coming back.
  const ping = noise(noise(n, true, n.at + 700), false, n.at + 703);
  expect(ping.wait).toBe(n.wait);
  // Tomorrow it's forgotten.
  const later = noise(noise(n, true, n.at + 4000), false, n.at + 4060);
  expect(left(later, later.at)).toBe(90);
});

test("told twice is told once", () => {
  const n = after([10]);
  expect(noise(n, true, 50)).toBe(n);
});
