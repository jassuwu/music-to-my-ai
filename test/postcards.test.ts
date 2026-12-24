import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { events, recording } from "../lab/streams";
import { AT_HAND, type Damp, type Gesture, type Note, type Pack, type ReplyEvent, type Scene, type Stroke, type Zone } from "../src/core/types";
import { again, change, seed as cell } from "../src/directions/postcards/cell";
import { Postcards } from "../src/directions/postcards/composer";
import { FIELDS, ground, hold, Key, mod7, type Name } from "../src/directions/postcards/fields";
import { postcards } from "../src/directions/postcards";
import { KALIMBA, MARIMBA, Trio, VIBES } from "../src/directions/postcards/trio";
import { rng } from "../src/music/rng";
import { Band } from "../src/stage/band";
import { compose } from "../src/stage/perform";

const REPLIES = ["essay", "question", "list", "code", "thinking", "table", "plan"];
const SITES = ["claude", "chatgpt", "frames", "instant"];
// Wall time on a shared machine says nothing; don't fail for it.
setDefaultTimeout(120_000);
const isNote = (g: Gesture): g is Note => g.type === "note";
const pc = (n: number): number => ((Math.round(n) % 12) + 12) % 12;
const mean = (x: readonly number[]): number => x.reduce((a, b) => a + b, 0) / x.length;

