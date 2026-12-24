import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { AT_HAND, type End, type Gesture, type Note, type ReplyEvent, type Scene } from "../src/core/types";
import { BOOKS, HARMONY, ROADS, type Degree } from "../src/directions/nylon/book";
import { impossible, lags, quantile, rush, take as play, type Take } from "../lab/nylon/check";
import { nylon as direction } from "../src/directions/nylon";
import { Fingers, HOW } from "../src/directions/nylon/composer";
import { fingers, playable } from "../src/directions/nylon/fretboard";
import type { Song } from "../src/directions/nylon/song";
import { compose, render } from "../src/stage/perform";
import { loadPacks } from "../lab/packs";
import { events, recording } from "../lab/streams";

// The first test composes everything the rest look at.
setDefaultTimeout(60_000);

const REPLIES = ["essay", "question", "list", "code", "thinking"];
const SITES = ["claude", "chatgpt", "frames"];
const SEEDS = [1, 2, 4, 7];
const every = REPLIES.flatMap((r) => SITES.flatMap((s) => SEEDS.map((seed) => [r, s, seed] as const)));
/** The same performance is asked about many times. Write it down once. */
const written = new Map<string, Promise<Take>>();
const take = (reply: string, site: string, seed: number, scene: Partial<Scene> = {}): Promise<Take> => {
  const key = JSON.stringify([reply, site, seed, scene]);
  let it = written.get(key);
  if (!it) written.set(key, (it = play(reply, site, seed, scene)));
  return it;
};
const notes = (gs: readonly Gesture[]): Note[] => gs.filter((g): g is Note => g.type === "note");
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

describe("the songbook", () => {
  for (const book of BOOKS) {
    const pc = (m: number): number => (m - book.tonic + 120) % 12;
    test(`${book.id}: every shape is its chord, with the right note in the bass`, () => {
      for (const [degree, shapes] of Object.entries(book.shapes)) {
        const h = HARMONY[degree as Degree];
        for (const shape of shapes) {
          const midi = shape.flatMap((f, s) => (f < 0 ? [] : [book.open[s]! + f]));
          for (const m of midi) expect([...h.tones, ...h.colour]).toContain(pc(m));
          // A suspended chord can stand on its fifth.
          expect(degree === "Vs" ? [h.bass, 2] : [h.bass]).toContain(pc(midi[0]!));
        }
      }
    });
    test(`${book.id}: four fingers can hold it, wherever the capo is`, () => {
      for (const shape of [...book.home, ...book.ask.map((a) => a.frets), ...book.grips.map((g) => g.frets)]) expect(fingers(shape)).toBeLessThanOrEqual(4);
      for (const shapes of Object.values(book.shapes)) {
        for (let capo = 0; capo <= 4; capo++) expect(shapes.filter((s) => playable(s, capo)).length).toBeGreaterThan(0);
      }
    });
  }
  test("no road starts by standing still", () => {
    for (const roads of Object.values(ROADS)) for (const road of roads) for (let i = 1; i < road.length; i++) expect(road[i]).not.toBe(road[i - 1]);
  });
});

describe("the rules", () => {
  test("every note is caused by text that landed, or by the end", async () => {
    for (const [r, s, seed] of every) {
      const t = await take(r, s, seed);
      const causes = new Set(t.heard.filter((e) => e.type !== "begin").map((e) => e.at));
      for (const g of t.notes) {
        expect(causes.has(g.cause)).toBe(true);
        expect(g.at).toBeGreaterThanOrEqual(g.cause - 1e-9);
        expect(g.at - g.cause).toBeLessThanOrEqual(0.7);
      }
    }
  });
  test("it sounds when it lands", async () => {
    for (const r of REPLIES) {
      for (const s of SITES) {
        const all = (await Promise.all(SEEDS.map((seed) => take(r, s, seed)))).flatMap(lags);
        expect(quantile(all, 0.5)).toBeLessThan(0.02);
        expect(quantile(all, 0.95)).toBeLessThan(0.12);
      }
    }
  });
  test("never a rush", async () => {
    for (const [r, s, seed] of every) expect(rush(await take(r, s, seed), 2)).toBeLessThanOrEqual(6.5);
  });
  test("fewer notes from the next room, and fewer late in the day", async () => {
    for (const r of ["essay", "list", "code"]) {
      const n = async (scene: Partial<Scene>): Promise<number> => mean(await Promise.all(SEEDS.map(async (x) => (await take(r, "claude", x, scene)).notes.length)));
      const here = await n({});
      expect(await n({ near: 0 })).toBeLessThan(here * 0.8);
      expect(await n({ tired: 1 })).toBeLessThan(here * 0.9);
    }
  });
  test("the same seed is the same piece, another seed is another", async () => {
    const line = async (seed: number): Promise<string> => JSON.stringify((await play("essay", "claude", seed)).notes);
    expect(await line(3)).toBe(await line(3));
    expect(new Set(await Promise.all([1, 2, 3, 4, 5, 6].map(line))).size).toBe(6);
  });
});

