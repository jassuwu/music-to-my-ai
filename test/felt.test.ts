import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { measure } from "../lab/felt/tune";
import { events, recording } from "../lab/streams";
import { AT_HAND, type Damp, type Gesture, type Note, type Pack, type ReplyEvent, type Scene, type Stroke, type Zone } from "../src/core/types";
import { FeltComposer } from "../src/directions/felt/compose";
import { Piano } from "../src/directions/felt/piano";
import { CHORDS, ground, Key, voice } from "../src/directions/felt/theory";
import { compose } from "../src/stage/perform";

const REPLIES = ["essay", "question", "list", "code", "thinking"];
const SITES = ["claude", "chatgpt", "frames", "instant"];
// Wall time on a shared machine says nothing; don't fail for it.
setDefaultTimeout(120_000);
const isNote = (g: Gesture): g is Note => g.type === "note";
const pc = (n: number): number => ((Math.round(n) % 12) + 12) % 12;

async function heard(id: string, site: string, seed = 1): Promise<ReplyEvent[]> {
  return events(await recording(id, { site, seed: seed * 7 }), 0.5, id, seed);
}
function play(ev: readonly ReplyEvent[], seed = 1, scene: Partial<Scene> = {}): { g: Gesture[]; n: Note[]; trace: [number, string][] } {
  const c = new FeltComposer(seed);
  const trace: [number, string][] = [];
  c.trace = (at, what) => trace.push([at, what]);
  const g = compose(c, ev, () => ({ ...AT_HAND, ...scene }), 9);
  return { g, n: g.filter(isNote), trace };
}
/** Every reply at every pace, composed once and looked at by several tests. */
interface Take { id: string; site: string; seed: number; ev: ReplyEvent[]; g: Gesture[]; n: Note[]; trace: [number, string][] }
const takes: Take[] = [];
beforeAll(async () => {
  for (const id of REPLIES) for (const site of SITES) for (let seed = 1; seed <= 5; seed++) {
    const ev = await heard(id, site, seed);
    takes.push({ id, site, seed, ev, ...play(ev, seed) });
  }
});
const say = (at: number, over: Partial<Stroke> = {}): Stroke => ({
  type: "stroke", stream: "a", at, chars: 28, words: 5, lines: 0, place: "prose", level: 0, ordinal: 0, opens: false, begins: false,
  stop: "word", past: 0, indent: 0, asking: false, sentence: 0, block: 0, sofar: 0, total: Math.round(at * 150), grain: (at * 7.31) % 1, ...over,
});
const begin = (at: number, stream = "a", seed = 3): ReplyEvent => ({ type: "begin", stream, at, from: "", seed });
const end = (at: number, how: "done" | "stopped" | "lost" = "done", asked = false, stream = "a"): ReplyEvent => ({ type: "end", stream, at, how, asked });

describe("the one rule", () => {
  test("every note is caused by text that landed, or by the end, and never comes before it", () => {
    for (const { ev, g } of takes) {
      const times = new Set(ev.map((e) => e.at));
      expect(g.filter((x) => !times.has(x.cause) || x.at < x.cause - 1e-9)).toEqual([]);
    }
  });
  test("silence stays silent: nothing starts because time passed", () => {
    const c = new FeltComposer(4);
    c.hear(begin(0), AT_HAND);
    for (let t = 0.1; t < 3; t += 0.21) c.hear(say(t, { opens: t < 0.2, begins: t < 0.2 }), AT_HAND);
    for (let t = 3; t < 4; t += 0.01) c.tick(t);
    let late = 0;
    for (let t = 4; t < 60; t += 0.01) late += c.tick(t).length;
    expect(late).toBe(0);
  });
});

