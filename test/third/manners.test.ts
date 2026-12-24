import { describe, expect, test } from "bun:test";
import { left, noise, QUIET, type Noise } from "../../src/stage/manners";
import { average, day, DAYS, NOW, reported, rules, type Average, type Rules } from "./day";

/** Sixty made-up days of each kind. The tables: `nice bun test/third/day.ts`. */
const of = (what: string, r: Rules = NOW): Average => average(DAYS[what]!, r);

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
  test.failing("a lively group chat isn't a call: it doesn't lose half the day's replies, or go quiet for 43 minutes", () => {
    const s = of("a lively one");
    expect(s.missed / s.fair).toBeLessThan(0.4);
    expect(s.worst).toBeLessThan(15);
  });
  test.failing("a day with everything in it never has three quarters of an hour of silence nobody asked for", () => {
    expect(of("all of it").worst).toBeLessThan(20);
  });
  /** No number fixes this one: nobody makes a sound for ten minutes at a time, and the tab is all it can hear. */
  test.failing("presenting, with everyone on mute, it doesn't play", () => {
    expect(of("you present, they're on mute").over).toBeLessThan(1);
  });
});

const go = (times: readonly (readonly [number, number])[], from: Noise = QUIET): Noise => times.reduce((n, [a, b]) => noise(noise(n, true, a), false, b), from);
describe("what it remembers for too long", () => {
  /** `wait` only goes back to a minute and a half after half an hour without any sound, and there's always a ping. */
  test.failing("a long wait earned in a morning call isn't still there at four", () => {
    let n = go([[0, 60], [170, 200], [400, 430], [810, 840]]);
    expect(left(n, 840)).toBe(600);
    for (let t = 2000; t < 6 * 3600; t += 1200) n = go([[t, t + 3]], n);
    n = go([[23_000, 23_015]], n); // a fifteen second clip
    expect(left(n, 23_015)).toBeLessThanOrEqual(90);
  });
  /** `lately` has no top. An hour and a half of songs is five thousand seconds of it, and that takes forty minutes to fade. */
  test.failing("when the songs stop, a ping a minute doesn't keep it quiet for forty more", () => {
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

describe("other numbers", () => {
  test("the copy with the numbers let out is the real thing, so the tables mean something", () => {
    const copy = rules();
    for (const parts of Object.values(DAYS)) {
      let a = QUIET;
      let b = QUIET;
      for (const { at, on } of reported(day(3, parts).sound)) {
        a = noise(a, on, at);
        b = copy.noise(b, on, at);
        for (const t of [0, 3, 30, 200]) expect(copy.left(b, at + t)).toBe(left(a, at + t));
      }
    }
  });
  test("doubling only after half a minute of talk, and forgetting sooner, mends the chat and costs calls almost nothing", () => {
    // The price: somebody who says little gets six minutes at most, not ten. test/manners.test.ts:45 would have to say so.
    const better = rules({ DOUBLE: 30, CAP: 120, fresh: true });
    expect(of("a lively one", better).worst).toBeLessThan(15);
    expect(of("all of it", better).worst).toBeLessThan(20);
    for (const what of ["a call you mostly talk in", "a call you mostly listen in"]) expect(of(what, better).over).toBeLessThan(0.1);
    expect(of("... and they hardly say a word", better).over).toBeLessThan(1);
  });
});