describe("the hands", () => {
  test("nothing a left hand couldn't do", async () => {
    for (const [r, s, seed] of every) expect(impossible(await take(r, s, seed))).toBe(0);
    // Rare enough to need looking for: an open string left ringing under a barre, once in six hundred.
    for (const r of REPLIES) {
      for (const s of SITES) {
        for (let seed = 1; seed <= 30; seed++) {
          const scene = seed % 3 === 0 ? { near: 0.2 } : seed % 3 === 1 ? {} : { tired: 1, hour: seed % 24 };
          expect([r, s, seed, impossible(await play(r, s, seed, scene))]).toEqual([r, s, seed, 0]);
        }
      }
    }
  });
  test("nor two of them, playing together", async () => {
    const a = events(await recording("essay", { site: "claude" }), 0.5, "a");
    const b = events(await recording("thinking", { site: "chatgpt" }), 1.7, "b");
    const all: ReplyEvent[] = [...a, ...b].sort((x, y) => x.at - y.at);
    for (let seed = 1; seed <= 20; seed++) {
      const composer = new Fingers(seed);
      const gestures = compose(composer, all, (e) => ({ ...AT_HAND, voices: 2, seat: e.stream === "a" ? 0 : 1, near: e.stream === "a" ? 1 : 0.5 }));
      const song = (composer as unknown as { song: Song }).song;
      for (const id of ["a", "b"]) {
        const own = notes(gestures).filter((n) => n.stream === id);
        expect([seed, id, impossible({ heard: all, gestures: own, notes: own, song })]).toEqual([seed, id, 0]);
      }
    }
  });
  test("one note at a time on a string", async () => {
    for (const [r, s, seed] of every) {
      const last = new Map<number, number>();
      for (const n of (await take(r, s, seed)).notes) {
        const string = n.hint!.string!;
        // Skin on a string isn't a note on it.
        if (n.hint!.how === HOW.hush || n.hint!.how === HOW.touch) continue;
        expect(n.at - (last.get(string) ?? -1)).toBeGreaterThan(0.03);
        last.set(string, n.at);
      }
    }
  });
});

test("the thumb never leaves two low strings a step apart ringing", async () => {
  let near = 0;
  for (const [r, s, seed] of every) {
    const ringing = new Map<number, number>();
    for (const n of (await take(r, s, seed)).notes) {
      if (n.hint!.how === HOW.hush || n.hint!.how === HOW.touch) continue;
      const string = n.hint!.string!;
      if (n.role === "bass" && n.midi < 57) {
        for (const [other, midi] of ringing) {
          if (other === string || midi === n.midi || Math.abs(midi - n.midi) > 2) continue;
          near++;
          expect((n.hint!.lift! >> other) & 1).toBe(1);
        }
      }
      for (let i = 0; i < 6; i++) if ((n.hint!.lift! >> i) & 1) ringing.delete(i);
      ringing.set(string, n.midi);
    }
  }
  expect(near).toBeGreaterThan(3);
});
test("a list's drone isn't a half step from its bass", async () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const t = await take("list", "claude", seed);
    const items = t.heard.filter((e) => e.type === "stroke" && e.place === "list").map((e) => e.at);
    let bass = 0;
    for (const n of t.notes.filter((x) => items.includes(x.cause))) {
      if (n.role === "bass") bass = n.midi;
      else if (n.role === "inner") expect([1, 11]).not.toContain((n.midi - bass + 24) % 12);
    }
  }
});

const degree = (song: Song, midi: number): number => song.pc(midi);

