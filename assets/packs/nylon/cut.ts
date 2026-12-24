/**
 * bun assets/packs/nylon/cut.ts
 *
 * The University of Iowa recorded this guitar a string at a time, a dozen notes
 * to a file. This finds the notes, voices them, and writes one file each into
 * .cache for scripts/pack.ts to finish. It also writes recipe.json, which is
 * what says which note came from where.
 *
 * Voicing is what a technician does to a piano: no note should stick out from
 * the one beside it. The building's rumble comes off, a pluck that clicked is
 * softened to match its neighbours, hiss goes once the upper partials have died,
 * and a note duller or brighter than its string gets most of the way back.
 *
 * Two finger noises come from somewhere else: the moments between plucks in a
 * CC0 recording of a nylon-string guitar, .cache/freesound/833157.ogg, from
 * https://freesound.org/people/bangcorrupt/sounds/833157/
 *
 * Originals: .cache/iowa/Guitar.<pp|mf>.<string>.<range>.mono.aif, from
 * https://theremin.music.uiowa.edu/MISguitar.html
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { wav } from "../../../lab/wav";

const ROOT = join(import.meta.dir, "../../..");
const SRC = join(ROOT, ".cache/iowa");
const OUT = join(ROOT, ".cache/nylon-cut");
const RATE = 48000;

/** File name part, first note in it, how many notes. */
const FILES: readonly (readonly [string, string, number, number])[] = [
  ["0", "sulE.E2B2", 40, 8],
  ["1", "sulA.A2B2", 45, 3],
  ["1", "sulA.C3B3", 48, 12],
  ["2", "sulD.D3B3", 50, 10],
  ["2", "sulD.C4Ab4", 60, 9],
  ["3", "sulG.G3B3", 55, 5],
  ["3", "sulG.C4B4", 60, 12],
  ["4", "sulB.B3", 59, 1],
  ["4", "sulB.C4B4", 60, 12],
  ["5", "sul_E.E4B4", 64, 8],
  ["5", "sul_E.C5B5", 72, 12],
];

/** Takes with something wrong with them that no filter fixes. */
const DROP = ["4-69-pp"];

/** Notes worth keeping on each string, and for how long: [soft takes, full ones]. */
const KEEP: readonly { readonly notes: readonly number[]; readonly soft: number; readonly full: number }[] = [
  { notes: [40, 42, 44, 46], soft: 2.6, full: 6.4 },
  { notes: [46, 48, 50, 52], soft: 2.6, full: 6 },
  { notes: [51, 53, 55, 58], soft: 2.5, full: 5.4 },
  { notes: [56, 58, 60, 63], soft: 2.4, full: 4.8 },
  { notes: [60, 62, 64, 66, 69], soft: 2.2, full: 4.2 },
  { notes: [65, 67, 69, 71, 73, 76], soft: 2, full: 3.6 },
];

async function decode(file: string): Promise<Float32Array> {
  const low = Array.from({ length: 4 }, () => "highpass=f=58:p=2").join(",");
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-i", file, "-af", low, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { stderr: "pipe" });
  const bytes = await new Response(p.stdout).arrayBuffer();
  if ((await p.exited) !== 0) throw new Error(await new Response(p.stderr).text());
  return new Float32Array(bytes);
}

/** Where each note starts: the biggest jumps in level, far enough apart. */
export function starts(x: Float32Array, count: number): number[] {
  const hop = 480;
  const n = Math.floor(x.length / hop);
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < hop; k++) sum += x[i * hop + k]! ** 2;
    env[i] = 10 * Math.log10(sum / hop + 1e-10);
  }
  const jumps: [number, number][] = [];
  for (let i = 0; i < n - 6; i++) {
    let before = -100;
    for (let k = Math.max(0, i - 8); k < i; k++) before = Math.max(before, env[k]!);
    let after = -100;
    for (let k = i; k < i + 5; k++) after = Math.max(after, env[k]!);
    jumps.push([Math.min(after - before, 60) + Math.max(-40, after), i]);
  }
  jumps.sort((a, b) => b[0] - a[0]);
  const found: number[] = [];
  for (const [, i] of jumps) {
    if (found.every((f) => Math.abs(f - i) > 110)) found.push(i);
    if (found.length === count) break;
  }
  return found.sort((a, b) => a - b).map((i) => i * hop);
}

