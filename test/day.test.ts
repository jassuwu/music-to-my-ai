import { describe, expect, test } from "bun:test";
import { day, measure, perform } from "../lab/day";
import { CHOICES } from "../src/directions";

/** Whole working days, so a bad note that turns up once in ten thousand turns up here. */
const days = await Promise.all([1, 2, 3].map(day));

/** An ending can be three chords long, and the last of them is a while after the reply was. */
describe.each(CHOICES.map((d) => [d.id, d] as const))("three days of %s", (_, direction) => {
  const played = days.map((d, i) => perform(direction.compose(i + 1), d, true));

  test("every note is a real note, and something caused it", () => {
    for (const { notes } of played) {
      expect(notes.length).toBeGreaterThan(1000);
      const bad = notes.filter(
        (n) => !(n.midi > 20 && n.midi < 110 && n.vel > 0 && n.vel <= 1 && Math.abs(n.pan) <= 1 && n.hold > 0 && n.at >= n.cause - 1e-6 && n.at - n.cause < 2.8),
      );
      expect(bad.slice(0, 3)).toEqual([]);
    }
  });

  test("nothing plays over a call", () => {
    played.forEach((p, i) => expect(measure(days[i]!, p)["notes over someone else"]).toBe(0));
  });
});
