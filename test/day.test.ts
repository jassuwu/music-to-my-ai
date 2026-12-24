import { describe, expect, test } from "bun:test";
import { day, measure, perform } from "../lab/day";
import { CHOICES, direction, OLD } from "../src/directions";

/** Whole working days, so a bad note that turns up once in ten thousand turns up here. */
const days = await Promise.all([1, 2, 3].map(day));

describe.each(CHOICES.map((d) => d.id))("three days of %s", (id) => {
  const played = days.map((d, i) => perform(direction(id).compose(i + 1), d, true));

  test("every note is a real note, and something caused it", () => {
    for (const { notes } of played) {
      const bad = notes.filter(
        (n) => !(n.midi > 20 && n.midi < 110 && n.vel > 0 && n.vel <= 1 && Math.abs(n.pan) <= 1 && n.hold > 0 && n.at >= n.cause - 1e-6 && n.at - n.cause < 1.6),
      );
      expect(bad.slice(0, 3)).toEqual([]);
    }
  });

  test("nothing plays over a call", () => {
    played.forEach((p, i) => expect(measure(days[i]!, p)["notes over someone else"]).toBe(0));
  });

  test("it doesn't repeat itself the way the old one did", () => {
    const old = measure(days[0]!, perform(direction(OLD).compose(1), days[0]!, true));
    const now = measure(days[0]!, played[0]!);
    for (const k of ["openings heard before %", "endings heard before %", "six-note figures again %"]) {
      expect(now[k]!).toBeLessThan(old[k]! / 2.5);
    }
  });

  test("the last reply of the day has fewer notes in it than the first", () => {
    const m = measure(days[0]!, played[0]!);
    expect(m["onsets/s, last ten"]!).toBeLessThan(m["onsets/s, first ten"]!);
  });
});
