import { describe, expect, test } from "bun:test";
import { AT_HAND, type Gesture, type Note, type ReplyEvent, type Scene } from "../src/core/types";
import { raga } from "../src/directions/raga";
import { BAJ, CHIKARI, JOR, TARAF } from "../src/directions/raga/composer";
import { RAGAS, goes, mod12, ragaAt, spell, tune, type Phrase } from "../src/directions/raga/ragas";
import { VOICING } from "../src/directions/raga/instrument";
import { PluckedString } from "../src/directions/raga/string";
import { compose, render } from "../src/stage/perform";
import { events, PACES, recording, stream, type Recording } from "../lab/streams";

const REPLIES = ["essay", "question", "list", "code", "thinking"];
const SITES = ["claude", "chatgpt", "frames"];
const HOURS = [5, 9, 12, 14, 16.5, 18, 20, 23];
/** Seconds of silence the harness puts before the first word. */
const LEAD_IN = 0.5;

const notesOf = (g: readonly Gesture[]): Note[] => g.filter((x): x is Note => x.type === "note");
const leads = (n: readonly Note[]): Note[] => n.filter((x) => x.role === "lead");
const pitch = (n: Note): number => n.hint!.p!;

function play(ev: readonly ReplyEvent[], seed = 1, scene: Partial<Scene> = {}): Gesture[] {
  return compose(raga.compose(seed), ev, () => ({ ...AT_HAND, ...scene }));
}

/** Everything, everywhere, at every hour. Composing is cheap. */
interface Take { id: string; site: string; hour: number; seed: number; rec: Recording; ev: ReplyEvent[]; g: Gesture[]; n: Note[] }
const takes: Take[] = [];
for (const id of REPLIES) {
  for (const site of SITES) {
    for (const [i, hour] of HOURS.entries()) {
      const seed = i + 1;
      const rec = await recording(id, { site, seed: seed * 11 });
      const ev = events(rec, LEAD_IN, id, seed * 17);
      const g = play(ev, seed, { hour });
      takes.push({ id, site, hour, seed, rec, ev, g, n: notesOf(g) });
    }
  }
}
const where = (t: Take): string => `${t.id}/${t.site} at ${t.hour}, seed ${t.seed}`;

/** Where the line has got to by the time the next stroke comes. */
function sung(line: readonly Note[]): { at: number; p: number; from: number; kan: number }[] {
  const out: { at: number; p: number; from: number; kan: number }[] = [];
  let here = NaN;
  line.forEach((n, i) => {
    const r = RAGAS[n.hint!.raga!]!;
    const steps = [pitch(n)];
    const until = (line[i + 1]?.at ?? Infinity) - n.at;
    for (let k = 0; n.hint![`to${k}`] !== undefined; k++) {
      if (n.hint![`at${k}`]! + n.hint![`for${k}`]! > until + 0.04) break;
      const cents = n.midi - n.hint!.sa! + n.hint![`to${k}`]!;
      for (let p = -26; p < 31; p++) if (Math.abs(tune(r, p) - cents) < 1e-6) steps.push(p);
    }
    const f = n.hint!.from;
    let kan = NaN;
    if (f !== undefined && n.hint!.glide! < 0.05) for (let p = -26; p < 31; p++) if (Math.abs(tune(r, p) - (n.midi - n.hint!.sa! + f)) < 1e-6) kan = p;
    for (const [k, p] of steps.entries()) {
      out.push({ at: n.at, p, from: here, kan: k === 0 ? kan : NaN });
      here = p;
    }
  });
  return out;
}