describe("time", () => {
  test("notes come as their text lands", () => {
    const lag: number[] = [];
    for (const { n } of takes) {
      const first = new Map<number, number>();
      for (const x of n) if (!first.has(x.cause)) first.set(x.cause, x.at - x.cause);
      lag.push(...first.values());
    }
    lag.sort((a, b) => a - b);
    expect(lag[lag.length >> 1]!).toBeLessThan(0.02);
    expect(lag[Math.floor(lag.length * 0.95)]!).toBeLessThan(0.12);
  });
  test("on time from next door and at the end of a long day too", async () => {
    for (const site of ["claude", "chatgpt", "frames"]) {
      const { n } = play(await heard("essay", site), 3, { near: 0, tired: 1 });
      const first = new Map<number, number>();
      for (const x of n) if (!first.has(x.cause)) first.set(x.cause, x.at - x.cause);
      expect(Math.max(...first.values())).toBeLessThan(0.12);
    }
  });
  test("the rest of a gesture isn't far behind its first note", () => {
    // At "instant" several blocks land at once and share a time, not a gesture.
    for (const { n } of takes.filter((t) => t.site !== "instant")) {
      const by = new Map<number, number[]>();
      for (const x of n) by.set(x.cause, [...(by.get(x.cause) ?? []), x.at]);
      // Coming home at the end can take its time. Nothing is waiting behind it.
      const last = Math.max(...by.keys());
      for (const [cause, at] of by) expect(Math.max(...at) - Math.min(...at)).toBeLessThan(cause === last ? 1.2 : 0.66);
    }
  });
  test("never more than about six gestures in a second", () => {
    for (const { n } of takes) {
      const on = [...new Set(n.map((x) => x.cause))].sort((a, b) => a - b);
      for (let i = 7; i < on.length; i++) expect(on[i]! - on[i - 7]!).toBeGreaterThan(1);
    }
  });
  test("a long reply thins out, and so do being far away and being tired", () => {
    const ev: ReplyEvent[] = [begin(0)];
    for (let i = 0; i < 1500; i++) ev.push(say(0.1 + i * 0.2, { opens: i === 0, begins: i % 6 === 0, stop: i % 6 === 5 ? "sentence" : "word", total: i * 30 }));
    ev.push(end(301));
    const rate = (n: Note[], a: number, b: number): number => new Set(n.filter((x) => x.at >= a && x.at < b).map((x) => x.cause)).size / (b - a);
    const near = play(ev).n;
    expect(rate(near, 240, 300)).toBeLessThan(rate(near, 0, 30) * 0.8);
    expect(rate(play(ev, 1, { near: 0 }).n, 0, 60)).toBeLessThan(rate(near, 0, 60) * 0.75);
    expect(rate(play(ev, 1, { tired: 1 }).n, 0, 60)).toBeLessThan(rate(near, 0, 60) * 0.85);
  });
});

describe("the same, and not the same", () => {
  test("same seed, same notes. another seed, another piece", async () => {
    const ev = await heard("essay", "claude");
    expect(play(ev, 5).g).toEqual(play(ev, 5).g);
    const tune = (seed: number): string => play(ev, seed).n.filter((x) => x.role === "lead").map((x) => pc(x.midi)).join();
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(tune)).size).toBe(8);
  });
});

describe("the tune", () => {
  test("comes back later in the reply, more than another reply's would, and gets somewhere when the sentence does", async () => {
    const m = await measure("felt", 6);
    expect(m["  their opening comes back %"]!).toBeGreaterThan(50);
    expect(m["  times a reply"]!).toBeGreaterThan(m["  times a reply, somebody else's"]! * 2);
    expect(m["  came to rest somewhere %"]!).toBeGreaterThan(80);
    expect(m["moves by step %"]!).toBeGreaterThan(40);
    expect(m["leaps over a fourth %"]!).toBeLessThan(14);
  });
  test("a chair that has only kept company can take it over", () => {
    const c = new FeltComposer(2);
    const away = { ...AT_HAND, near: 0.2, voices: 2, seat: 1 };
    c.hear(begin(0), AT_HAND);
    c.hear(begin(0, "b"), away);
    for (let i = 0; i < 12; i++) {
      c.hear(say(0.2 + i * 0.3, { opens: i === 0, begins: i === 0 }), AT_HAND);
      c.hear(say(0.35 + i * 0.3, { stream: "b", opens: i === 0, begins: i === 0 }), away);
    }
    c.hear(end(4), AT_HAND);
    const n: Note[] = [];
    for (let i = 0; i < 40; i++) n.push(...c.hear(say(4.2 + i * 0.3, { stream: "b" }), AT_HAND).filter(isNote));
    const tune = n.filter((x) => x.role === "lead");
    expect(tune.length).toBeGreaterThan(3);
    expect(n.every((x) => x.midi > 20 && x.midi < 100)).toBe(true);
  });
});

