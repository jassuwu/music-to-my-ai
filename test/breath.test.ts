import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { moments } from "../lab/breath/health";
import { events, recording } from "../lab/streams";
import { AT_HAND, type Damp, type Gesture, type Note, type ReplyEvent, type Scene, type Stroke } from "../src/core/types";
import { breath } from "../src/directions/breath";
import { BreathComposer } from "../src/directions/breath/compose";
import { Reeds } from "../src/directions/breath/reeds";
import { CHORDS, Key, mod12, mod7, voice } from "../src/directions/breath/theory";
import { harmonics } from "../src/directions/breath/tone";
import { Band } from "../src/stage/band";
import { compose } from "../src/stage/perform";

const REPLIES = ["essay", "question", "list", "code", "thinking"];
const SITES = ["claude", "chatgpt", "frames", "instant"];
// Wall time on a shared machine says nothing; don't fail for it.
setDefaultTimeout(120_000);
const isNote = (g: Gesture): g is Note => g.type === "note";
const chair = (n: Note): number => n.hint?.chair ?? 0;
const [S, A, T, B] = [0, 1, 2, 3];

interface Take { id: string; site: string; seed: number; ev: ReplyEvent[]; g: Gesture[]; n: Note[]; trace: [number, string][] }
async function heard(id: string, site: string, seed = 1): Promise<ReplyEvent[]> {
  return events(await recording(id, { site, seed: seed * 7 }), 0.5, id, seed);
}
function play(ev: readonly ReplyEvent[], seed = 1, scene: Partial<Scene> = {}): { g: Gesture[]; n: Note[]; trace: [number, string][] } {
  const c = new BreathComposer(seed);
  const trace: [number, string][] = [];
  c.trace = (at, what) => trace.push([at, what]);
  const g = compose(c, ev, () => ({ ...AT_HAND, ...scene }), 9);
  return { g, n: g.filter(isNote), trace };
}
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
const firsts = (n: readonly Note[]): number[] => {
  const by = new Map<number, number>();
  for (const x of n) by.set(x.cause, Math.min(by.get(x.cause) ?? Infinity, x.at - x.cause));
  return [...by.values()].sort((a, b) => a - b);
};

describe("the one rule", () => {
  test("every note is caused by text that landed, or by the end, and never comes before it", () => {
    for (const { ev, g } of takes) {
      const times = new Set(ev.map((e) => e.at));
      expect(g.filter((x) => !times.has(x.cause) || x.at < x.cause - 1e-9)).toEqual([]);
    }
  });
  test("silence stays silent: nothing starts because time passed", () => {
    const c = new BreathComposer(4);
    c.hear(begin(0), AT_HAND);
    for (let t = 0.1; t < 3; t += 0.21) c.hear(say(t, { opens: t < 0.2, begins: t < 0.2 }), AT_HAND);
    for (let t = 3; t < 4; t += 0.01) c.tick(t);
    let late = 0;
    for (let t = 4; t < 60; t += 0.01) late += c.tick(t).length;
    expect(late).toBe(0);
  });
});

describe("time", () => {
  test("a breath comes as its text lands", () => {
    const lag = takes.flatMap(({ n }) => firsts(n)).sort((a, b) => a - b);
    expect(lag[lag.length >> 1]!).toBeLessThan(0.02);
    expect(lag[Math.floor(lag.length * 0.95)]!).toBeLessThan(0.12);
  });
  test("from next door and at the end of a long day too", async () => {
    for (const site of ["claude", "chatgpt", "frames"]) {
      const { n } = play(await heard("essay", site), 3, { near: 0, tired: 1 });
      expect(firsts(n).pop()!).toBeLessThan(0.12);
    }
  });
  test("the rest of a gesture isn't far behind its first note", () => {
    for (const { n } of takes.filter((t) => t.site !== "instant")) {
      const by = new Map<number, number[]>();
      for (const x of n) by.set(x.cause, [...(by.get(x.cause) ?? []), x.at]);
      for (const at of by.values()) expect(Math.max(...at) - Math.min(...at)).toBeLessThan(0.72);
    }
  });
  test("never more than about six breaths in a second", () => {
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
    const tune = (seed: number): string => play(ev, seed).n.filter((x) => x.role === "lead").map((x) => mod12(Math.round(x.midi))).join();
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(tune)).size).toBe(8);
  });
});