describe("the ragas", () => {
  test("every phrase in the book is one its raga allows", () => {
    for (const r of RAGAS) {
      for (const book of [r.mukhra, r.mid, r.high, r.low, r.rise, r.home] as readonly (readonly Phrase[])[]) {
        for (const p of book) {
          const name = `${r.id}: ${p.map((x) => spell(x.p)).join(" ")}`;
          for (let i = 1; i < p.length; i++) expect(goes(r, p[i - 1]!.p, p[i]!.p), name).toBe(true);
          for (const [i, x] of p.entries()) {
            if (x.kan === x.kan) expect(goes(r, x.kan, x.p), name).toBe(true);
            if (x.pulled) expect(Math.abs(x.p - (p[i - 1]?.p ?? x.p)), `${name}: too far to pull`).toBeLessThanOrEqual(5);
          }
        }
      }
      for (const p of r.home) expect(mod12(p[p.length - 1]!.p)).toBe(0);
      for (const p of r.rise) expect(mod12(p[p.length - 1]!.p)).toBe(r.door);
      expect(r.rests).not.toContain(0);
    }
  });

  test("the vocabulary keeps the well-known rules", () => {
    const by = (id: string) => RAGAS.find((r) => r.id === id)!;
    expect(goes(by("bhimpalasi"), 0, 2) && goes(by("bhimpalasi"), 2, 3)).toBe(false); // no S R g going up
    expect(goes(by("bhimpalasi"), 7, 9)).toBe(false); // no P D
    expect(goes(by("yaman"), 0, 4)).toBe(false); // Sa is stepped round
    expect(goes(by("yaman"), 7, 11)).toBe(false); // and Pa
    expect(goes(by("yaman"), -1, 2)).toBe(true); // N, R G is how it starts
    expect(goes(by("alhaiya bilaval"), 10, 12)).toBe(false); // the flat seventh only falls
    expect(by("malkauns").upTo.has(7) || by("malkauns").downTo.has(2)).toBe(false);
    expect(by("brindabani sarang").upTo.has(4) || by("brindabani sarang").downTo.has(3)).toBe(false);
  });

  test("the day is covered, in order, with no gaps", () => {
    const day = Array.from({ length: 96 }, (_, i) => ragaAt(4 + i / 4));
    expect(day[0]).toBe(0);
    for (let i = 1; i < day.length; i++) expect([0, 1]).toContain(day[i]! - day[i - 1]!);
    expect(new Set(day).size).toBe(RAGAS.length);
    expect(RAGAS[ragaAt(10)]!.id).not.toBe(RAGAS[ragaAt(16)]!.id);
  });

  test("it is tuned just: Pa a pure fifth, thirds and sevenths pure over their roots", () => {
    for (const r of RAGAS) {
      if (r.upTo.has(7)) expect(r.tuning[7]).toBeCloseTo(701.955, 2);
      if (r.downTo.has(4)) expect(r.tuning[4]).toBeCloseTo(386.314, 2);
      if (r.downTo.has(3)) expect(r.tuning[3]).toBeCloseTo(315.641, 2);
      if (r.upTo.has(11)) expect(r.tuning[11]).toBeCloseTo(1088.269, 2);
    }
  });
});

