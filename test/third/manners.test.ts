import { describe, expect, test } from "bun:test";
import { left, noise, QUIET, type Noise } from "../../src/stage/manners";
import { average, DAYS, NOW, type Average } from "./day";

/** Sixty made-up days of each kind. The tables: `nice bun test/third/day.ts`. */
const of = (what: string): Average => average(DAYS[what]!, NOW);

describe("a working day", () => {
  test("on a call it stays out of it, whoever does the talking", () => {
    for (const what of ["a call you mostly talk in", "a call you mostly listen in"]) expect(of(what).over).toBeLessThan(0.1);
    // Forty-five minutes of somebody who answers in one word.
    expect(of("... and they hardly say a word").over).toBeLessThan(1);
  });
  test("single pings, videos, a feed and an hour and a half of songs cost next to nothing afterwards", () => {
    for (const what of ["nothing but single pings", "four videos", "two goes at a feed", "songs from 13:30 to 14:54"]) {
      const s = of(what);
      expect(s.missed / s.fair).toBeLessThan(0.02);
      expect(s.worst).toBeLessThan(5);
    }
  });
  /** Three pings a second and a half apart are one sound of five seconds, so they're somebody talking. */
  test("a lively group chat isn't a call: it doesn't lose half the day's replies, or go quiet for 43 minutes", () => {
    const s = of("a lively one");
    expect(s.missed / s.fair).toBeLessThan(0.4);
    expect(s.worst).toBeLessThan(15);
  });
  test("a day with everything in it never has three quarters of an hour of silence nobody asked for", () => {
    expect(of("all of it").worst).toBeLessThan(20);
  });
  /** No number fixes this one: nobody makes a sound for ten minutes at a time, and the tab is all it can hear. */
  test.failing("presenting, with everyone on mute, it doesn't play", () => {
    expect(of("you present, they're on mute").over).toBeLessThan(1);
  });
});

const go = (times: readonly (readonly [number, number])[], from: Noise = QUIET): Noise => times.reduce((n, [a, b]) => noise(noise(n, true, a), false, b), from);
describe("what it remembers for too long", () => {
  /** There's always a ping, so half an hour without any sound may never come. */
  test("a long wait earned in a morning call isn't still there at four", () => {
    let n = go([[0, 60], [170, 200], [400, 430], [810, 840]]);
    expect(left(n, 840)).toBe(360);
    for (let t = 2000; t < 6 * 3600; t += 1200) n = go([[t, t + 3]], n);
    n = go([[23_000, 23_015]], n); // a fifteen second clip
    expect(left(n, 23_015)).toBeLessThanOrEqual(90);
  });
  /** An hour and a half of songs is five thousand seconds. Counted in full, that takes forty minutes to fade. */
  test("when the songs stop, a ping a minute doesn't keep it quiet for forty more", () => {
    let n = go(Array.from({ length: 25 }, (_, i) => [i * 211, i * 211 + 210] as const));
    const over = n.at;
    let free = Infinity;
    for (let i = 1; i < 60 && free === Infinity; i++) {
      if (left(n, over + i * 60) === 0) free = i;
      n = go([[over + i * 60, over + i * 60 + 3]], n);
    }
    expect(free).toBeLessThan(20);
  });
});