type Kind = "low" | "high" | "shelf" | "peak";

/** One second-order filter over the whole of x, into a new array. */
function filter(x: Float32Array, kind: Kind, f: number, q = Math.SQRT1_2, gain = 0): Float32Array {
  const w = (2 * Math.PI * Math.min(f, RATE * 0.45)) / RATE;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (kind === "shelf") {
    const A = Math.pow(10, gain / 40);
    const r = 2 * Math.sqrt(A) * al;
    [b0, b1, b2] = [A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r)];
    [a0, a1, a2] = [A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r];
  } else if (kind === "peak") {
    const A = Math.pow(10, gain / 40);
    [b0, b1, b2] = [1 + al * A, -2 * c, 1 - al * A];
    [a0, a1, a2] = [1 + al / A, -2 * c, 1 - al / A];
  } else {
    const s = kind === "low" ? 1 - c : 1 + c;
    [b0, b1, b2] = [s / 2, kind === "low" ? s : -s, s / 2];
    [a0, a1, a2] = [1 + al, -2 * c, 1 - al];
  }
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i]! + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    [x2, x1, y2, y1] = [x1, x[i]!, y1, v];
    y[i] = v;
  }
  return y;
}
const steep = (x: Float32Array, kind: "low" | "high", f: number): Float32Array => filter(filter(x, kind, f, 0.541), kind, f, 1.307);

const hz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);
const loud = (x: Float32Array, from: number, to: number): number => {
  let sum = 0;
  for (let i = from; i < Math.min(to, x.length); i++) sum += x[i]! ** 2;
  return 10 * Math.log10(sum / (to - from) + 1e-12);
};

/**
 * Where the note itself starts. A finger settling on the string can be louder
 * than a quiet pluck, but it isn't in tune, so look for the pitch first.
 */
function speaks(x: Float32Array, midi: number): number {
  const size = 2048;
  const hop = 256;
  const f = hz(midi - 0.3);
  const env: number[] = [];
  for (let at = 0; at + size < Math.min(x.length, RATE * 2.5); at += hop) {
    let e = 0;
    for (let h = 1; h <= 4; h++) {
      const w = (2 * Math.PI * f * h) / RATE;
      let re = 0;
      let im = 0;
      for (let i = 0; i < size; i++) {
        const v = x[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
        re += v * Math.cos(w * i);
        im += v * Math.sin(w * i);
      }
      e += re * re + im * im;
    }
    env.push(10 * Math.log10(e + 1e-12));
  }
  const top = Math.max(...env);
  const from = Math.max(0, env.findIndex((e) => e > top - 9) * hop - 480);
  // Then to the millisecond, by level.
  const y = filter(x, "high", Math.max(150, hz(midi) * 0.8));
  const ms = RATE / 1000;
  const fine: number[] = [];
  for (let i = 0; i < 75; i++) fine.push(loud(y, from + i * ms, from + (i + 1) * ms));
  const most = Math.max(...fine);
  return Math.max(0, from + Math.round((fine.findIndex((e) => e > most - 13) - 3) * ms));
}

/** Highest 2 ms against the note's first 400, dB. How much of a click it starts with. */
const bite = (x: Float32Array): number => {
  let top = -200;
  for (let i = 0; i < 25; i++) top = Math.max(top, loud(x, i * 96, (i + 1) * 96));
  return top - loud(x, 0, RATE * 0.4);
};
/** What's above the third partial or so, against the whole, dB. */
const edge = (x: Float32Array, midi: number): number => {
  const y = steep(x, "high", Math.max(620, hz(midi) * 2.5));
  return loud(y, 0, RATE * 0.5) - loud(x, 0, RATE * 0.5);
};

function voice(x: Float32Array, midi: number): Float32Array {
  const f = hz(midi);
  // The knock of the top is part of a pluck; a building is not. Let the first through and close the door.
  const clean = steep(x, "high", f * 0.68);
  const thump = filter(x, "high", Math.max(70, f * 0.42));
  // Past half a second there's nothing up there but the microphone.
  const dull = steep(clean, "low", Math.min(9000, Math.max(1800, f * 9)));
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE;
    const knock = 0.6 * Math.exp(-((t / 0.06) ** 2));
    const air = 0.12 + 0.88 * Math.exp(-t / 0.3);
    y[i] = clean[i]! + (thump[i]! - clean[i]!) * knock + (dull[i]! - clean[i]!) * (1 - air);
  }
  const rise = Math.round(0.0025 * RATE);
  for (let i = 0; i < rise; i++) y[i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / rise);
  // Soften a pluck that clicks: same finger, a little more flesh.
  for (let turn = 0; turn < 4; turn++) {
    const over = bite(y) - 6.5;
    if (over <= 0.3) break;
    const less = 1 - Math.pow(10, -over / 20);
    for (let i = 0; i < RATE * 0.12; i++) y[i]! *= 1 - less * Math.exp(-((i / RATE / 0.012) ** 1.5));
  }
  return y;
}

