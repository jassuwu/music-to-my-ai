import { describe, expect, test } from "bun:test";
import { clashes, held } from "../lab/score";
import { events, recording } from "../lab/streams";
import { loadPacks } from "../lab/packs";
import { AT_HAND, type Gesture, type Note, type Player, type ReplyEvent } from "../src/core/types";
import { orchestra } from "../src/directions/orchestra";
import { render, score } from "../src/stage/perform";

const RATE = 48000;
const REPLIES = ["egg", "yes", "question", "list", "code", "thinking", "refactor", "long", "essay", "hindi"];
const PACES = ["claude", "chatgpt", "steady", "slow", "frames", "instant"];

const notesOf = (gs: readonly Gesture[]): Note[] => gs.filter((g): g is Note => g.type === "note");
const play = async (id: string, site: string, seed = 1): Promise<{ heard: ReplyEvent[]; gestures: Gesture[]; end: number }> => {
  const rec = await recording(id, { site });
  const heard = events(rec, 0, id, seed);
  return { heard, gestures: score(orchestra, heard, seed, () => AT_HAND, 9), end: rec.end.at };
};
const starts = (gs: readonly Gesture[]): Note[] => notesOf(gs).filter((n) => n.art !== "off" && n.art !== "lean");
const who = (gs: readonly Gesture[], from = 0, to = Infinity): Set<Player> => new Set(starts(gs).filter((n) => n.at >= from && n.at < to).map((n) => n.who!));

const BRASS: Player[] = ["horn", "trumpet", "trombone", "tuba"];
const any = (on: Set<Player>, of: Player[]): boolean => of.some((p) => on.has(p));

describe("the text is what's playing", () => {
  test("no note comes before the text that caused it, and none without text", async () => {
    for (const id of REPLIES) {
      const { heard, gestures } = await play(id, "steady");
      const landed = new Set(heard.map((e) => e.at));
      for (const n of notesOf(gestures)) {
        expect(n.at).toBeGreaterThanOrEqual(n.cause);
        expect(landed.has(n.cause)).toBe(true);
      }
    }
  });

  test("a stream that stalls goes quiet, and nothing new starts until text comes back", async () => {
    const { heard } = await play("essay", "steady");
    const cut = heard.findIndex((e) => e.at > 6);
    const stalled = heard.map((e, i) => (i < cut ? e : { ...e, at: e.at + 12 })) as ReplyEvent[];
    const gestures = score(orchestra, stalled, 1, () => AT_HAND, 9);
    const last = heard[cut - 1]!.at;
    const back = stalled[cut]!.at;
    expect(starts(gestures).filter((n) => n.at > last + 2.5 && n.at < back)).toEqual([]);
    expect(held(gestures).filter((h) => h.from < last + 2 && Math.min(h.to, h.from + 6) > last + 8)).toEqual([]);
  });

  test("same reply, same music", async () => {
    const a = await play("refactor", "claude");
    const b = await play("refactor", "claude");
    expect(a.gestures).toEqual(b.gestures);
  });
});

describe("who plays when", () => {
  test("a short answer is a few players, a long one gets everybody", async () => {
    const short = who((await play("egg", "slow")).gestures);
    const long = who((await play("long", "steady")).gestures);
    expect(short.size).toBeLessThanOrEqual(8);
    expect(any(short, ["trumpet", "trombone", "tuba", "timpani", "cymbal"])).toBe(false);
    expect(long.size).toBeGreaterThanOrEqual(14);
  });

  test("a heading brings in brass", async () => {
    const { heard, gestures } = await play("long", "steady");
    const headings = heard.filter((e, i) => e.type === "stroke" && e.place === "heading" && !(heard[i - 1]?.type === "stroke" && (heard[i - 1] as { place?: string }).place === "heading"));
    expect(headings.length).toBeGreaterThan(1);
    const brass = held(gestures).filter((h) => BRASS.includes(h.note.who!));
    for (const h of headings) expect(brass.some((b) => b.from < h.at + 1.2 && b.to > h.at + 0.6)).toBe(true);
  });

  test("a list brings in harp and winds; code brings in low strings and timpani", async () => {
    const list = await play("list", "steady");
    expect(any(who(list.gestures), ["harp"])).toBe(true);
    expect(any(who(list.gestures), ["flute", "oboe", "clarinet", "bassoon"])).toBe(true);
    const code = await play("refactor", "steady");
    const from = code.heard.find((e) => e.type === "stroke" && e.place === "code")!.at;
    const on = who(code.gestures, from + 1, from + 8);
    expect(any(on, ["celli"]) && any(on, ["basses"]) && any(on, ["timpani"])).toBe(true);
  });
});

