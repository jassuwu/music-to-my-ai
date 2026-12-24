import { describe, expect, test } from "bun:test";
import { day, measure, perform } from "../lab/day";
import type { Note } from "../src/core/types";
import { events, recording } from "../lab/streams";
import { CHOICES, direction, OLD } from "../src/directions";
import { compose } from "../src/stage/perform";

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

/** Chrome closes the player after half a minute's quiet, and the next one starts with a new seed. */
test.each(CHOICES.map((d) => d.id))("%s: a conversation keeps its key when the player has been closed", async (id) => {
  const rec = await recording("done");
  const home = (player: number, conversation: number): number => {
    const all = events(rec, 1, "a", conversation);
    const notes = compose(direction(id).compose(player), all, () => ({ near: 1, tired: 0, voices: 1, seat: 0, hour: 11 })).filter((g): g is Note => g.type === "note");
    const last = notes.filter((n) => n.role === "bass").pop()!;
    return ((Math.round(last.midi) % 12) + 12) % 12;
  };
  const keys = new Set<number>();
  for (let conversation = 1; conversation <= 24; conversation++) {
    const key = home(1, conversation * 2654435761);
    keys.add(key);
    for (const player of [2, 77, 1234567]) expect(home(player, conversation * 2654435761)).toBe(key);
  }
  // And they aren't all the same one.
  expect(keys.size).toBeGreaterThan(2);
});