describe("four parts", () => {
  const all = async (): Promise<Note[][]> => {
    const out: Note[][] = [];
    for (const id of ["essay", "why", "email", "research"]) for (const site of ["claude", "chatgpt"]) for (let seed = 1; seed <= 4; seed++) out.push(play(await heard(id, site, seed), seed).n);
    return out;
  };
  test("nobody grinds on anybody, sits on their note or climbs over them for long", async () => {
    let [time, bad, over] = [0, 0, 0];
    for (const n of await all()) for (const m of moments(n)) {
      const dt = Math.min(1.5, m.until - m.at);
      const on = m.hold.slice(0, 4).filter((x) => x !== null).map((x) => Math.round(x!));
      time += dt;
      if (on.some((a, i) => on.slice(i + 1).some((b) => Math.abs(a - b) === 1 || Math.abs(a - b) === 13))) bad += dt;
      if (on.some((a, i) => i > 0 && on[i - 1]! <= a)) over += dt;
    }
    expect(bad / time).toBeLessThan(0.01);
    expect(over / time).toBeLessThan(0.02);
  });
  test("when it lands in heaps, nobody is left behind on somebody else's note", async () => {
    let [time, same] = [0, 0];
    for (const id of ["essay", "why", "list", "long", "research"]) for (const site of ["frames", "instant"]) for (let seed = 1; seed <= 5; seed++) {
      for (const m of moments(play(await heard(id, site, seed), seed).n)) {
        const on = m.hold.slice(0, 4).filter((x) => x !== null).map((x) => Math.round(x!));
        const dt = Math.min(1.5, m.until - m.at);
        time += dt;
        if (new Set(on).size < on.length) same += dt;
      }
    }
    expect(same / time).toBeLessThan(0.004);
  });
  test("somebody is often late for the chord, and always comes down by step", async () => {
    let [turns, late] = [0, 0];
    for (const id of ["essay", "why", "email", "research"]) for (let seed = 1; seed <= 6; seed++) {
      const { trace, n } = play(await heard(id, "claude", seed), seed);
      turns += trace.filter(([, w]) => / > /.test(w)).length;
      for (const [at, w] of trace.filter(([, x]) => x.startsWith("late"))) {
        late++;
        const c = "SATB".indexOf(w[5]!);
        const held = n.filter((x) => chair(x) === c && x.at < at - 1e-6).pop();
        const next = n.find((x) => chair(x) === c && x.at > at + 1e-6);
        if (!held || !next) continue;
        // It leaves downwards, unless the whole house moved first.
        const d = Math.round(held.midi) - Math.round(next.midi);
        if (trace.some(([t, x]) => x.startsWith("house") && t >= at && t <= next.at)) continue;
        expect(Math.abs(d)).toBeLessThanOrEqual(5);
        if (next.at - at < 1) expect(d).toBeGreaterThanOrEqual(-4);
      }
    }
    expect(late / turns).toBeGreaterThan(0.3);
  });
  test("it's in tune with itself: thirds, fifths and sixths stand still", async () => {
    const pure: Record<number, number> = { 3: 15.6, 4: -13.7, 7: 2, 8: 13.7, 9: -15.6 };
    const off: number[] = [];
    for (const n of await all()) for (const m of moments(n)) {
      const on = m.hold.slice(0, 4).filter((x): x is number => x !== null);
      on.forEach((a, i) => on.slice(i + 1).forEach((b) => {
        const gap = Math.round(a) - Math.round(b);
        const want = pure[mod12(gap)];
        if (want !== undefined && gap > 0) off.push(Math.abs((a - b - gap) * 100 - want));
      }));
    }
    off.sort((a, b) => a - b);
    expect(off[off.length >> 1]!).toBeLessThan(0.5);
    expect(off[Math.floor(off.length * 0.9)]!).toBeLessThan(2);
  });
  test("a paragraph starts with fewer than it ends with", async () => {
    const sizes = new Set<number>();
    for (const n of await all()) for (const m of moments(n)) sizes.add(m.hold.filter((x) => x !== null).length);
    expect([...sizes].sort()).toEqual(expect.arrayContaining([2, 3, 4]));
  });
  test("the next chord keeps to the old rules", () => {
    const key = new Key(0);
    const v = voice(key, CHORDS.V!, [8, 5, 1, -4], 8, [true, true, true, true]);
    expect(v[0]).toBe(8);
    expect(mod7(v[3]!)).toBe(4);
    expect(v.map(mod7)).toContain(6);
    for (let i = 1; i < 4; i++) expect(v[i]!).toBeLessThan(v[i - 1]!);
  });
});