describe("what it means", () => {
  test("done comes home, a question doesn't", async () => {
    for (const seed of SEEDS) {
      for (const site of SITES) {
        for (const [reply, asked] of [["essay", false], ["question", true]] as const) {
          const t = await take(reply, site, seed);
          const end = t.heard[t.heard.length - 1]!.at;
          const last = t.notes.filter((n) => n.cause === end);
          const lowest = Math.min(...last.map((n) => n.midi));
          const top = last.filter((n) => n.role === "lead").pop()!;
          expect(last.length).toBeGreaterThan(3);
          if (asked) {
            expect(degree(t.song, lowest)).not.toBe(0);
            expect(degree(t.song, top.midi)).not.toBe(0);
            expect(t.notes.some((n) => n.hint!.how === HOW.bell && n.cause === end)).toBe(false);
          } else {
            expect(degree(t.song, lowest)).toBe(0);
            expect([0, 4]).toContain(degree(t.song, top.midi));
          }
        }
      }
    }
  });
  test("no sentence sounds finished before the reply is", async () => {
    let closed = 0;
    let all = 0;
    for (const seed of Array.from({ length: 12 }, (_, i) => i + 1)) {
      const t = await take("essay", "claude", seed);
      const end = t.heard[t.heard.length - 1]!.at;
      const stops = new Set(t.heard.filter((e) => e.type === "stroke" && e.stop === "sentence").map((e) => e.at));
      let bass = -1;
      for (const n of t.notes) {
        if (n.cause === end) break;
        if (n.role === "bass") bass = degree(t.song, n.midi);
        if (n.role === "lead" && stops.has(n.cause)) {
          all++;
          if (bass === 0 && degree(t.song, n.midi) === 0) closed++;
        }
      }
    }
    expect(closed / all).toBeLessThan(0.03);
  });
  test("stuck is silence, and it picks up on the chord it left", async () => {
    for (const seed of SEEDS) {
      const t = await take("thinking", "claude", seed);
      const gap = t.notes.findIndex((n, i) => i > 0 && n.at - t.notes[i - 1]!.at > 5);
      expect(gap).toBeGreaterThan(0);
      const back = t.notes.filter((n) => n.at >= t.notes[gap]!.at && n.at < t.notes[gap]!.at + 0.1);
      expect(back.some((n) => n.role === "bass")).toBe(true);
      expect(back.some((n) => n.role === "lead")).toBe(true);
    }
  });
  test("thinking is low and covered, and the answer opens on a roll", async () => {
    for (const seed of SEEDS) {
      const t = await take("thinking", "claude", seed);
      const strokes = t.heard.filter((e) => e.type === "stroke");
      const answer = strokes.find((e) => e.place !== "thinking")!.at;
      const before = t.notes.filter((n) => n.at < answer);
      const first = t.notes.filter((n) => n.cause === answer);
      expect(Math.max(...before.map((n) => n.midi))).toBeLessThan(60);
      expect(before.every((n) => n.hint!.cover === 1)).toBe(true);
      expect(first.length).toBeGreaterThanOrEqual(4);
      expect(first[first.length - 1]!.at - first[0]!.at).toBeGreaterThan(0.1);
    }
  });
  test("a list climbs", async () => {
    for (const seed of SEEDS) {
      const t = await take("list", "claude", seed);
      const items = t.heard.filter((e) => e.type === "stroke" && e.place === "list" && e.opens).map((e) => e.at);
      const basses = t.notes.filter((n) => n.role === "bass" && items.some((at) => Math.abs(n.cause - at) < 0.21) && n.hint!.how === HOW.pluck).map((n) => n.midi);
      const climbs = basses.slice(1).filter((m, i) => m > basses[i]!).length;
      expect(climbs).toBeGreaterThanOrEqual(3);
    }
  });
  test("code is palm-muted and says nothing high", async () => {
    for (const seed of SEEDS) {
      const t = await take("code", "chatgpt", seed);
      const inside = t.notes.filter((n) => n.hint!.how === HOW.palm);
      expect(inside.length).toBeGreaterThan(8);
      expect(inside.some((n) => n.role === "lead")).toBe(false);
      expect(quantile(inside.map((n) => n.midi), 0.9)).toBeLessThan(65);
    }
  });
  test("a hand on the strings stops them", async () => {
    const heard = events(await recording("essay", { site: "claude" }), 0.5).slice(0, 30);
    const at = heard[heard.length - 1]!.at + 0.1;
    const end: End = { type: "end", stream: "essay", at, how: "stopped", asked: false };
    const gs = compose(new Fingers(2), [...heard, end], () => AT_HAND);
    const after = gs.filter((g) => g.at >= at);
    expect(notes(after).every((n) => n.hint!.how === HOW.hush)).toBe(true);
    const damp = after.find((g) => g.type === "damp");
    expect(damp && damp.type === "damp" && damp.over).toBeLessThan(0.15);
  });
});