describe("the notes", () => {
  test("nothing is caused by a clock: every note has a stroke or an ending behind it, and never comes before it", () => {
    for (const t of takes) {
      const times = new Set(t.ev.filter((e) => e.type !== "begin").map((e) => e.at));
      for (const n of t.n) {
        expect(times.has(n.cause), where(t)).toBe(true);
        expect(n.at).toBeGreaterThanOrEqual(n.cause - 1e-9);
        expect(n.at - n.cause, `${where(t)} at ${n.at}`).toBeLessThanOrEqual(0.62);
      }
    }
  });

  test("a stroke sounds when its text lands", () => {
    const lags: number[] = [];
    for (const t of takes) {
      // The first note of each gesture. The rest of a strum or a cadence may follow.
      const first = new Map<number, number>();
      for (const n of t.n) first.set(n.cause, Math.min(first.get(n.cause) ?? Infinity, n.at));
      for (const [cause, at] of first) lags.push(at - cause);
    }
    lags.sort((a, b) => a - b);
    expect(lags[lags.length >> 1]!).toBeLessThan(0.02);
    expect(lags[Math.floor(lags.length * 0.95)]!).toBeLessThan(0.12);
    // Not one of them, in fact. The tick is what's left over.
    expect(lags[lags.length - 1]!).toBeLessThan(0.125);
  });

  test("never more than about six onsets a second for longer than a second", () => {
    for (const t of takes) {
      const on: number[] = [];
      for (const n of t.n) if (on.length === 0 || n.at - on[on.length - 1]! > 0.06) on.push(n.at);
      for (const [i, a] of on.entries()) {
        let k = i;
        while (k < on.length && on[k]! < a + 2) k++;
        expect((k - i) / 2, `${where(t)} from ${a.toFixed(1)}s`).toBeLessThanOrEqual(7);
      }
    }
  });

  test("no note outside the raga, not even in passing", () => {
    for (const t of takes) {
      const r = RAGAS[ragaAt(t.hour)]!;
      for (const n of t.n) {
        expect(n.hint!.raga).toBe(ragaAt(t.hour));
        const pc = mod12(pitch(n));
        expect(r.upTo.has(pc) || r.downTo.has(pc), `${where(t)}: ${spell(pitch(n))}`).toBe(true);
        expect(n.midi).toBeCloseTo(n.hint!.sa! + tune(r, pitch(n)), 9);
      }
    }
  });

  test("the line moves the way its raga moves", () => {
    let steps = 0;
    let wrong = 0;
    for (const t of takes) {
      if (t.id === "code") continue;
      const r = RAGAS[ragaAt(t.hour)]!;
      let last = -Infinity;
      for (const s of sung(leads(t.n))) {
        // After a breath a phrase may start wherever it likes.
        if (s.from === s.from && s.at - last < 0.45) {
          steps++;
          const ok = s.kan === s.kan ? goes(r, s.kan, s.p) : goes(r, s.from, s.p);
          if (!ok) wrong++;
        }
        last = s.at;
      }
    }
    expect(steps).toBeGreaterThan(1000);
    expect(wrong / steps).toBeLessThan(0.01);
  });

  test("done comes home to Sa; a full stop on the way there doesn't", () => {
    for (const t of takes) {
      const end = t.ev[t.ev.length - 1]!;
      if (end.type !== "end" || end.asked) continue;
      const line = leads(t.n);
      const last = line[line.length - 1]!;
      expect(last.cause, where(t)).toBe(end.at);
      expect(mod12(pitch(last)), where(t)).toBe(0);
      expect(t.n.some((n) => n.role === "bass" && n.cause === end.at && mod12(pitch(n)) === 0)).toBe(true);
      const damp = t.g.find((g) => g.type === "damp")!;
      expect(damp.at - end.at).toBeGreaterThan(2);
      // What was being said just before isn't already home.
      const sentences = t.ev.filter((e) => e.type === "stroke" && e.stop === "sentence" && e.place === "prose").map((e) => e.at);
      const rests = line.filter((n) => sentences.includes(n.cause) && !n.hint!.pull && !n.hint!.mute);
      const home = rests.filter((n) => mod12(pitch(n)) === 0).length;
      expect(home / Math.max(1, rests.length), where(t)).toBeLessThan(0.34);
    }
  });

  test("a question touches Sa and is left on the note below it, and nobody plays Sa under it", () => {
    let seen = 0;
    for (const t of takes) {
      const end = t.ev[t.ev.length - 1]!;
      if (end.type !== "end" || !end.asked) continue;
      seen++;
      const r = RAGAS[ragaAt(t.hour)]!;
      const last = t.n.filter((n) => n.cause === end.at);
      const door = last.find((n) => n.role === "lead")!;
      expect(mod12(pitch(door)), where(t)).toBe(r.door);
      expect(door.hint!.to0!).toBeCloseTo(tune(r, pitch(door) + (12 - r.door)) - tune(r, pitch(door)), 9);
      expect(door.hint!.to1!).toBe(0);
      for (const n of last) expect(mod12(pitch(n))).not.toBe(0);
    }
    expect(seen).toBeGreaterThan(20);
  });

  test("once it reads like a question the line climbs to the door, and never ends lower than it was", () => {
    let seen = 0;
    for (const t of takes) {
      if (t.id !== "question") continue;
      const asked = t.ev.filter((e) => e.type === "stroke" && e.stop === "question").at(-1);
      if (!asked) continue;
      const line = sung(leads(t.n));
      const door = line.filter((x) => x.at >= asked.at).at(0);
      const before = line.filter((x) => x.at < asked.at).at(-1);
      if (!door || !before || before.p >= 12) continue;
      seen++;
      expect(mod12(door.p), where(t)).toBe(RAGAS[ragaAt(t.hour)]!.door);
      expect(door.p, where(t)).toBeGreaterThanOrEqual(before.p);
    }
    expect(seen).toBeGreaterThan(15);
  });

  test("a slide starts on a note of the raga, arrives on one, and stays", () => {
    let slides = 0;
    for (const t of takes) {
      const r = RAGAS[ragaAt(t.hour)]!;
      const places = Array.from({ length: 70 }, (_, i) => i - 30).filter((p) => r.upTo.has(mod12(p)) || r.downTo.has(mod12(p))).map((p) => tune(r, p));
      for (const n of t.n) for (const k of ["from", "to0", "to1", "to2"]) {
        const by = n.hint![k];
        if (by === undefined) continue;
        slides++;
        const to = n.midi - n.hint!.sa! + by;
        expect(Math.min(...places.map((p) => Math.abs(p - to))), `${where(t)}: ${k} at ${n.at}`).toBeLessThan(1e-6);
      }
    }
    expect(slides).toBeGreaterThan(500);
  });

  test("one tab asking while the next comes home: not a half step apart", () => {
    const say = (stream: string, at: number, i: number): ReplyEvent => ({
      type: "stroke", stream, at, chars: 28, words: 5, lines: 0, place: "prose", level: 0, ordinal: 0, opens: i === 0, begins: i % 6 === 0,
      stop: i % 6 === 5 ? "sentence" : "word", past: 0, indent: 0, asking: false, sentence: Math.floor(i / 6), block: 0, sofar: (i % 6) * 28, total: i * 28, grain: (at * 7.31) % 1,
    });
    for (const hour of HOURS) for (let seed = 1; seed <= 6; seed++) {
      const ev: ReplyEvent[] = [{ type: "begin", stream: "a", at: 0, from: "", seed }, { type: "begin", stream: "b", at: 0, from: "", seed: seed + 50 }];
      for (let i = 0; i < 24; i++) ev.push(say("a", 0.2 + i * 0.25, i), say("b", 0.3 + i * 0.25, i));
      ev.push({ type: "end", stream: "a", at: 6.3, how: "done", asked: false }, { type: "end", stream: "b", at: 6.6, how: "done", asked: true });
      const g = notesOf(compose(raga.compose(seed), ev, (e) => ({ ...AT_HAND, hour, voices: 2, seat: e.stream === "a" ? 0 : 1, near: e.stream === "a" ? 1 : 0.5 })));
      const home = leads(g).filter((n) => n.stream === "a").at(-1)!;
      const ask = leads(g).filter((n) => n.stream === "b").at(-1)!;
      expect(mod12(pitch(home))).toBe(0);
      expect([1, 11], `at ${hour}, seed ${seed}`).not.toContain(mod12(pitch(ask) - pitch(home)));
    }
  });

  test("a stall adds nothing", () => {
    for (const t of takes) {
      if (t.id !== "thinking") continue;
      const strokes = t.ev.filter((e) => e.type === "stroke");
      for (let i = 1; i < strokes.length; i++) {
        const a = strokes[i - 1]!.at;
        const b = strokes[i]!.at;
        if (b - a < 5) continue;
        expect(t.n.filter((n) => n.at > a + 0.62 && n.at < b), where(t)).toEqual([]);
      }
    }
  });

  test("each item of a list says the same thing a step further along", () => {
    for (const t of takes) {
      if (t.id !== "list") continue;
      const opens = [...new Set(t.ev.filter((e) => e.type === "stroke" && e.place === "list" && e.opens).map((e) => e.at))];
      const firsts = opens.map((at) => leads(t.n).findLast((n) => n.cause === at && n.hint!.to1 !== undefined)).filter((n) => n !== undefined);
      // Two items that land together are one figure.
      expect(firsts.length, where(t)).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < firsts.length; i++) expect(pitch(firsts[i]!), where(t)).toBeGreaterThan(pitch(firsts[i - 1]!));
    }
  });

  test("code is dry and narrow", () => {
    for (const t of takes) {
      if (t.id !== "code") continue;
      const code = new Set(t.ev.filter((e) => e.type === "stroke" && e.place === "code").map((e) => e.at));
      const prose = new Set(t.ev.filter((e) => e.type === "stroke" && e.place !== "code").map((e) => e.at));
      const n = t.n.filter((x) => code.has(x.cause) && !prose.has(x.cause));
      expect(n.length).toBeGreaterThan(5);
      expect(n.every((x) => x.hint!.mute! > 0.5), where(t)).toBe(true);
      const p = leads(n).map(pitch);
      expect(Math.max(...p) - Math.min(...p)).toBeLessThanOrEqual(9);
    }
  });

  test("same seed, same notes; another seed, another piece", async () => {
    const ev = events(await recording("essay"), LEAD_IN);
    const a = play(ev, 5);
    expect(play(ev, 5)).toEqual(a);
    const tune = (g: Gesture[]): string => leads(notesOf(g)).map((n) => spell(pitch(n))).join(" ");
    expect(tune(play(ev, 6))).not.toBe(tune(a));
    expect(tune(play(ev, 5, { hour: 16.5 }))).not.toBe(tune(a));
  });
});