describe("what it says", () => {
  test("done comes home: the tonic with its root in the bass", () => {
    for (const { ev, n } of takes.filter((t) => t.id !== "question")) {
      const at = ev[ev.length - 1]!.at;
      const last = n.filter((x) => x.cause === at);
      const bass = last.filter((x) => x.role === "bass").pop()!;
      const top = last.filter((x) => x.role === "lead").pop()!;
      expect(last.length).toBeGreaterThan(3);
      expect(bass.midi).toBeLessThan(43);
      // The tune ends on do or mi.
      expect([0, 4]).toContain(pc(top.midi - bass.midi));
    }
  });
  test("the tune never leaves both ends of a half step ringing, least of all at the end", () => {
    let half = 0;
    // All at once, two rolls can cross; every other pace keeps the tune in order.
    for (const { n } of takes.filter((t) => t.site !== "instant")) {
      const tune = n.filter((x) => x.role === "lead");
      tune.forEach((x, i) => {
        const before = tune[i - 1];
        if (!before || Math.abs(x.midi - before.midi) !== 1) return;
        half++;
        expect(x.hint?.off).toBe(before.midi);
      });
    }
    expect(half).toBeGreaterThan(10);
  });
  test("a question goes up and only up, from where it starts to where it stops", async () => {
    for (const site of ["claude", "chatgpt"]) for (let seed = 1; seed <= 6; seed++) {
      const ev = await heard("question", site);
      const from = ev[ev.findLastIndex((e) => e.type === "stroke" && !e.asking) + 1]!.at;
      // The note at the very start still belongs to the full stop before it.
      const tune = play(ev, seed).n.filter((x) => x.role === "lead" && x.cause > from + 0.02).map((x) => x.midi);
      expect(tune.length).toBeGreaterThan(1);
      for (let i = 1; i < tune.length; i++) expect(tune[i]!).toBeGreaterThan(tune[i - 1]!);
    }
  });
  test("a reply that asks stops on the doorstep, higher than it was", () => {
    for (const { ev, n, trace } of takes.filter((t) => t.id === "question")) {
      const at = ev[ev.length - 1]!.at;
      expect(trace.some(([, w]) => w === "home")).toBe(false);
      expect(trace.some(([, w]) => w === "doorstep")).toBe(true);
      const lead = n.filter((x) => x.role === "lead");
      expect(lead[lead.length - 1]!.cause).toBe(at);
      expect(lead[lead.length - 1]!.midi).toBeGreaterThan(lead[lead.length - 2]!.midi);
    }
  });
  test("stopped by hand is a hand: no more notes, and a quick damp", async () => {
    const ev = (await heard("essay", "claude")).slice(0, 20);
    const at = ev[ev.length - 1]!.at + 0.05;
    const { g, n } = play([...ev, end(at, "stopped")]);
    expect(n.every((x) => x.at <= at + 0.012)).toBe(true);
    const d = g.filter((x): x is Damp => x.type === "damp");
    expect(d.length).toBe(1);
    expect(d[0]!.over).toBeLessThan(0.2);
  });
  test("thinking is low, quiet and slow", async () => {
    const ev = await heard("thinking", "claude", 2);
    const until = ev.find((e) => e.type === "stroke" && e.place !== "thinking")!.at;
    const n = play(ev, 2).n.filter((x) => x.at < until);
    expect(n.length).toBeGreaterThan(1);
    expect(Math.max(...n.map((x) => x.midi))).toBeLessThan(64);
    expect(Math.max(...n.map((x) => x.vel))).toBeLessThan(0.34);
    expect(new Set(n.map((x) => x.cause)).size / (until - 0.5)).toBeLessThan(1.3);
  });
  test("code is dry, even and narrow, for hundreds of lines", () => {
    const ev: ReplyEvent[] = [begin(0)];
    for (let i = 0; i < 400; i++) ev.push(say(0.1 + i * 0.25, { place: "code", lines: 1, stop: "line", begins: true, opens: i === 0, indent: [0, 1, 2, 2, 1, 0][i % 6]!, total: i * 30 }));
    const n = play(ev).n.filter((x) => x.role === "lead");
    expect(Math.max(...n.map((x) => x.midi)) - Math.min(...n.map((x) => x.midi))).toBeLessThanOrEqual(12);
    expect(n.every((x) => x.hold < 0.3 && x.vel < 0.5)).toBe(true);
    expect(n.filter((x) => x.at > 70).length).toBeLessThan(n.filter((x) => x.at < 30).length);
  });
  test("a list goes a step at a time", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const ev: ReplyEvent[] = [begin(0), say(0.1, { opens: true, begins: true, stop: "clause" })];
      for (let i = 0; i < 6; i++) ev.push(
        say(1.5 + i * 0.9, { place: "list", ordinal: i + 1, level: 1, block: i + 1, opens: true, begins: true }),
        say(1.9 + i * 0.9, { place: "list", ordinal: i + 1, level: 1, block: i + 1, stop: "sentence" }));
      const n = play(ev, seed).n;
      const tune = Array.from({ length: 6 }, (_, i) => n.find((x) => x.role === "lead" && Math.abs(x.cause - (1.5 + i * 0.9)) < 1e-6)!.midi);
      const way = Math.sign(tune[1]! - tune[0]!);
      for (let i = 1; i < 6; i++) {
        const step = (tune[i]! - tune[i - 1]!) * way;
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThan(3);
      }
    }
  });
  test("every item is the same figure, moved", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const ev: ReplyEvent[] = [begin(0), say(0.1, { opens: true, begins: true, stop: "clause" })];
      for (let i = 0; i < 5; i++) for (let k = 0; k < 6; k++) ev.push(
        say(1.5 + i * 2.4 + k * 0.4, { place: "list", ordinal: i + 1, level: 1, block: i + 1, opens: k === 0, begins: k === 0, stop: k === 5 ? "sentence" : "word" }));
      const { n } = play(ev, seed);
      const figures = Array.from({ length: 5 }, (_, i) => {
        const from = 1.5 + i * 2.4;
        const tune = n.filter((x) => x.role === "lead" && x.cause > from - 1e-6 && x.cause < from + 2.3).map((x) => x.midi);
        expect(tune.length).toBe(3);
        return tune.slice(1).map((m, j) => Math.sign(m - tune[j]!)).join();
      });
      expect(new Set(figures).size).toBe(1);
    }
  });
  test("no growl: the left hand never holds a half step down among the bass strings", () => {
    for (const chords of Object.values(CHORDS)) for (const chord of chords) for (let tonic = 0; tonic < 12; tonic++) {
      const key = new Key(tonic);
      for (let step = key.step(64); step <= key.step(82); step++) {
        const high = Math.min(67, key.midi(step, chord) - 3);
        const bass = ground(key, chord, 41);
        const hand = voice(key, chord, [], { bass, tune: key.midi(step, chord), low: Math.max(48, Math.min(52, high - 14)), high, count: 4 });
        expect(hand.length).toBeGreaterThan(2);
        expect(hand.filter((n, i) => i > 0 && n < 58 && n - hand[i - 1]! === 1)).toEqual([]);
      }
    }
  });
  test("mostly inner notes, a tune above them, a bass that seldom moves", () => {
    let [lead, inner, bass, loud, soft] = [0, 0, 0, 0, 0];
    for (const t of takes.filter((x) => x.id === "essay" && x.site === "chatgpt")) for (const x of t.n) {
      if (x.role === "lead") (lead++, (loud += x.vel));
      if (x.role === "inner") (inner++, (soft += x.vel));
      if (x.role === "bass") bass++;
    }
    expect(inner).toBeGreaterThan(lead * 1.8);
    expect(bass).toBeLessThan(lead);
    expect(loud / lead).toBeGreaterThan(soft / inner + 0.2);
  });
});