test("two replies are one duet: one tune, two chairs, one harmony", async () => {
  const a = events(await recording("essay", { site: "claude" }), 0.5, "a");
  const b = events(await recording("list", { site: "chatgpt" }), 1.7, "b");
  const all: ReplyEvent[] = [...a, ...b].sort((x, y) => x.at - y.at);
  const composer = new Fingers(5);
  const scene = (e: ReplyEvent): Scene => ({ ...AT_HAND, voices: 2, seat: e.stream === "a" ? 0 : 1, near: e.stream === "a" ? 1 : 0.3 });
  const gs = compose(composer, all, scene);
  const over = b[b.length - 1]!.at;
  const mine = notes(gs).filter((n) => n.stream === "a");
  const theirs = notes(gs).filter((n) => n.stream === "b" && n.cause < over);
  expect(theirs.length).toBeGreaterThan(5);
  expect(theirs.some((n) => n.role === "lead")).toBe(false);
  expect(Math.max(...mine.map((n) => n.pan))).toBeLessThan(Math.min(...theirs.map((n) => n.pan)));
  expect(new Set(notes(gs).map((n) => n.hint!.open! % 12)).size).toBeLessThanOrEqual(5);
});

test("when one guitar changes the chord, the other lets go of what would grind on it", async () => {
  const a = events(await recording("why", { site: "claude" }), 0.5, "a");
  const b = events(await recording("table", { site: "claude" }), 2.7, "b");
  const all: ReplyEvent[] = [...a, ...b].sort((x, y) => x.at - y.at);
  const gs = notes(compose(new Fingers(2), all, (e) => ({ ...AT_HAND, voices: 2, seat: e.stream === "a" ? 0 : 1 })));
  // One has just said its last chord, and the other goes somewhere else under it.
  const first = Math.min(a[a.length - 1]!.at, b[b.length - 1]!.at);
  expect(gs.filter((n) => n.hint!.chord && n.at > first).length).toBeGreaterThan(0);
  // Alone there's nobody to tell.
  expect(notes(compose(new Fingers(2), a, () => AT_HAND)).some((n) => n.hint!.chord)).toBe(false);

  const packs = await loadPacks(["nylon"]);
  const after = (chord: number): number => {
    const guitar = direction.build(48000, packs, 1);
    const pluck = (stream: string, at: number, string: number, midi: number, more: Record<string, number>, vel = 0.6): Note => ({
      type: "note", stream, at, midi, vel, hold: Infinity, role: "inner", pan: 0, near: vel > 0.1 ? 1 : 0, cause: at,
      hint: { string, fret: 2, open: midi - 2, how: HOW.pluck, from: 0, lift: 0, ...more },
    });
    const { l } = render(guitar, [pluck("a", 0, 3, 57, {}), pluck("b", 0.3, 5, 76, { chord }, 0)], { rate: 48000, from: 0, seconds: 1.4 });
    let sum = 0;
    for (let i = 48000 * 0.8; i < 48000 * 1.2; i++) sum += l[i]! ** 2;
    return 10 * Math.log10(sum + 1e-20);
  };
  // A3 against a chord with B flat in it and no A, and against one with an A.
  expect(after(1 << 10)).toBeLessThan(after((1 << 9) | (1 << 10)) - 10);
});

