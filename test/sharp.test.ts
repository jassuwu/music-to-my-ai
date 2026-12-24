import { expect, test } from "bun:test";
import { Sharp } from "../src/look/sharp";

/** Draw for a while. `cost` is how long a frame takes at a given sharpness, ms. */
const run = (s: Sharp, frames: number, cost: (level: number) => number): number[] => {
  const seen: number[] = [];
  for (let i = 0; i < frames; i++) seen.push(s.frame(cost(s.level) / 1000));
  return seen;
};

test("sharp for as long as it keeps up", () => {
  expect(new Set(run(new Sharp(), 2000, () => 16.7))).toEqual(new Set([1]));
});

test("fewer pixels when the pixels are the trouble, and no fewer than it takes", () => {
  const s = new Sharp();
  // 40 ms of it is pixels.
  run(s, 2000, (k) => 2 + 40 * k * k);
  expect(s.level).toBeCloseTo(0.72, 2);
  const slow = new Sharp();
  run(slow, 2000, (k) => 2 + 200 * k * k);
  expect(slow.level).toBeLessThan(0.53);
});

test("if it's something else that's slow, it goes back and leaves it", () => {
  const s = new Sharp();
  const seen = run(s, 4000, () => 33.4);
  expect(s.level).toBe(1);
  expect(seen.filter((k) => k < 1).length).toBeLessThan(45);
});

test("coming back to the tab isn't a slow frame", () => {
  const s = new Sharp();
  for (let i = 0; i < 400; i++) s.frame(i % 3 === 0 ? 5 : 0.0167);
  expect(s.level).toBe(1);
});