describe("company", () => {
  test("the tune stays in the warm part of the piano and out of the left hand's way", () => {
    let under = 0;
    let all = 0;
    for (const { n } of takes) {
      const inner = n.filter((x) => x.role === "inner");
      for (const x of n.filter((y) => y.role === "lead" && !y.hint?.dry)) {
        expect(x.midi).toBeGreaterThan(60);
        expect(x.midi).toBeLessThan(90);
        all++;
        if (inner.some((y) => Math.abs(y.at - x.at) < 0.2 && y.midi >= x.midi)) under++;
      }
    }
    expect(under / all).toBeLessThan(0.05);
  });
  test("two replies are one piece: one bass, one harmony, two chairs", async () => {
    const a = await heard("essay", "claude", 1);
    const b = (await heard("list", "claude", 2)).map((e) => ({ ...e, stream: "b", at: e.at + 2 }));
    const ev = [...a, ...b].sort((x, y) => x.at - y.at);
    const c = new FeltComposer(3);
    const n = compose(c, ev, (e) => ({ ...AT_HAND, voices: 2, seat: e.stream === "b" ? 1 : 0, near: e.stream === "b" ? 0.3 : 1 }), 8).filter(isNote);
    const both = n.filter((x) => x.at > 3 && x.at < 5);
    const other = both.filter((x) => x.stream === "b");
    expect(other.length).toBeGreaterThan(1);
    expect(other.every((x) => x.role !== "bass")).toBe(true);
    const side = (xs: Note[]): number => xs.reduce((q, x) => q + x.pan, 0) / xs.length;
    expect(side(other) - side(both.filter((x) => x.stream === "essay"))).toBeGreaterThan(0.2);
  });
});