test("four replies at once are no busier than one, and all of them are heard", async () => {
  const near = [1, 0.55, 0.4, 0.25];
  const cast = [["essay", "claude", 0.5], ["question", "chatgpt", 2.2], ["list", "claude", 4], ["code", "frames", 5.1]] as const;
  const all = (await Promise.all(cast.map(async ([r, s, at], i) => events(await recording(r, { site: s }), at, "abcd"[i]!)))).flat().sort((x, y) => x.at - y.at);
  for (const seed of [1, 2, 3]) {
    const heard = notes(compose(new Fingers(seed), all, (e) => {
      const seat = "abcd".indexOf(e.stream);
      return { ...AT_HAND, voices: 4, seat, near: near[seat]! };
    }));
    // A strum, or two people landing together, is one thing to the ear.
    const hits: number[] = [];
    for (const n of heard) if (hits.length === 0 || n.at - hits[hits.length - 1]! > 0.06) hits.push(n.at);
    for (const t of hits) expect(hits.filter((x) => x >= t && x < t + 2).length / 2).toBeLessThanOrEqual(6.5);
    for (const id of "abcd") expect(heard.filter((n) => n.stream === id).length).toBeGreaterThan(5);
    // Nobody sings over the one with the tune.
    const tune = heard.filter((n) => n.stream === "a" && n.role === "lead");
    for (const n of heard.filter((x) => x.stream !== "a" && x.role === "inner" && x.cause < tune[tune.length - 1]!.at)) {
      const now = tune.filter((x) => x.at <= n.at + 0.01).pop();
      if (now) expect(n.midi).toBeLessThanOrEqual(Math.max(now.midi, ...tune.filter((x) => Math.abs(x.at - n.at) < 0.3).map((x) => x.midi)));
    }
  }
});

describe("the guitar", () => {
  const RATE = 48000;
  const packs = loadPacks(["nylon"]);
  const playing = async (reply: string, near = 1) => {
    const rec = await recording(reply, { site: "claude" });
    const gs = compose(new Fingers(1), events(rec, 0.1), () => ({ ...AT_HAND, near }));
    const guitar = direction.build(RATE, await packs, 1);
    const out = render(guitar, gs, { rate: RATE, from: 0, seconds: rec.end.at + 12 });
    return { guitar, out, end: rec.end.at };
  };
  const peak = (x: Float32Array, from = 0, to = x.length): number => {
    let top = 0;
    for (let i = from; i < to; i++) {
      if (!Number.isFinite(x[i]!)) return Infinity;
      top = Math.max(top, Math.abs(x[i]!));
    }
    return 20 * Math.log10(top + 1e-12);
  };

  test("plays a reply cleanly, under the limiter, and then stops", async () => {
    const { guitar, out } = await playing("question");
    expect(peak(out.l)).toBeLessThan(-9);
    expect(peak(out.l)).toBeGreaterThan(-24);
    expect(out.limited).toBe(0);
    expect(peak(out.l, out.l.length - RATE / 2)).toBeLessThan(-80);
    expect(guitar.silent).toBe(true);
  });
  test("is further away in the next room", async () => {
    const [here, there] = [await playing("question", 1), await playing("question", 0)];
    const power = (x: Float32Array): number => 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / x.length);
    const under = power(here.out.l) - power(there.out.l);
    expect(under).toBeGreaterThan(8);
    expect(under).toBeLessThan(14);
  });
  test("every way of touching a string makes a sound and an end of it", async () => {
    for (const how of Object.values(HOW)) {
      const guitar = direction.build(RATE, await packs, 1);
      const note: Note = {
        type: "note", stream: "a", at: 0.05, midi: 62 + (how === HOW.bell ? 12 : 0), vel: 0.5, hold: Infinity, role: "lead", pan: 0, near: 1, cause: 0.05,
        hint: { string: 4, fret: 3, open: 59, how, from: 60, lift: 0, up: 12, node: 12, mute: 0.6 },
      };
      const out = render(guitar, [note, { type: "damp", stream: "a", at: 0.8, over: 0.09, cause: 0.8 }], { rate: RATE, from: 0, seconds: 4 });
      expect(peak(out.l)).toBeGreaterThan(-60);
      expect(peak(out.l)).toBeLessThan(-9);
      expect(peak(out.l, RATE * 3.5)).toBeLessThan(-75);
    }
  });
  test("the recordings say where they're from, and fit", async () => {
    const pack = (await packs).get("nylon")!;
    let samples = 0;
    const strings = new Set<number>();
    for (const z of pack.zones) {
      samples += z.channels.reduce((a, c) => a + c.length, 0);
      if (z.kind === "note") strings.add(z.take);
    }
    expect((samples * 4 * (RATE / pack.rate)) / 1e6).toBeLessThan(40);
    expect([...strings].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    const card = await Bun.file(new URL("../assets/packs/nylon/pack.json", import.meta.url)).json();
    expect(card.licence.length).toBeGreaterThan(20);
    expect(card.url).toStartWith("https://");
  });
});