describe("what it says", () => {
  test("done comes home: the tonic, with its root lowest, and the tune on a note of it", () => {
    for (const { ev, n, trace } of takes.filter((t) => t.id !== "question")) {
      const at = ev[ev.length - 1]!.at;
      const last = n.filter((x) => x.cause === at);
      expect(trace.some(([, w]) => w === "home")).toBe(true);
      const bass = last.filter((x) => chair(x) === B).pop()!;
      expect(bass.midi).toBeLessThan(48);
      // Whoever was told to leave as it came home isn't part of the last chord.
      const left = (x: Note): boolean => last.some((y) => y.at > x.at && (((y.hint?.leave ?? 0) >> chair(x)) & 1) === 1);
      const final = [S, A, T].map((c) => last.filter((x) => chair(x) === c).pop()).filter((x): x is Note => x !== undefined && !left(x));
      for (const x of final) expect([0, 4, 7]).toContain(mod12(Math.round(x.midi) - Math.round(bass.midi)));
      expect(final.some((x) => mod12(Math.round(x.midi) - Math.round(bass.midi)) === 4)).toBe(true);
      // And one at a time they stop.
      expect(new Set([bass, ...final].map((x) => (x.at + x.hold).toFixed(1))).size).toBeGreaterThan(2);
    }
  });
  test("late in the day and next door, with the tune low, it still gets home", async () => {
    for (const id of ["essay", "why", "email", "research", "list"]) for (let seed = 1; seed <= 10; seed++) {
      const ev = await heard(id, "claude", seed);
      const last = ev[ev.length - 1]!;
      if (last.type === "end" && last.asked) continue;
      const { n } = play(ev, seed, { near: seed % 2 ? 0 : 1, tired: 1 });
      const hold = moments(n).filter((m) => m.hold[B] !== null).pop()!.hold.slice(0, 4);
      const [top, bass] = [Math.round(hold[S]!), Math.round(hold[B]!)];
      expect([0, 4, 7]).toContain(mod12(top - bass));
      const on = hold.filter((x): x is number => x !== null).map(Math.round);
      expect(new Set(on).size).toBe(on.length);
      expect(Math.max(...on)).toBe(top);
    }
  });
  test("that chord isn't given away before the end", () => {
    for (const { trace } of takes) {
      const home = trace.findIndex(([, w]) => w === "home");
      const turns = trace.slice(0, home < 0 ? undefined : home).map(([, w]) => / > (.*)$/.exec(w)?.[1]).filter(Boolean);
      // Only as a way in, with no floor under it.
      const heads = trace.filter(([, w]) => w === "opens" || w.startsWith("house")).length;
      expect(turns.filter((x) => x === "I").length).toBeLessThanOrEqual(heads);
    }
  });
  test("a question climbs, stays up, and loses its floor", () => {
    for (const { ev, n, trace } of takes.filter((t) => t.id === "question")) {
      const at = ev[ev.length - 1]!.at;
      expect(trace.some(([, w]) => w === "home")).toBe(false);
      expect(trace.some(([, w]) => w === "doorstep")).toBe(true);
      const lead = n.filter((x) => chair(x) === S);
      const [before, last] = lead.slice(-2);
      expect(last!.cause).toBe(at);
      expect(last!.midi).toBeGreaterThan(before!.midi);
      expect(last!.midi).toBeLessThan(82.5);
      expect((last!.hint!.leave! >> B) & 1).toBe(1);
      const left = moments(n).pop()!.hold.filter((x) => x !== null);
      expect(left.length).toBeLessThan(3);
    }
  });
  test("a question climbs from wherever the tune had got to", () => {
    for (let seed = 1; seed <= 25; seed++) for (const site of ["claude", "instant"]) {
      const { ev } = takes.find((t) => t.id === "essay" && t.site === site && t.seed === (seed % 5) + 1)!;
      for (const cut of [3, 5, 7, ev.length - 2]) {
        const at = ev[cut]!.at + 0.7;
        const { n } = play([...ev.slice(0, cut + 1), end(at, "done", true, "essay")], seed);
        const [before, last] = n.filter((x) => chair(x) === S).slice(-2);
        expect(last!.cause).toBe(at);
        expect(last!.midi).toBeGreaterThan(before!.midi + 0.5);
        expect(last!.midi).toBeLessThan(82.5);
      }
    }
  });
  test("stopped by hand is a hand: no more notes, and a quick damp", async () => {
    const ev = (await heard("essay", "claude")).slice(0, 20);
    const at = ev[ev.length - 1]!.at + 0.05;
    const { g, n } = play([...ev, end(at, "stopped", false, "essay")]);
    expect(n.every((x) => x.at <= at + 0.012)).toBe(true);
    const d = g.filter((x): x is Damp => x.type === "damp");
    expect(d.length).toBe(1);
    expect(d[0]!.over).toBeLessThan(0.2);
  });
  test("thinking is low, quiet, slow, and has the lid shut", async () => {
    const ev = await heard("thinking", "claude", 2);
    const until = ev.find((e) => e.type === "stroke" && e.place !== "thinking")!.at;
    const { n } = play(ev, 2);
    const low = n.filter((x) => x.at < until);
    expect(low.length).toBeGreaterThan(1);
    expect(Math.max(...low.map((x) => x.midi))).toBeLessThan(63);
    expect(low.every((x) => x.hint?.cover === 1 && x.vel < 0.55)).toBe(true);
    expect(new Set(low.map((x) => x.cause)).size / (until - 0.5)).toBeLessThan(1.3);
    expect(n.filter((x) => x.at >= until).every((x) => !x.hint?.cover)).toBe(true);
  });
  test("code is short, even and narrow, for hundreds of lines, and isn't a drone", () => {
    const ev: ReplyEvent[] = [begin(0)];
    for (let i = 0; i < 400; i++) ev.push(say(0.1 + i * 0.25, { place: "code", lines: 1, stop: "line", begins: true, opens: i === 0, indent: [0, 1, 2, 2, 1, 0][i % 6]!, total: i * 30 }));
    const { n } = play(ev);
    const lead = n.filter((x) => x.role === "lead");
    expect(Math.max(...lead.map((x) => x.midi)) - Math.min(...lead.map((x) => x.midi))).toBeLessThanOrEqual(12.5);
    expect(lead.every((x) => x.hint?.short === 1)).toBe(true);
    expect(n.filter((x) => x.role === "bass").every((x) => x.hold < 1)).toBe(true);
    expect(lead.filter((x) => x.at > 70).length).toBeLessThan(lead.filter((x) => x.at < 30).length);
  });
  test("a list is a chain: every item a step along in the bass, and the top a step behind", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const ev: ReplyEvent[] = [begin(0), say(0.1, { opens: true, begins: true, stop: "clause" })];
      for (let i = 0; i < 6; i++) ev.push(
        say(1.5 + i * 0.9, { place: "list", ordinal: i + 1, level: 1, block: i + 1, opens: true, begins: true }),
        say(1.9 + i * 0.9, { place: "list", ordinal: i + 1, level: 1, block: i + 1, stop: "sentence" }));
      const { n } = play(ev, seed);
      const at = (i: number, c: number): number => n.filter((x) => chair(x) === c && Math.abs(x.cause - (1.5 + i * 0.9)) < 1e-6).pop()!.midi;
      for (const c of [B, S]) {
        const way = Math.sign(at(1, c) - at(0, c));
        for (let i = 1; i < 6; i++) {
          const step = (at(i, c) - at(i - 1, c)) * way;
          expect(step).toBeGreaterThan(0.5);
          expect(step).toBeLessThan(2.7);
        }
      }
    }
  });
  test("everything at once is an opening and one heap, not a pile of them", async () => {
    for (const id of ["essay", "why", "list", "long", "research"]) for (let seed = 1; seed <= 5; seed++) {
      const ev = await heard(id, "instant", seed);
      const { trace } = play(ev, seed);
      const instants = new Set(ev.map((e) => e.at)).size;
      const lumps = trace.filter(([, w]) => w.startsWith("lump")).length;
      expect(lumps).toBeLessThanOrEqual(instants);
      expect(lumps).toBeGreaterThan(0);
    }
  });
  test("a great lump of text is everybody, from the floor up", () => {
    const ev = [begin(0), say(0.1, { opens: true, begins: true }), say(0.5), say(0.9, { chars: 900, words: 150, stop: "sentence" })];
    const n = play(ev).n.filter((x) => x.cause === 0.9);
    expect(n.length).toBe(4);
    expect(n.map((x) => x.midi)).toEqual([...n.map((x) => x.midi)].sort((a, b) => a - b));
    expect(n[3]!.at - n[0]!.at).toBeGreaterThan(0.12);
  });
});