describe("the instrument", () => {
  const RATE = 24000;
  const zone = (root: number, vel: number): Zone => {
    const x = Float32Array.from({ length: RATE * 3 }, (_, i) => Math.sin((2 * Math.PI * 440 * Math.pow(2, (root - 69) / 12) * i) / RATE) * Math.exp(-i / RATE) * 0.8);
    return { root, vel, take: 0, kind: "note", channels: [x, x], level: -8 };
  };
  const pack: Pack = { id: "felt", rate: RATE, zones: [36, 48, 60, 72, 84].flatMap((r) => [zone(r, 0.25), zone(r, 0.55)]) };
  const note = (at: number, midi: number, over: Partial<Note> = {}): Note => ({ type: "note", stream: "a", at, midi, vel: 0.5, hold: Infinity, role: "lead", pan: 0, near: 1, cause: at, ...over });
  const run = (p: Piano, seconds: number, block = 128): Float32Array => {
    const n = Math.round(seconds * 48000);
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    for (let at = 0; at < n; at += block) p.render(l.subarray(at, Math.min(n, at + block)), r.subarray(at, Math.min(n, at + block)), Math.min(block, n - at));
    return l;
  };
  const power = (x: Float32Array, a: number, b: number): number => {
    let s = 0;
    for (let i = Math.floor(a * 48000); i < b * 48000; i++) s += x[i]! ** 2;
    return 10 * Math.log10(s / ((b - a) * 48000) + 1e-20);
  };

  test("is silent before the first note, sounds on it, and gets back to silence", () => {
    const p = new Piano(48000, pack);
    p.play(note(0.1, 60));
    p.play({ type: "damp", stream: "a", at: 1, over: 0.12, cause: 1 });
    const l = run(p, 1.5);
    expect(power(l, 0, 0.099)).toBeLessThan(-150);
    expect(power(l, 0.12, 0.3)).toBeGreaterThan(-60);
    run(p, 7);
    expect(p.silent).toBe(true);
  });
  test("odd block sizes make the same sound", () => {
    const whole = new Piano(48000, pack);
    const bits = new Piano(48000, pack);
    for (const p of [whole, bits]) p.play(note(0, 64));
    const a = run(whole, 0.3, 256);
    const b = run(bits, 0.3, 37);
    let off = 0;
    for (let i = 0; i < a.length; i++) off = Math.max(off, Math.abs(a[i]! - b[i]!));
    expect(off).toBeLessThan(1e-3);
  });
  test("the pedal lets the old chord go and keeps what belongs", () => {
    const after = (keep: number): number => {
      const p = new Piano(48000, pack);
      p.play(note(0, 60));
      run(p, 0.5);
      p.play(note(0.5, 86, { vel: 0, near: 0, hint: { lift: 0.4, keep } }));
      return power(run(p, 1.2), 0.8, 1.1);
    };
    expect(after(1)).toBeGreaterThan(after(0) + 8);
  });
  test("one key can come up under a held pedal", () => {
    const after = (hint?: Record<string, number>): number => {
      const p = new Piano(48000, pack);
      p.play(note(0, 72));
      run(p, 0.4);
      p.play(note(0.4, 86, { vel: 0, near: 0, ...(hint ? { hint } : {}) }));
      return power(run(p, 1.2), 0.5, 1);
    };
    expect(after({ off: 72 })).toBeLessThan(after() - 25);
    expect(after({ off: 71 })).toBeCloseTo(after(), 1);
  });
  test("a string rings on after its recording has ended", () => {
    const p = new Piano(48000, pack);
    p.play(note(0, 60));
    const l = run(p, 6);
    expect(power(l, 5, 6)).toBeGreaterThan(-80);
    expect(power(l, 5, 6)).toBeLessThan(power(l, 1, 2) - 6);
  });
  test("next door is quieter", () => {
    const at = (near: number): number => {
      const p = new Piano(48000, pack);
      p.play(note(0, 72, { near }));
      return power(run(p, 0.6), 0.05, 0.5);
    };
    expect(at(1) - at(0)).toBeGreaterThan(5);
  });
});