/** How strong one frequency is over the note's first half second, dB. */
function tone(x: Float32Array, f: number): number {
  const from = 0.04 * RATE;
  const n = Math.min(x.length - from, RATE / 2);
  const w = (2 * Math.PI * f) / RATE;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const v = x[from + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    re += v * Math.cos(w * i);
    im += v * Math.sin(w * i);
  }
  return 10 * Math.log10(re * re + im * im + 1e-12);
}
/** What it's really tuned to. He was a quarter-tone flat by the end of the day. */
function pitch(x: Float32Array, midi: number): number {
  let best = 0;
  let top = -999;
  for (let c = -0.5; c <= 0.1; c += 0.02) {
    const e = tone(x, hz(midi + c)) + 0.5 * tone(x, 2 * hz(midi + c));
    if (e > top) [top, best] = [e, hz(midi + c)];
  }
  return best;
}
/** Partials two to six against the first, dB. */
function partials(x: Float32Array, f: number): number[] {
  const at = (n: number): number => Math.max(...[0, 0.0015, 0.003, 0.006].map((up) => tone(x, n * f * (1 + up))));
  const first = at(1);
  return [2, 3, 4, 5, 6].map((n) => at(n) - first);
}
const middle = (x: readonly number[]): number => [...x].sort((a, b) => a - b)[x.length >> 1]!;

/** Straight line through the points, by least squares. */
function line(points: readonly (readonly [number, number])[]): (x: number) => number {
  const n = points.length;
  const mx = points.reduce((a, p) => a + p[0], 0) / n;
  const my = points.reduce((a, p) => a + p[1], 0) / n;
  const top = points.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
  const low = points.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  return (x) => my + (low ? top / low : 0) * (x - mx);
}