describe("company", () => {
  test("two replies are one piece: one bass, one harmony, two sides", async () => {
    const a = await heard("essay", "claude", 1);
    const b = (await heard("why", "claude", 2)).map((e) => ({ ...e, stream: "b", at: e.at + 2 }));
    const ev = [...a, ...b].sort((x, y) => x.at - y.at);
    const n = compose(new BreathComposer(3), ev, (e) => ({ ...AT_HAND, voices: 2, seat: e.stream === "b" ? 1 : 0, near: e.stream === "b" ? 0.3 : 1 }), 8).filter(isNote);
    // While both are talking. After that the one left has the floor to itself.
    const until = Math.min(a[a.length - 1]!.at, b[b.length - 1]!.at);
    const both = n.filter((x) => x.at > 3 && x.at < until);
    const other = both.filter((x) => x.stream === "b");
    expect(other.length).toBeGreaterThan(3);
    expect(other.every((x) => x.role !== "bass" && x.hold < 5)).toBe(true);
    const side = (xs: Note[]): number => xs.reduce((q, x) => q + x.pan, 0) / xs.length;
    expect(side(other) - side(both.filter((x) => x.stream === "essay"))).toBeGreaterThan(0.2);
  });
});

describe("in the band", () => {
  test("plays live what it wrote, and is idle within twelve seconds of the end", async () => {
    const ev = events(await recording("question", { site: "claude" }), 0, "question", 1);
    const wrote = play(ev, 1).n;
    const band = new Band(48000);
    const live: Note[] = [];
    band.onGesture = (g) => void (isNote(g) && live.push(g));
    band.use(breath, new Map(), 1);
    const [l, r] = [new Float32Array(128), new Float32Array(128)];
    const run = (seconds: number): void => {
      for (let i = 0; i < seconds * 48000; i += 128) band.render(l.fill(0), r.fill(0), 128);
    };
    let now = 0;
    for (const e of ev) {
      run(e.at - now);
      now = e.at;
      band.hear(e, AT_HAND);
    }
    run(12);
    live.sort((a, b) => a.at - b.at);
    expect(live.map((x) => Math.round(x.midi))).toEqual(wrote.map((x) => Math.round(x.midi)));
    expect(band.level().idle).toBe(true);
  });
});