/** The essay again and again, for as long as it takes. */
async function long(times: number): Promise<ReplyEvent[]> {
  const text = (await Bun.file(`${import.meta.dir}/../lab/replies/essay.md`).text()).split("---\n").slice(2).join("---\n");
  const { pieces, last } = stream(Array(times).fill(text).join("\n\n"), PACES.claude!, 9);
  return events({ id: "long", title: "", site: "claude", pieces, end: { at: last + 0.25, how: "done" } }, LEAD_IN, "long");
}

describe("all day", () => {
  test("a conversation keeps its Sa and its opening, and never plays the same reply twice", async () => {
    for (const hour of HOURS) {
      const ev: ReplyEvent[] = [];
      let t = 0.5;
      for (let i = 0; i < 10; i++) {
        const e = events(await recording("question"), t, "a", 77);
        ev.push(...e);
        t = e[e.length - 1]!.at + 8;
      }
      const starts = ev.filter((e) => e.type === "begin").map((e) => e.at);
      const n = notesOf(play(ev, 3, { hour }));
      const said = starts.map((a, i) => leads(n).filter((x) => x.at >= a && x.at < (starts[i + 1] ?? Infinity)));
      expect(new Set(n.map((x) => x.hint!.sa)).size).toBe(1);
      expect(new Set(said.map((l) => l.map((x) => `${pitch(x)}:${x.hint!.from ?? ""}:${x.hint!.to0 ?? ""}`).join(" "))).size, `at ${hour}`).toBe(10);
      // And over ten replies it has said more than one thing first.
      expect(new Set(said.map((l) => pitch(l[0]!))).size).toBeGreaterThan(1);
    }
  }, 30_000);

  test("a long reply thins out, and so do the next room and the end of the day", async () => {
    const ev = await long(8);
    const strokes = (g: Gesture[], a: number, b: number): number => leads(notesOf(g)).filter((n) => n.at >= a && n.at < b && !n.hint!.pull).length / (b - a);
    const g = play(ev);
    const end = ev[ev.length - 1]!.at;
    expect(strokes(g, end - 20, end)).toBeLessThan(strokes(g, 1, 11) * 0.6);
    expect(strokes(play(ev, 1, { near: 0 }), 1, 30)).toBeLessThan(strokes(g, 1, 30) * 0.8);
    expect(strokes(play(ev, 1, { tired: 1 }), 1, 30)).toBeLessThan(strokes(g, 1, 30) * 0.85);
  });

  test("bar nine is not bar one: no eight notes in a row come back", async () => {
    const line = leads(notesOf(play(await long(8)))).map((n) => spell(pitch(n)));
    const seen = new Map<string, number>();
    for (let i = 0; i + 8 <= line.length; i++) {
      const k = line.slice(i, i + 8).join(" ");
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    expect(Math.max(...seen.values())).toBeLessThanOrEqual(2);
  });

  test("two replies at once are one ensemble: one Sa, one raga, two registers, two chairs", async () => {
    const a = events(await recording("essay"), 0.5, "a", 3);
    const b = events(await recording("essay", { seed: 4 }), 1.3, "b", 99);
    const both = [...a, ...b].sort((x, y) => x.at - y.at);
    const g = compose(raga.compose(2), both, (e) => ({ ...AT_HAND, voices: 2, seat: e.stream === "a" ? 0 : 1, near: e.stream === "a" ? 1 : 0.4 }));
    const n = notesOf(g);
    expect(new Set(n.map((x) => x.hint!.sa)).size).toBe(1);
    expect(new Set(n.map((x) => x.hint!.raga)).size).toBe(1);
    const mean = (x: number[]): number => x.reduce((p, q) => p + q, 0) / x.length;
    const la = leads(n.filter((x) => x.stream === "a"));
    const lb = leads(n.filter((x) => x.stream === "b"));
    expect(mean(la.map((x) => x.midi)) - mean(lb.map((x) => x.midi))).toBeGreaterThan(5);
    expect(Math.abs(mean(la.map((x) => x.pan)) - mean(lb.map((x) => x.pan)))).toBeGreaterThan(0.2);
    expect(lb.length).toBeLessThan(la.length);
  });

  test("nothing is hard to one side", () => {
    for (const t of takes) for (const n of t.n) expect(Math.abs(n.pan)).toBeLessThan(0.6);
  });
});

describe("the string", () => {
  const ring = (rate: number, freq: number, size: number, seconds: number, shut = VOICING.shut): Float32Array => {
    const s = new PluckedString(rate);
    s.shape(VOICING.glow, VOICING.glow * shut, VOICING.over);
    s.tune(freq, true);
    s.ring(6.5, 2.6, freq, true);
    s.pluck(size, 0.18, 1800, 0.2, freq);
    const out = new Float32Array(Math.floor(rate * seconds));
    for (let i = 0; i < out.length; i += 64) s.render(out.subarray(i, Math.min(out.length, i + 64)), Math.min(64, out.length - i));
    return out;
  };
  /** Frequency from how far the phase turns between two windows. */
  const heard = (x: Float32Array, rate: number, t: number, guess: number): number => {
    const phase = (at: number): number => {
      let re = 0;
      let im = 0;
      for (let i = 0; i < 6000; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 6000);
        re += x[at + i]! * w * Math.cos((2 * Math.PI * guess * (at + i)) / rate);
        im -= x[at + i]! * w * Math.sin((2 * Math.PI * guess * (at + i)) / rate);
      }
      return Math.atan2(im, re);
    };
    const hop = 2400;
    let d = phase(Math.floor(t * rate) + hop) - phase(Math.floor(t * rate));
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    return guess + (d * rate) / (2 * Math.PI * hop);
  };

  test("is in tune to a cent, at either sample rate", () => {
    for (const rate of [44100, 48000]) {
      for (const f of [73.4, 155.6, 311.1, 622.3]) {
        const cents = 1200 * Math.log2(heard(ring(rate, f, 0.2, 1.2), rate, 0.7, f) / f);
        expect(Math.abs(cents), `${f} Hz at ${rate}`).toBeLessThan(1);
      }
    }
  });

  test("buzzes when it's struck and stops while it's still ringing", () => {
    /** How much of a stretch is above 2 kHz, dB. */
    const top = (x: Float32Array, a: number, b: number): number => {
      let [lo, one, two, hi, all] = [0, 0, 0, 0, 0];
      const k = 1 - Math.exp((-2 * Math.PI * 2000) / 48000);
      for (let i = 0; i < b * 48000; i++) {
        one += (x[i]! - one) * k;
        two += (x[i]! - one - two) * k;
        lo = x[i]! - one - two;
        if (i >= a * 48000) (hi += lo * lo, (all += x[i]! ** 2));
      }
      return 10 * Math.log10(hi / all);
    };
    const closing = ring(48000, 155.6, 0.35, 1.2);
    const open = ring(48000, 155.6, 0.35, 1.2, 1);
    expect(Math.abs(top(closing, 0, 0.06) - top(open, 0, 0.06))).toBeLessThan(4);
    expect(top(open, 0.4, 1.2) - top(closing, 0.4, 1.2)).toBeGreaterThan(5);
  });

  test("only ever loses energy, however hard it's struck", () => {
    for (const size of [0.05, 1, 20]) {
      const x = ring(48000, 155.6, size, 3);
      const e = (a: number, b: number): number => {
        let s = 0;
        for (let i = Math.floor(a * 48000); i < b * 48000; i++) s += x[i]! ** 2;
        return s / (b - a);
      };
      let last = Infinity;
      for (let t = 0; t < 2.75; t += 0.25) {
        const now = e(t, t + 0.25);
        expect(now).toBeLessThan(last * 1.02);
        last = now;
      }
    }
  });
});