if (import.meta.main) {
  await mkdir(OUT, { recursive: true });
  const takes: object[] = [];
  const cuts: { file: string; midi: number; how: string; y: Float32Array }[] = [];
  for (const [string, range, first, count] of FILES) {
    const keep = KEEP[Number(string)]!;
    if (!keep.notes.some((m) => m >= first && m < first + count)) continue;
    for (const [how, vel] of [["pp", 0.34], ["mf", 0.62]] as const) {
      const src = `Guitar.${how}.${range}.mono.aif`;
      const x = await decode(join(SRC, src));
      const at = starts(x, count);
      for (const midi of keep.notes) {
        const i = midi - first;
        if (i < 0 || i >= count) continue;
        const near = Math.max(0, at[i]! - 960);
        const to = Math.min(at[i + 1] ?? x.length, near + 9 * RATE);
        const from = near + speaks(x.subarray(near, to), midi);
        const file = `${string}-${midi}-${how}.wav`;
        if (DROP.includes(`${string}-${midi}-${how}`)) continue;
        cuts.push({ file, midi, how, y: voice(x.slice(from, to), midi) });
        takes.push({ src: file, root: midi, vel, take: Number(string), keep: how === "pp" ? keep.soft : keep.full, from: src, at: Math.round((from / RATE) * 100) / 100 });
      }
      console.log(src, at.map((a) => (a / RATE).toFixed(1)).join(" "));
    }
  }
  // The top of this guitar rings near 1.1 kHz, and a treble note with a partial
  // there sings through its nose. Bring back whatever is far over its neighbours.
  const treble = cuts.filter((c) => Number(c.file[0]) >= 3).map((c) => {
    const f = pitch(c.y, c.midi);
    return { c, f, p: partials(c.y, f) };
  });
  const usually = [0, 1, 2, 3, 4].map((i) => middle(treble.map((t) => t.p[i]!)));
  for (const { c, f, p } of treble) {
    for (const [i, db] of p.entries()) {
      const over = db - usually[i]!;
      if (over < 6 || db < -20) continue;
      const cut = -Math.min(15, (over - 3) * 0.85);
      c.y = filter(c.y, "peak", (i + 2) * f, 1.6 * (i + 2), cut);
      console.log(c.file.padEnd(12), `partial ${i + 2} at ${((i + 2) * f).toFixed(0)} Hz was ${over.toFixed(0)} dB over, cut ${(-cut).toFixed(0)}`);
    }
  }
  // Taking the building out took a little of the lowest notes with it.
  for (const c of cuts) if (c.midi <= 44) c.y = filter(c.y, "peak", hz(c.midi - 0.4), 1.4, 5);
  for (const how of ["pp", "mf"]) {
    const group = cuts.filter((c) => c.how === how);
    const usual = line(group.map((c) => [c.midi, Math.max(-30, edge(c.y, c.midi))]));
    for (const c of group) {
      const was = edge(c.y, c.midi);
      const gain = Math.max(-9, Math.min(5, (usual(c.midi) - was) * 0.75));
      const y = filter(c.y, "shelf", Math.max(620, hz(c.midi) * 2), 0.6, gain);
      let peak = 1e-6;
      for (const v of y) peak = Math.max(peak, Math.abs(v));
      for (let i = 0; i < y.length; i++) y[i]! *= 0.9 / peak;
      await Bun.write(join(OUT, c.file), wav(y, y, RATE));
      console.log(c.file.padEnd(12), `edge ${was.toFixed(1)} -> ${edge(y, c.midi).toFixed(1)} (usual ${usual(c.midi).toFixed(1)}), bite ${bite(y).toFixed(1)}`);
    }
  }
  // Skin on a wound string, twice. Nothing in them has a pitch.
  const hands = await decode(join(ROOT, ".cache/freesound/833157.ogg"));
  for (const [i, [at, long]] of ([[127.26, 0.22], [13.04, 0.19]] as const).entries()) {
    const y = hands.slice(Math.round(at * RATE), Math.round((at + long) * RATE));
    const file = `touch-${i}.wav`;
    await Bun.write(join(OUT, file), wav(y, y, RATE));
    takes.push({ src: file, root: 60 + i, vel: 0.5, take: i, kind: "noise", trust: true, keep: long, from: "freesound 833157", at });
  }
  const recipe = {
    id: "nylon",
    rate: RATE,
    mono: true,
    kbps: 72,
    keep: [6, 3],
    onset: -30,
    source: "University of Iowa Musical Instrument Samples: guitar (Raimundo 118, played by Brian Penkrot, recorded 11 December 2011 by Shane Hoose and Zach Zubow in an anechoic chamber). Finger noises: Nylon Plucks, freesound.org/s/833157",
    author: "Lawrence Fritts, University of Iowa Electronic Music Studios; bangcorrupt (finger noises)",
    url: "https://theremin.music.uiowa.edu/MIS.html",
    licence: "Free for any use: \"freely available on this website and may be downloaded and used for any projects, without restrictions\". Finger noises CC0 1.0",
    base: "../../../.cache/nylon-cut",
    note: "`take` is the string, 0 low to 5 high. Run cut.ts first; `from` and `at` say where in which original each note was.",
    takes,
  };
  await Bun.write(join(import.meta.dir, "recipe.json"), `${JSON.stringify(recipe, null, 1)}\n`);
}