async function heard(id: string, site: string, seed = 1): Promise<ReplyEvent[]> {
  return events(await recording(id, { site, seed: seed * 7 }), 0.5, id, seed);
}
function play(ev: readonly ReplyEvent[], seed = 1, scene: Partial<Scene> = {}): { g: Gesture[]; n: Note[]; trace: [number, string][] } {
  const c = new Postcards(seed);
  const trace: [number, string][] = [];
  c.trace = (at, what) => trace.push([at, what]);
  const g = compose(c, ev, () => ({ ...AT_HAND, ...scene }), 9);
  return { g, n: g.filter(isNote), trace };
}
interface Take { id: string; site: string; seed: number; ev: ReplyEvent[]; g: Gesture[]; n: Note[]; trace: [number, string][] }
const takes: Take[] = [];
beforeAll(async () => {
  for (const id of REPLIES) for (const site of SITES) for (let seed = 1; seed <= 4; seed++) {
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
/** The first note of everything that was caused. */
const firsts = (n: readonly Note[]): Map<number, number> => {
  const first = new Map<number, number>();
  for (const x of n) first.set(x.cause, Math.min(first.get(x.cause) ?? Infinity, x.at));
  return first;
};

describe("the one rule", () => {
  test("every note is caused by text that landed, or by the end, and never comes before it", () => {
    for (const { ev, g } of takes) {
      const times = new Set(ev.map((e) => e.at));
      expect(g.filter((x) => !times.has(x.cause) || x.at < x.cause - 1e-9)).toEqual([]);
    }
  });
  test("silence stays silent: nothing starts because time passed", () => {
    const c = new Postcards(4);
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
    for (const { n } of takes) for (const [cause, at] of firsts(n)) lag.push(at - cause);
    lag.sort((a, b) => a - b);
    expect(lag[lag.length >> 1]!).toBeLessThan(0.02);
    expect(lag[Math.floor(lag.length * 0.95)]!).toBeLessThan(0.12);
  });
  test("on time from next door and at the end of a long day too", async () => {
    for (const site of ["claude", "chatgpt", "frames"]) {
      const { n } = play(await heard("essay", site), 3, { near: 0, tired: 1 });
      expect(Math.max(...[...firsts(n)].map(([cause, at]) => at - cause))).toBeLessThan(0.12);
    }
  });
  test("the rest of a gesture isn't far behind its first note", () => {
    for (const { n } of takes.filter((t) => t.site !== "instant")) {
      const first = firsts(n);
      for (const x of n) expect(x.at - first.get(x.cause)!).toBeLessThan(0.62);
    }
  });
  test("never more than about six gestures in a second", () => {
    for (const { n } of takes) {
      const on = [...firsts(n).values()].sort((a, b) => a - b);
      for (let i = 7; i < on.length; i++) expect(on[i]! - on[i - 7]!).toBeGreaterThan(1);
    }
  });
  test("a long reply thins out, and so do being far away and being tired", () => {
    const ev: ReplyEvent[] = [begin(0)];
    for (let i = 0; i < 1500; i++) ev.push(say(0.1 + i * 0.2, { opens: i === 0, begins: i % 6 === 0, stop: i % 6 === 5 ? "sentence" : "word", total: i * 30 }));
    ev.push(end(301));
    const rate = (n: Note[], a: number, b: number): number => [...firsts(n).keys()].filter((t) => t >= a && t < b).length / (b - a);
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

describe("three players", () => {
  test("the lilt is the text's own: the low hand comes after the longer waits", async () => {
    for (const site of ["claude", "chatgpt"]) {
      const low: number[] = [];
      const light: number[] = [];
      for (const id of ["essay", "why", "email", "research"]) for (let seed = 1; seed <= 4; seed++) {
        const ev = await heard(id, site, seed);
        const { n } = play(ev, seed);
        const prose = new Set(ev.filter((e) => e.type === "stroke" && e.place === "prose").map((e) => e.at));
        const on = [...firsts(n)].sort((a, b) => a[1] - b[1]);
        for (let i = 1; i < on.length; i++) {
          if (!prose.has(on[i]![0]) || !prose.has(on[i - 1]![0])) continue;
          (n.some((x) => x.cause === on[i]![0] && x.hint!.who === MARIMBA) ? low : light).push(on[i]![1] - on[i - 1]![1]);
        }
      }
      expect(mean(low)).toBeGreaterThan(mean(light) * 1.15);
    }
  });
  test("the kalimba has the tune, and stays among the warm tines", () => {
    for (const { n } of takes) for (const x of n.filter((y) => y.hint!.who === KALIMBA)) {
      expect(x.role === "lead" || x.role === "color").toBe(true);
      expect(x.midi).toBeGreaterThanOrEqual(62);
      expect(x.midi).toBeLessThanOrEqual(x.role === "lead" ? 87 : 92);
    }
  });
  test("soft mallets and a thumb: nobody hits anything hard", () => {
    for (const { n } of takes) expect(Math.max(...n.map((x) => x.vel))).toBeLessThan(0.72);
  });
  test("low do is kept for the end", () => {
    for (const { ev, n, trace } of takes.filter((t) => t.id === "essay" || t.id === "plan")) {
      const at = ev[ev.length - 1]!.at;
      if (!trace.some(([, w]) => w === "home")) continue;
      const home = n.filter((x) => x.role === "bass" && x.cause === at).pop()!;
      const others = n.filter((x) => x.role === "bass" && x !== home && x.midi < 50);
      // Another house has another do. In this one, nobody has been there yet.
      const moved = trace.filter(([, w]) => /^house/.test(w)).pop()?.[0] ?? 0;
      expect(others.filter((x) => x.at > moved + 0.7 && x.midi === home.midi)).toEqual([]);
    }
  });
  test("the tune is about something: a paragraph starts the way the first one did", async () => {
    let [kept, all] = [0, 0];
    for (let seed = 1; seed <= 8; seed++) {
      const { trace } = play(await heard("essay", "claude"), seed);
      const heads = trace.filter(([, w]) => w.startsWith("cell")).map(([, w]) => w.replace(/'/g, "").split(" ").slice(1, 4).map(Number));
      for (const h of heads.slice(1)) {
        all++;
        // The same three notes, or the same three turned over.
        if (h.every((s, i) => Math.abs(s) === Math.abs(heads[0]![i]!))) kept++;
      }
    }
    expect(kept / all).toBeGreaterThan(0.7);
    expect(kept / all).toBeLessThan(1.01);
  });
});

describe("what it says", () => {
  test("done comes home: low do, and the tune on do or mi", () => {
    for (const { ev, n } of takes.filter((t) => t.id !== "question" && t.id !== "plan")) {
      const last = n.filter((x) => x.cause === ev[ev.length - 1]!.at);
      const bass = last.filter((x) => x.role === "bass").pop()!;
      const top = last.filter((x) => x.role === "lead").pop()!;
      expect(last.length).toBeGreaterThan(4);
      expect(bass.midi).toBeLessThan(50);
      expect([0, 4]).toContain(pc(top.midi - bass.midi));
    }
  });
  test("home is clean: nothing the tune came in on is still ringing a half step from the chord", () => {
    for (const { ev, n } of takes.filter((t) => t.id !== "question" && t.id !== "plan")) {
      const last = n.filter((x) => x.cause === ev[ev.length - 1]!.at);
      const bass = last.filter((x) => x.role === "bass").pop()!;
      const chord = last.filter((x) => x.at >= bass.at);
      for (const x of last.filter((y) => y.role === "lead" && y.at < bass.at)) {
        if (chord.some((y) => pc(y.midi - x.midi) === 1 || pc(x.midi - y.midi) === 1)) expect(x.at + x.hold).toBeLessThan(bass.at + 0.01);
      }
    }
  });
  test("two tines a half step apart don't buzz: one thumb comes down as the other goes", () => {
    let half = 0;
    for (const { n } of takes.filter((t) => t.site !== "instant")) {
      const tune = n.filter((x) => x.hint?.who === KALIMBA && x.role === "lead");
      tune.forEach((x, i) => {
        if (!i || Math.abs(x.midi - tune[i - 1]!.midi) !== 1) return;
        half++;
        expect(x.hint?.off).toBe(tune[i - 1]!.midi);
      });
    }
    expect(half).toBeGreaterThan(10);
  });
  test("a question goes up and only up, from where it starts to where it stops", async () => {
    for (const site of ["claude", "chatgpt"]) for (let seed = 1; seed <= 6; seed++) {
      const ev = await heard("question", site);
      const from = ev[ev.findLastIndex((e) => e.type === "stroke" && !e.asking) + 1]!.at;
      const tune = play(ev, seed).n.filter((x) => x.role === "lead" && x.cause > from + 0.02).sort((a, b) => a.at - b.at).map((x) => x.midi);
      expect(tune.length).toBeGreaterThan(1);
      // The knock at the door is the last note over again.
      for (let i = 1; i < tune.length - 1; i++) expect(tune[i]!).toBeGreaterThan(tune[i - 1]!);
    }
  });
  test("a reply that asks stops on the doorstep: up, a knock, and no home", () => {
    for (const { ev, n, trace } of takes.filter((t) => t.id === "question")) {
      const at = ev[ev.length - 1]!.at;
      expect(trace.some(([, w]) => w === "home")).toBe(false);
      expect(trace.some(([, w]) => w === "doorstep")).toBe(true);
      const [a, b, c] = n.filter((x) => x.role === "lead" && x.cause === at).sort((x, y) => x.at - y.at);
      expect(b!.midi).toBeGreaterThan(a!.midi);
      expect(c!.midi).toBe(b!.midi);
      expect(c!.vel).toBeLessThan(b!.vel);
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
    for (let seed = 1; seed <= 6; seed++) {
      const ev = await heard("thinking", "claude", seed);
      const until = ev.find((e) => e.type === "stroke" && e.place !== "thinking")!.at;
      const n = play(ev, seed).n.filter((x) => x.at < until);
      expect(n.length).toBeGreaterThan(1);
      expect(Math.max(...n.map((x) => x.midi))).toBeLessThan(65);
      expect(Math.max(...n.map((x) => x.vel))).toBeLessThan(0.44);
      expect(n.every((x) => (x.hint!.veil ?? 0) > 0)).toBe(true);
      expect(firsts(n).size / (until - 0.5)).toBeLessThan(1.3);
    }
  });
  test("code is the marimba alone: dry, even and narrow, for hundreds of lines", () => {
    const ev: ReplyEvent[] = [begin(0)];
    for (let i = 0; i < 400; i++) ev.push(say(0.1 + i * 0.25, { place: "code", lines: 1, stop: "line", begins: true, opens: i === 0, indent: [0, 1, 2, 2, 1, 0][i % 6]!, total: i * 30 }));
    const all = play(ev).n;
    const n = all.filter((x) => x.role === "lead");
    expect(all.every((x) => x.hint!.who === MARIMBA)).toBe(true);
    expect(Math.max(...n.map((x) => x.midi)) - Math.min(...n.map((x) => x.midi))).toBeLessThanOrEqual(12);
    expect(n.every((x) => x.hold < 0.3 && x.vel < 0.5)).toBe(true);
    expect(n.filter((x) => x.at > 70).length).toBeLessThan(n.filter((x) => x.at < 30).length);
  });
  test("a list goes up the street a door at a time, bass and all", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const ev: ReplyEvent[] = [begin(0), say(0.1, { opens: true, begins: true, stop: "clause" })];
      for (let i = 0; i < 6; i++) ev.push(
        say(1.5 + i * 0.9, { place: "list", ordinal: i + 1, level: 1, block: i + 1, opens: true, begins: true }),
        say(1.9 + i * 0.9, { place: "list", ordinal: i + 1, level: 1, block: i + 1, stop: "sentence" }));
      const n = play(ev, seed).n;
      for (const role of ["lead", "bass"] as const) {
        const line = Array.from({ length: 6 }, (_, i) => n.find((x) => x.role === role && Math.abs(x.cause - (1.5 + i * 0.9)) < 1e-6)!.midi);
        for (let i = 1; i < 6; i++) {
          expect(line[i]! - line[i - 1]!).toBeGreaterThan(0);
          expect(line[i]! - line[i - 1]!).toBeLessThan(4);
        }
      }
    }
  });
});

describe("the notes themselves", () => {
  test("the tune doesn't grind on what the vibraphone is holding", () => {
    let [bad, all] = [0, 0];
    for (const { n } of takes) {
      const low = n.filter((x) => x.role === "bass");
      const vibes = n.filter((x) => x.hint!.who === VIBES);
      for (const x of n.filter((y) => y.hint!.who === KALIMBA)) {
        const from = low.filter((b) => b.at <= x.at + 0.06).at(-1)?.at ?? 0;
        all++;
        if (vibes.some((v) => v.at >= from - 0.02 && v.at <= x.at + 0.1 && Math.abs(v.midi - x.midi) === 1)) bad++;
      }
    }
    expect(bad / all).toBeLessThan(0.025);
  });
  test("in every key: a low bar in range, four mallets with room between them", () => {
    for (let tonic = 0; tonic < 12; tonic++) for (const name of Object.keys(FIELDS) as Name[]) {
      const key = new Key(tonic);
      const low = ground(key, FIELDS[name], 48);
      expect(low).toBeGreaterThanOrEqual(43);
      expect(low).toBeLessThanOrEqual(61);
      for (const high of [67, 74]) {
        const h = hold(key, FIELDS[name], [], 57, high);
        expect(h.length).toBeGreaterThanOrEqual(3);
        for (let i = 1; i < h.length; i++) expect(h[i]! - h[i - 1]!).toBeGreaterThan(1);
        expect(h.every((p) => FIELDS[name].tones.includes(mod7(key.step(p))) || "bend" in FIELDS[name])).toBe(true);
      }
    }
  });
  test("a tune changes by one thing at a time and never sprawls", () => {
    for (let s = 1; s < 60; s++) {
      const r = rng(s);
      let c = cell(r);
      for (let i = 0; i < 80; i++) {
        const next = change(c, r);
        expect(next.slice(0, 3)).toEqual(c.slice(0, 3));
        expect(Math.abs(next.length - c.length)).toBeLessThanOrEqual(1);
        expect(next.length).toBeLessThanOrEqual(6);
        for (const x of [next, again(next, r)]) for (let k = 1; k < x.length; k++) expect(Math.abs(x[k]!.s - x[k - 1]!.s)).toBeLessThanOrEqual(5);
        c = next;
      }
    }
  });
});

describe("company", () => {
  test("two replies are one piece: one bass, one harmony, two chairs", async () => {
    const a = await heard("essay", "claude", 1);
    const b = (await heard("list", "claude", 2)).map((e) => ({ ...e, stream: "b", at: e.at + 2 }));
    const ev = [...a, ...b].sort((x, y) => x.at - y.at);
    const n = compose(new Postcards(3), ev, (e) => ({ ...AT_HAND, voices: 2, seat: e.stream === "b" ? 1 : 0, near: e.stream === "b" ? 0.3 : 1 }), 8).filter(isNote);
    const both = n.filter((x) => x.at > 2.9 && x.at < 5);
    const other = both.filter((x) => x.stream === "b");
    expect(other.length).toBeGreaterThan(1);
    expect(other.every((x) => x.role !== "bass" && x.hint!.who !== KALIMBA)).toBe(true);
    expect(mean(other.map((x) => x.pan)) - mean(both.filter((x) => x.stream !== "b").map((x) => x.pan))).toBeGreaterThan(0.15);
    // It has something to say, not one note over and over.
    const line = n.filter((x) => x.stream === "b").map((x) => x.midi);
    expect(line.filter((x, i) => i > 0 && x === line[i - 1]).length).toBeLessThan(line.length * 0.1);
  });
});

describe("the instrument", () => {
  const RATE = 24000;
  const zone = (root: number, vel: number): Zone => {
    const x = Float32Array.from({ length: RATE * 3 }, (_, i) => Math.sin((2 * Math.PI * 440 * 2 ** ((root - 69) / 12) * i) / RATE) * Math.exp(-i / RATE) * 0.8);
    return { root, vel, take: 0, kind: "note", channels: [x], level: -8 };
  };
  const pack = (id: string): Pack => ({ id, rate: RATE, zones: [48, 60, 72, 84].flatMap((r) => [zone(r, 0.3), zone(r, 0.65)]) });
  const trio = (): Trio => new Trio(48000, pack("vibes"), pack("marimba"));
  const note = (at: number, midi: number, who: number, over: Partial<Note> = {}): Note => ({
    type: "note", stream: "a", at, midi, vel: 0.5, hold: Infinity, role: "lead", pan: 0, near: 1, cause: at, ...over, hint: { ...over.hint, who },
  });
  const run = (p: Trio, seconds: number, block = 128): Float32Array => {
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

  test.each([["vibraphone", VIBES, 64], ["marimba", MARIMBA, 52], ["kalimba", KALIMBA, 76]] as const)("%s: silent, then not, then silent again", (_, who, midi) => {
    const p = trio();
    p.play(note(0.1, midi, who));
    p.play({ type: "damp", stream: "a", at: 1, over: 0.12, cause: 1 });
    const l = run(p, 1.5);
    expect(power(l, 0, 0.099)).toBeLessThan(-150);
    expect(power(l, 0.12, 0.3)).toBeGreaterThan(-60);
    run(p, 7);
    expect(p.silent).toBe(true);
  });
  test("the three are about as loud as each other", () => {
    const loud = ([[VIBES, 64], [MARIMBA, 55], [KALIMBA, 74]] as const).map(([who, midi]) => {
      const p = trio();
      p.play(note(0, midi, who));
      return power(run(p, 0.5), 0, 0.4);
    });
    expect(Math.max(...loud) - Math.min(...loud)).toBeLessThan(6);
  });
  test("odd block sizes make the same sound", () => {
    const whole = trio();
    const bits = trio();
    for (const p of [whole, bits]) for (const [who, m] of [[VIBES, 64], [MARIMBA, 52], [KALIMBA, 76]] as const) p.play(note(0, m, who));
    const a = run(whole, 0.3, 256);
    const b = run(bits, 0.3, 37);
    let off = 0;
    for (let i = 0; i < a.length; i++) off = Math.max(off, Math.abs(a[i]! - b[i]!));
    expect(off).toBeLessThan(1e-3);
  });
  test("the pedal lets the old field go and keeps what belongs", () => {
    const after = (keep: number): number => {
      const p = trio();
      p.play(note(0, 60, VIBES));
      run(p, 0.5);
      p.play(note(0.5, 86, KALIMBA, { vel: 0, near: 0, hint: { lift: 0.4, keep } }));
      return power(run(p, 1.2), 0.8, 1.1);
    };
    expect(after(1)).toBeGreaterThan(after(0) + 8);
  });
  test("a thumb can stop one tine and leave the rest", () => {
    const after = (hint: Record<string, number>): number => {
      const p = trio();
      p.play(note(0, 66, KALIMBA));
      run(p, 0.2);
      p.play(note(0.2, 90, KALIMBA, { vel: 0, near: 0, hold: 0.01, hint }));
      return power(run(p, 0.6), 0.2, 0.4);
    };
    // What is left is the room.
    expect(after({ off: 66 })).toBeLessThan(after({}) - 15);
    expect(after({ off: 67 })).toBeCloseTo(after({}), 1);
  });
  test("a low marimba bar a half step from the new chord gets a hand on it", () => {
    const after = (keep: number): number => {
      const p = trio();
      p.play(note(0, 53, MARIMBA));
      run(p, 0.2);
      p.play(note(0.2, 90, KALIMBA, { vel: 0, near: 0, hint: { lift: 0.5, keep } }));
      return power(run(p, 0.8), 0.3, 0.7);
    };
    const [f, fSharp, g] = [1 << 5, 1 << 6, 1 << 7];
    expect(after(f | fSharp)).toBeCloseTo(after(g), 1);
    expect(after(fSharp)).toBeLessThan(after(g) - 15);
  });
  test("live, on the audio thread's clock, it's the same music, and it sounds", async () => {
    const ev = await heard("question", "claude");
    const written = compose(postcards.compose(1), ev, () => AT_HAND, 9).filter(isNote).map((x) => x.midi);
    const band = new Band(48000);
    const live: number[] = [];
    band.onGesture = (g) => g.type === "note" && live.push(g.midi);
    band.use(postcards, new Map([["vibes", pack("vibes")], ["marimba", pack("marimba")]]), 1);
    const l = new Float32Array(128);
    const r = new Float32Array(128);
    let sum = 0;
    const until = (seconds: number): void => {
      for (let i = 0; i < seconds * 375; i++) {
        band.render(l, r, 128);
        for (const v of l) sum += v * v;
      }
    };
    let now = 0;
    for (const e of ev) {
      until(e.at - now);
      now = e.at;
      band.hear(e, AT_HAND);
    }
    until(1);
    // The clock there moves in blocks, so a piece of text can fall the other side of a rule.
    expect(live.slice(0, 8)).toEqual(written.slice(0, 8));
    expect(Math.abs(live.length - written.length)).toBeLessThanOrEqual(3);
    expect(sum).toBeGreaterThan(1);
  });
  test("no clicks: a tine starts from nothing and gets there smoothly", () => {
    for (const midi of [64, 72, 80, 86]) {
      const p = trio();
      p.play(note(0.01, midi, KALIMBA, { vel: 0.65 }));
      const l = run(p, 0.1);
      let jump = 0;
      for (let i = 2; i < l.length; i++) jump = Math.max(jump, Math.abs(l[i]! - 2 * l[i - 1]! + l[i - 2]!));
      expect(jump).toBeLessThan(0.01);
    }
  });
  test("next door is quieter, for all three", () => {
    for (const [who, midi] of [[VIBES, 67], [MARIMBA, 52], [KALIMBA, 76]] as const) {
      const at = (near: number): number => {
        const p = trio();
        p.play(note(0, midi, who, { near }));
        return power(run(p, 0.6), 0.05, 0.5);
      };
      expect(at(1) - at(0)).toBeGreaterThan(5);
    }
  });
});