describe("the instrument", () => {
  test("stopping is a hand on the strings, and then it's silent", async () => {
    const rec = await recording("question");
    const ev = events({ ...rec, pieces: rec.pieces.slice(0, 6), end: { at: 1.6, how: "stopped" } }, 0.1);
    const g = play(ev);
    const out = render(raga.build(48000, new Map(), 1), g, { rate: 48000, from: 0, seconds: 2.6 });
    const level = (a: number, b: number): number => {
      let s = 0;
      for (let i = Math.floor(a * 48000); i < b * 48000; i++) s += out.l[i]! ** 2;
      return 10 * Math.log10(s / ((b - a) * 48000) + 1e-20);
    };
    expect(level(2.3, 2.6)).toBeLessThan(level(1.4, 1.7) - 25);
  });

  test("blocks of any size give the same samples", async () => {
    const g = play(events(await recording("question"), 0.1)).filter((x) => x.at < 0.5);
    const run = (n: number): Float32Array => {
      const it = raga.build(48000, new Map(), 1);
      for (const x of g) it.play(x);
      const l = new Float32Array(24000);
      const r = new Float32Array(24000);
      for (let i = 0; i < l.length; i += n) it.render(l.subarray(i, i + n), r.subarray(i, i + n), Math.min(n, l.length - i));
      return l;
    };
    const a = run(128);
    const b = run(441);
    let off = 0;
    for (let i = 0; i < a.length; i++) off = Math.max(off, Math.abs(a[i]! - b[i]!));
    expect(off).toBeLessThan(1e-9);
  });

  test("uses the strings it says it does", () => {
    const used = new Set(takes.flatMap((t) => t.n.map((n) => Math.min(TARAF, n.hint!.string!))));
    for (const s of [BAJ, JOR, CHIKARI, TARAF]) expect(used.has(s)).toBe(true);
  });
});