describe("notes", () => {
  test("no two held notes sit a semitone apart for long, at any speed", async () => {
    for (const id of REPLIES) {
      for (const site of PACES) {
        const { gestures, end } = await play(id, site);
        const rubbed = clashes(held(gestures)).reduce((s, c) => s + c.long, 0);
        expect({ id, site, ok: rubbed <= Math.max(0.6, end * 0.02), rubbed: rubbed <= Math.max(0.6, end * 0.02) ? 0 : rubbed }).toEqual({ id, site, ok: true, rubbed: 0 });
      }
    }
  });

  test("a fast model doesn't pile up: the music stays close behind the text", async () => {
    for (const site of ["frames", "instant", "chatgpt", "claude"]) {
      const { gestures, end } = await play("long", site);
      const late = starts(gestures).filter((n) => n.at < end).map((n) => n.at - n.cause);
      expect(Math.max(...late)).toBeLessThan(2.6);
      const perSecond = new Map<number, number>();
      for (const n of starts(gestures)) perSecond.set(Math.floor(n.at), (perSecond.get(Math.floor(n.at)) ?? 0) + 1);
      expect(Math.max(...perSecond.values())).toBeLessThan(75);
    }
  });

  test("the music is with the text: half of it inside a quarter of a second, a heading's brass inside one", async () => {
    for (const site of ["claude", "chatgpt", "steady", "slow", "frames"]) {
      const { heard, gestures, end } = await play("long", site);
      const soonest = new Map<number, number>();
      for (const n of starts(gestures)) if (n.at < end) soonest.set(n.cause, Math.min(soonest.get(n.cause) ?? 9, n.at - n.cause));
      const late = [...soonest.values()].sort((a, b) => a - b);
      expect(late[late.length >> 1]!).toBeLessThan(0.25);
      expect(late[Math.floor(late.length * 0.95)]!).toBeLessThan(0.5);
      if (site !== "steady" && site !== "slow") continue; // Any faster and two headings share a fanfare.
      const first = heard.find((e) => e.type === "stroke" && e.place === "heading" && e.at > 4);
      if (first) expect(any(who(gestures, first.at, first.at + 1), BRASS)).toBe(true);
    }
  });

  test("a long reply that lands all at once still gets a big ending", async () => {
    const { gestures, end } = await play("long", "instant");
    expect(who(gestures, end).size).toBeGreaterThan(10);
  });

  test("it ends: a last chord after the last text, and then it's over", async () => {
    for (const id of ["egg", "question", "long", "refactor"]) {
      const { gestures, end } = await play(id, "steady");
      const last = starts(gestures).filter((n) => n.at >= end);
      expect(last.length).toBeGreaterThan(2);
      expect(Math.max(...last.map((n) => n.at))).toBeLessThan(end + 6);
    }
  });
});

test("everybody at once doesn't clip, and it's silent when it's over", async () => {
  const { gestures, end } = await play("refactor", "claude");
  const { l, r } = render(orchestra.build(RATE, await loadPacks(orchestra.packs), 1), gestures, { rate: RATE, from: 0, seconds: end + 12 });
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
  expect(peak).toBeGreaterThan(0.05);
  expect(peak).toBeLessThan(0.98);
  let tail = 0;
  for (let i = l.length - RATE / 2; i < l.length; i++) tail = Math.max(tail, Math.abs(l[i]!));
  expect(tail).toBeLessThan(0.004);
}, 30_000);