describe("the instrument", () => {
  const RATE = 48000;
  const note = (at: number, midi: number, over: Partial<Note> = {}): Note => ({ type: "note", stream: "a", at, midi, vel: 0.6, hold: Infinity, role: "lead", pan: 0, near: 1, cause: at, ...over });
  const run = (it: Reeds, seconds: number, block = 128): Float32Array => {
    const n = Math.round(seconds * RATE);
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    for (let at = 0; at < n; at += block) it.render(l.subarray(at, Math.min(n, at + block)), r.subarray(at, Math.min(n, at + block)), Math.min(block, n - at));
    return l;
  };
  const power = (x: Float32Array, a: number, b: number): number => {
    let s = 0;
    for (let i = Math.floor(a * RATE); i < b * RATE; i++) s += x[i]! ** 2;
    return 10 * Math.log10(s / ((b - a) * RATE) + 1e-20);
  };
  const LAST = { chair: 0, air: 0.8, last: 1.5 };

  test("silent before a note; a soft start, but a start: up within 15 to 60 ms", () => {
    const it = new Reeds(RATE, 1);
    it.play(note(0.1, 69, { hint: LAST }));
    const l = run(it, 0.6);
    expect(power(l, 0, 0.099)).toBeLessThan(-150);
    const full = power(l, 0.2, 0.3);
    expect(power(l, 0.102, 0.112)).toBeLessThan(full - 6);
    expect(power(l, 0.145, 0.165)).toBeGreaterThan(full - 6);
  });
  test("when the text stops the air runs out, a thread is left, and then nothing", () => {
    const it = new Reeds(RATE, 1);
    for (const [i, m] of [72, 64, 55].entries()) it.play(note(0, m, { hint: { ...LAST, chair: i } }));
    const l = run(it, 5);
    const full = power(l, 0.1, 0.4);
    expect(power(l, 1.8, 2.1)).toBeLessThan(full - 9);
    expect(power(l, 3.5, 4)).toBeGreaterThan(full - 45);
    run(it, 14);
    expect(it.silent).toBe(true);
  });
  test("a hand on it mid-phrase, whatever was about to start, and it's gone inside a second", async () => {
    const ev = await heard("essay", "claude");
    for (const k of [4, 11, 15, 19, 27, 33]) {
      const at = ev[k]!.at + 0.03;
      const { g } = play([...ev.slice(0, k + 1), end(at, "stopped", false, "essay")]);
      const it = new Reeds(RATE, 1);
      g.sort((a, b) => a.cause - b.cause);
      let l: Float32Array = new Float32Array(0);
      let before = 0;
      for (let i = 0; i < g.length; i++) {
        l = run(it, g[i]!.cause - before);
        before = g[i]!.cause;
        it.play(g[i]!);
      }
      l = run(it, 1.5);
      expect(power(l, 0.9, 1.4)).toBeLessThan(power(l, 0, 0.03) - 30);
    }
  });
  test("a push lifts the ones who are only holding, too", () => {
    const it = new Reeds(RATE, 1);
    it.play(note(0, 55, { hint: { ...LAST, chair: 2 } }));
    const a = run(it, 1);
    it.play(note(1, 79, { vel: 0.05, pan: 0, hint: { ...LAST, swell: 1 } }));
    const b = run(it, 0.2);
    expect(power(b, 0.05, 0.15)).toBeGreaterThan(power(a, 0.9, 1) + 1.5);
  });
  test("a chair plays one note at a time", () => {
    const it = new Reeds(RATE, 1);
    it.play(note(0, 60, { hint: LAST }));
    run(it, 0.5);
    it.play(note(0.5, 67, { hint: LAST }));
    const l = run(it, 0.6);
    // Middle C has gone by the time a quarter of a second has passed.
    let re = 0;
    let im = 0;
    let g = 0;
    let h = 0;
    for (let i = Math.floor(0.3 * RATE); i < l.length; i++) {
      const w = (2 * Math.PI * i) / RATE;
      re += l[i]! * Math.cos(w * 261.63);
      im += l[i]! * Math.sin(w * 261.63);
      g += l[i]! * Math.cos(w * 392);
      h += l[i]! * Math.sin(w * 392);
    }
    expect(20 * Math.log10(Math.hypot(re, im) / Math.hypot(g, h))).toBeLessThan(-18);
  });
  test("odd block sizes make the same sound", () => {
    const [a, b] = [256, 37].map((block) => {
      const it = new Reeds(RATE, 1);
      it.play(note(0, 64, { hint: LAST }));
      return run(it, 0.3, block);
    });
    let off = 0;
    for (let i = 0; i < a!.length; i++) off = Math.max(off, Math.abs(a![i]! - b![i]!));
    expect(off).toBeLessThan(2e-3);
  });
  test("next door is quieter and duller, and a hand stops it at once", () => {
    const at = (near: number): number => {
      const it = new Reeds(RATE, 1);
      it.play(note(0, 72, { near, hint: LAST }));
      return power(run(it, 0.6), 0.1, 0.5);
    };
    expect(at(1) - at(0)).toBeGreaterThan(5);
    const it = new Reeds(RATE, 1);
    it.play(note(0, 72, { hint: LAST }));
    run(it, 0.4);
    it.play({ type: "damp", stream: "a", at: 0.4, over: 0.13, cause: 0.4 });
    const l = run(it, 1);
    expect(power(l, 0.4, 0.6)).toBeLessThan(power(l, 0, 0.03) - 12);
  });
  test("blown quietly it's nearly a sine; harder, the odd ones come up, as measured", () => {
    for (const m of [57, 62, 67]) {
      const [pp, mf] = [harmonics(m, "pp"), harmonics(m, "mf")];
      expect(mf[2]! - pp[2]!).toBeGreaterThan(6);
      expect(mf[2]!).toBeGreaterThan(mf[1]! + 10);
    }
  });
});
