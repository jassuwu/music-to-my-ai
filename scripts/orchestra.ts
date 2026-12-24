/**
 * Builds assets/packs/orchestra from the VSCO 2 CE recordings.
 *
 *   bun scripts/orchestra.ts            everything
 *   bun scripts/orchestra.ts horn harp  only these instruments, the rest stays
 *
 * Fetch the originals first (about 1.2 GB, .cache is not in git):
 *
 *   git clone --filter=blob:none --no-checkout --depth 1 https://github.com/sgossner/VSCO-2-CE .cache/vsco2
 *   bun scripts/orchestra.ts --list | git -C .cache/vsco2 sparse-checkout set --no-cone --stdin
 *   git -C .cache/vsco2 checkout
 *
 * Long notes get a loop with its crossfade baked in, so a player only has to
 * set loopStart and loopEnd. Every number in pack.json is measured on the
 * encoded file. lab/orchestra-check.ts measures them again, another way.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { wav } from "../lab/wav";

const ROOT = join(import.meta.dir, "..");
const BASE = join(ROOT, ".cache/vsco2");
const OUT = join(ROOT, "assets/packs/orchestra");
const RATE = 48000;
const KBPS = 64;

type Ch = Float32Array[];
interface Job {
  inst: string;
  art: string;
  src: string;
  /** What the note is meant to be, after the octave correction. */
  midi: number;
  vel: number;
  take: number;
  stereo?: boolean;
  /** Seconds at most, for things that don't loop. */
  keep?: number;
  /** A pitch nobody recorded: `src` moved to `midi`, its tone set between the two neighbours. */
  from?: { midi: number; other: string; otherMidi: number };
  /** Which partials carry the pitch. */
  partials?: [number, number];
  /** Take out steady hiss (the quietest brass layers). */
  hiss?: boolean;
  /** Start this far into the recording. */
  skip?: number;
}
export interface OrchestraZone {
  file: string; inst: string; art: string; root: number; vel: number; take: number;
  level: number; ready: number; loop?: [number, number]; peak?: number;
}

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** The library calls middle C "C3", so names are an octave under the usual ones. The harp doesn't. */
const midiOf = (name: string, up = 12): number => STEP[name[0]!]! + (name.includes("#") ? 1 : 0) + 12 * (Number(name.at(-1)) + 1) + up;

const jobs: Job[] = [];
function add(inst: string, art: string, names: string, path: (n: string) => string, vel: number, more: Partial<Job> & { up?: number } = {}): void {
  const { up, ...rest } = more;
  for (const n of names.split(" ")) jobs.push({ inst, art, src: path(n), midi: midiOf(n, up), vel, take: 0, ...rest });
}
/** Fill a hole in the recordings from the notes either side of it. */
function between(inst: string, midi: number, vel: number, src: string, srcMidi: number, other: string, otherMidi: number, more: Partial<Job> = {}): void {
  jobs.push({ inst, art: "sus", src, midi, vel, take: 0, from: { midi: srcMidi, other, otherMidi }, ...more });
}

const S = "Strings/";
add("violins", "sus", "A2 D3 F#3 A3 C4 E4 G4 B4 D5", (n) => `${S}Violin Section/susVib/VlnEns_susVib_${n}_v2.wav`, 0.6, { stereo: true });
add("violas", "sus", "D2 G2 B2 D3 F3 A3 C4 E4", (n) => `${S}Viola Section/susvib/ViolaEns_susvib_${n}_v2_1.wav`, 0.6, { stereo: true });
add("celli", "sus", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3 B3", (n) => `${S}Cello Section/susvib/susvib_${n}_v3_1.wav`, 0.6, { stereo: true });
add("basses", "sus", "F#0 A#0 D1 F#1 A1 C#2 E2", (n) => `${S}Solo Contrabass/SusVib/BKCtbss_SusVib_${n}_v3_rr1.wav`, 0.6);
for (const take of [0, 1]) {
  const t = take + 1;
  add("violins", "spic", "G2 B2 D3 F#3 A3 C4 E4 G4 B4 D5", (n) => `${S}Violin Section/Spic/VlnEns_Spic_${n}_v2_rr${t}.wav`, 0.6, { take, keep: 0.42 });
  add("violas", "spic", "C2 E2 G2 B2 D3 F3 A3 C4 E4", (n) => `${S}Viola Section/spic/Violas_spic_${n}_v2_rr${t}.wav`, 0.6, { take, keep: 0.42 });
  add("celli", "spic", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3 B3", (n) => `${S}Cello Section/spic/spic_${n}_v2_RR${t}.wav`, 0.6, { take, keep: 0.45 });
  add("basses", "spic", "E0 G0 C1 E1", (n) => `${S}Solo Contrabass/Spic/BKCtbss_Spic_${n}_v3_rr${t}.wav`, 0.6, { take, keep: 0.5 });
  add("basses", "spic", "G#1 C#2 E2", (n) => `${S}Solo Contrabass/Spic/BKCtbss_Spic_${n}_v1_rr${t}.wav`, 0.6, { take, keep: 0.5 });
}
add("violins", "pizz", "G2 B2 D3 F#3 A3 C4 E4 G4 B4", (n) => `${S}Violin Section/Pizz/VlnEns_Pizz_${n}_v2_rr1.wav`, 0.6, { keep: 0.7 });
add("violas", "pizz", "C2 E2 G2 B2 D3 F3 A3 C4 E4", (n) => `${S}Viola Section/pizz/ViolaEns_pizz_${n}_v2_rr1.wav`, 0.6, { keep: 0.7 });
add("celli", "pizz", "C1 E1 G1 B1 D2 F2 A2 C3 E3 G3", (n) => `${S}Cello Section/pizzT/pizzT_${n}_v2_RR1.wav`, 0.6, { keep: 0.85 });
add("basses", "pizz", "E0 G0 C1 E1", (n) => `${S}Solo Contrabass/Pizz/BKCtbss_Pizz_${n}_v${/0|C1|E1/.test(n) ? 3 : 1}_rr1.wav`, 0.6, { keep: 1 });
add("basses", "pizz", "G#1 C#2 E2", (n) => `${S}Solo Contrabass/Pizz/BKCtbss_Pizz_${n}_v1_rr1.wav`, 0.6, { keep: 1 });

const W = "Woodwinds/";
add("flute", "sus", "C3 E3 A3 C4 E4 A4 C5 E5 A5", (n) => `${W}Flute/susvib/LDFlute_susvib_${n}_v1_1.wav`, 0.6);
add("oboe", "sus", "A#2 D3 F3 A#3 D4 F4 A#4", (n) => `${W}Oboe/Vib/Oboe_Vib_${n}_v3_Main.wav`, 0.6);
add("clarinet", "sus", "F2 A#2 D3 F3 A#3 D4 F4 A#4 D5", (n) => `${W}Clarinet/susLong/DCClar_susLong_${n}_v2_rr1_sum.wav`, 0.6);
const bn = (dir: string) => (n: string): string => `${W}Bassoon/${dir}/PSBassoon_${n}_v2_1.wav`;
add("bassoon", "sus", "C#1 F1", bn("sus"), 0.6);
add("bassoon", "sus", "A1 C2 G2 C3 E3 G3", bn("vib"), 0.6);
between("bassoon", 52, 0.6, bn("vib")("C2"), 48, bn("vib")("G2"), 55);
add("flute", "stac", "C4 E4 A4 C5 E5 A5", (n) => `${W}Flute/stac/LDFlute_stac_${n}_v2_rr1.wav`, 0.6, { keep: 0.35 });
add("oboe", "stac", "A#2 D3 F3 A#3 D4 F4 A#4", (n) => `${W}Oboe/Stacc/Oboe_Stacc_${n}_v2_rr1_Main.wav`, 0.6, { keep: 0.35 });
add("clarinet", "stac", "D2 A#2 D3 F3 A#3 D4 F4 A#4", (n) => `${W}Clarinet/stac/DCClar_stac_${n}_v2_rr1_sum.wav`, 0.6, { keep: 0.35 });
add("bassoon", "stac", "A#0 F1 A1 C2 E2 A2 C3 E3 G3", (n) => `${W}Bassoon/stac/PSBassoon_${n}_v2_rr1.wav`, 0.6, { keep: 0.35 });

const B = "Brass/";
const hn = (n: string, v: number): string => `${B}F Horn/sus/MOHorn_sus_${n}_v${v}_1.wav`;
for (const [n, v] of [["D#1", 1], ["A#1", 2], ["F2", 2], ["C3", 1]] as const) add("horn", "sus", n, () => hn(n, v), 0.35);
for (const [n, v] of [["D#1", 3], ["G1", 3], ["A#1", 3], ["D2", 4], ["F2", 3], ["A2", 3], ["C3", 4]] as const) add("horn", "sus", n, () => hn(n, v), 0.85);
// Nobody recorded the horn between C4 and D5, which is where it sings.
between("horn", 65, 0.35, hn("C3", 1), 60, hn("D4", 1), 74);
between("horn", 65, 0.85, hn("C3", 4), 60, hn("D4", 1), 74);
between("horn", 70, 0.6, hn("D4", 1), 74, hn("C3", 4), 60);
add("horn", "sus", "D4 F4", (n) => hn(n, 1), 0.6);
const tb = (n: string, v: number): string => `${B}Tenor Trombone/sus/tenortbn_sus_${n}_v${v}_1.wav`;
add("trombone", "sus", "D#1 A#1 F2 C3 F3", (n) => tb(n, 1), 0.35, { hiss: true });
add("trombone", "sus", "D#1 F1 A#1 D2 F2 C3 F3", (n) => tb(n, 3), 0.85);
between("trombone", 57, 0.85, tb("C3", 3), 60, tb("F2", 3), 53);
const tp = (v: number) => (n: string): string => `${B}Trumpet/sus/Sum_SHTrumpet_sus_${n}_v${v}_rr1.wav`;
add("trumpet", "sus", "C3 G3 D4 A4", tp(1), 0.35, { hiss: true });
add("trumpet", "sus", "A2 C3 D#3 G3 A#3 D4 F4 A4", tp(3), 0.85);
add("tuba", "sus", "A#0 D#1 F1 A#1 D2 F2 A#2", (n) => `${B}Tuba/sus/Tuba3_sus_${n}_v2_rr1_Mid.wav`, 0.6);

add("harp", "pluck", "E1 B1 F2 C3 G3 D4 A4 E5 B5 F6 B6", (n) => `${S}Harp/KSHarp_${n}_${/E1/.test(n) ? "f" : "mf"}.wav`, 0.6, { up: 0, keep: 2.6, partials: [1, 3] });
// The preferred (1,1) mode of each drum: its partners at 1.5 and 2 times it are there in all five.
[41.4, 46.84, 49.52, 52.45, 54.57].forEach((midi, i) => {
  const P = `Percussion/Timpani/`;
  const more = { midi, take: 0, partials: [1, 1] as [number, number] };
  jobs.push({ inst: "timpani", art: "hit", src: `${P}Timpani${i + 1}_Hit_v${i === 0 ? "1_rr2" : i === 4 ? "3_rr2" : "1_rr1"}_Sum.wav`, vel: 0.35, keep: 2, ...more });
  jobs.push({ inst: "timpani", art: "hit", src: `${P}Timpani${i + 1}_Hit_v${i === 0 ? "3_rr2" : "4_rr1"}_Sum.wav`, vel: 0.85, keep: 2.2, ...more });
  if (i !== 2 && i !== 4) jobs.push({ inst: "timpani", art: "roll", src: `${P}Rolls/Timpani${i + 1}_Roll_v5_rr1_Sum.wav`, vel: 0.6, ...more, midi: [42.4, 47.55, 0, 52.35][i]! });
});
jobs.push({ inst: "cymbal", art: "swell", src: "Percussion/susCymb1-cresc-Median_v1.wav", midi: 60, vel: 0.6, take: 0, keep: 5 });
jobs.push({ inst: "cymbal", art: "hit", src: "Percussion/susCymb1-hit_f_rr1.wav", midi: 60, vel: 0.6, take: 0, keep: 4 });
add("glock", "hit", "G4 C5 G5 C6 G6 C7", (n) => `Percussion/Glock/glock_medium_${n}.wav`, 0.6, { keep: 1.6, partials: [1, 1] });

// ---------------------------------------------------------------- reading

async function run(cmd: string[]): Promise<ArrayBuffer> {
  const p = Bun.spawn(cmd, { stderr: "pipe" });
  const [bytes, err] = await Promise.all([new Response(p.stdout).arrayBuffer(), new Response(p.stderr).text()]);
  if ((await p.exited) !== 0) throw new Error(`${cmd.join(" ")}: ${err}`);
  return bytes;
}

async function decode(file: string, filter?: string): Promise<Ch> {
  const raw = new Float32Array(await run(["ffmpeg", "-v", "error", "-i", file, "-af", `${filter ? `${filter},` : ""}aformat=channel_layouts=stereo`, "-f", "f32le", "-ar", String(RATE), "-"]));
  const n = raw.length >> 1;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    l[i] = raw[i * 2]!;
    r[i] = raw[i * 2 + 1]!;
  }
  return [l, r];
}

/** One microphone, the nearer one. Adding two that stand apart combs the tone, and the tuba's cancel. */
function one([l, r]: Ch): Ch {
  let ll = 0, rr = 0, lr = 0;
  for (let i = 0; i < l!.length; i++) {
    ll += l![i]! ** 2;
    rr += r![i]! ** 2;
    lr += l![i]! * r![i]!;
  }
  if (lr / Math.sqrt(ll * rr + 1e-20) > 0.9) return [l!.map((x, i) => (x + r![i]!) / 2)];
  return [ll >= rr ? l! : r!];
}

/** Fourth-order highpass: DC, stands, feet, the room's own rumble. */
function highpass(ch: Ch, hz: number): void {
  for (const x of ch) for (const q of [0.5412, 1.3066]) {
    const w = (2 * Math.PI * hz) / RATE;
    const a = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const n = 1 + a;
    const b0 = (1 + c) / 2 / n, b1 = -(1 + c) / n, a1 = (-2 * c) / n, a2 = (1 - a) / n;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i]!;
      const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      x[i] = y;
    }
  }
}

// ---------------------------------------------------------------- measuring

const db = (p: number): number => 10 * Math.log10(p + 1e-14);

/** Mean power per 5 ms, channels averaged, smoothed over `smooth` seconds (Hann). */
const HOP = 240;
function envelope(ch: Ch, smooth: number): Float64Array {
  const n = Math.floor(ch[0]!.length / HOP);
  const raw = new Float64Array(n);
  for (const x of ch) for (let b = 0; b < n; b++) {
    let s = 0;
    for (let i = b * HOP; i < (b + 1) * HOP; i++) s += x[i]! * x[i]!;
    raw[b]! += s / HOP / ch.length;
  }
  const h = Math.round((smooth * RATE) / HOP / 2);
  if (h < 1) return raw;
  const out = new Float64Array(n);
  for (let b = 0; b < n; b++) {
    let s = 0, w = 0;
    for (let j = -h; j <= h; j++) {
      const v = raw[b + j];
      if (v === undefined) continue;
      const g = 0.5 + 0.5 * Math.cos((Math.PI * j) / (h + 1));
      s += g * v;
      w += g;
    }
    out[b] = s / w;
  }
  return out;
}

function power(ch: Ch, a: number, b: number): number {
  let s = 0;
  for (const x of ch) for (let i = a; i < b; i++) s += (x[i] ?? 0) ** 2;
  return s / ch.length / (b - a);
}

/** Power at one frequency over a Hann-windowed stretch. */
function at(x: Float32Array, a: number, n: number, hz: number): number {
  const w = (2 * Math.PI * hz) / RATE;
  const cw = Math.cos(w), sw = Math.sin(w), ch = Math.cos((2 * Math.PI) / n), sh = Math.sin((2 * Math.PI) / n);
  let c = 1, s = 0, hc = 1, hs = 0, re = 0, im = 0;
  for (let i = 0; i < n; i++) {
    const v = (x[a + i] ?? 0) * (0.5 - 0.5 * hc);
    re += v * c;
    im += v * s;
    let t = c * cw - s * sw;
    s = s * cw + c * sw;
    c = t;
    t = hc * ch - hs * sh;
    hs = hs * ch + hc * sh;
    hc = t;
  }
  return (re * re + im * im) / (n * n);
}

/**
 * Fractional MIDI. Held notes: the centre of gravity of each partial, which
 * averages the vibrato. Short ones: where the partials agree on a peak.
 */
function pitch(ch: Ch, midi: number, a: number, n: number, partials: [number, number], held: boolean): number {
  const x = ch[0]!;
  const hz = 440 * 2 ** ((midi - 69) / 12);
  const span = 70, step = held ? 4 : 5;
  let centre = 0;
  for (let round = 0; round < 3; round++) {
    let sum = 0, weight = 0;
    const agree = new Float64Array(Math.floor((2 * span) / step) + 1);
    const rows: Float64Array[] = [];
    for (let k = partials[0]; k <= partials[1]; k++) {
      if (k * hz > 9000) break;
      const row = agree.map((_, j) => at(x, a, n, k * hz * 2 ** ((centre - span + j * step) / 1200)));
      rows.push(row);
    }
    const top = Math.max(...rows.map((r) => Math.max(...r)));
    rows.forEach((row, i) => {
      const max = Math.max(...row);
      if (max < top * 1e-3) return;
      const w = Math.sqrt(max) * Math.sqrt(i + partials[0]);
      let m = 0, c = 0;
      row.forEach((v, j) => {
        agree[j]! += (w * v) / max;
        if (v < max * 0.05) return;
        m += v;
        c += v * (centre - span + j * step);
      });
      sum += (w * c) / m;
      weight += w;
    });
    let best = 0;
    agree.forEach((v, j) => { if (v > agree[best]!) best = j; });
    let next = sum / weight;
    if (!held) {
      const [p, q, r] = [agree[best - 1] ?? 0, agree[best]!, agree[best + 1] ?? 0];
      next = centre - span + step * (best + (best > 0 && best < agree.length - 1 ? (0.5 * (p - r)) / (p - 2 * q + r || 1) : 0));
    }
    if (Math.abs(next - centre) < 0.5) { centre = next; break; }
    centre = next;
  }
  return midi + centre / 100;
}

// ---------------------------------------------------------------- shaping

type Curve = [log2hz: number, db: number][];

/** How loud each partial is while the note holds, under the loudest. */
function partialsOf(x: Float32Array, midi: number): Curve {
  const f0 = 440 * 2 ** ((pitch([x], midi, 0.6 * RATE, 1.5 * RATE, midi < 48 ? [2, 8] : [1, 6], true) - 69) / 12);
  const out: Curve = [];
  for (let k = 1; k * f0 < 10000 && k <= 40; k++) {
    let p = 0;
    for (let c = -30; c <= 30; c += 10) p = Math.max(p, at(x, 0.6 * RATE, 1.6 * RATE, k * f0 * 2 ** (c / 1200)));
    out.push([Math.log2(k * f0), db(p)]);
  }
  const top = Math.max(...out.map((o) => o[1]));
  return out.map(([f, d]) => [f, Math.max(d - top, -75)]);
}

function read(e: Curve, f: number): number {
  if (f <= e[0]![0]) return e[0]![1];
  for (let i = 1; i < e.length; i++) if (f <= e[i]![0]) {
    const [a, b] = [e[i - 1]!, e[i]!];
    return a[1] + ((b[1] - a[1]) * (f - a[0])) / (b[0] - a[0]);
  }
  return e.at(-1)![1];
}

/** A short filter with that curve, which moves nothing in time. */
function tone(ch: Ch, gains: Curve): Ch {
  const T = 1024;
  const curve = Array.from({ length: T / 2 + 1 }, (_, i) => 10 ** (read(gains, Math.log2(Math.max(20, (i * RATE) / T))) / 20));
  const fir = Float64Array.from({ length: T - 1 }, (_, t) => {
    const d = t - (T / 2 - 1);
    let s = curve[0]! + curve[T / 2]! * Math.cos(Math.PI * d);
    for (let i = 1; i < T / 2; i++) s += 2 * curve[i]! * Math.cos((2 * Math.PI * i * d) / T);
    return (s / T) * (0.5 + 0.5 * Math.cos((2 * Math.PI * d) / T));
  });
  return ch.map((x) => {
    const n = Math.min(x.length, RATE * 6);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let t = 0; t < fir.length; t++) s += fir[t]! * (x[i + t - (T / 2 - 1)] ?? 0);
      y[i] = s;
    }
    return y;
  });
}

/**
 * Where a room or another microphone made one note darker or brighter than the
 * notes beside it, meet them half way. At most 5 dB, and only in broad strokes.
 */
function voice(ch: Ch, midi: number, beside: { ch: Ch; midi: number }[]): Ch {
  const broad = (c: Ch, m: number): Curve => {
    const each = c.map((x) => partialsOf(x, m));
    const lows = Math.log2(440 * 2 ** ((m - 69) / 12));
    const grid = Array.from({ length: 28 }, (_, i) => 5.2 + i * 0.3).filter((f) => f >= lows - 0.15 && f < 13.2);
    const rows = grid.map((f): [number, number] => {
      let s = 0, w = 0;
      for (const e of each) for (let j = -4; j <= 4; j++) {
        const g = 0.5 + 0.5 * Math.cos((Math.PI * j) / 5);
        s += g * read(e, f + j * 0.12);
        w += g;
      }
      return [f, s / w];
    });
    // Compared at the same loudness, taken over the middle of the instrument's sound.
    const mid = rows.filter(([f]) => f > 6.5 && f < 10.5);
    const loud = 10 * Math.log10(mid.reduce((s, [, d]) => s + 10 ** (d / 10), 0) / mid.length);
    return rows.map(([f, d]) => [f, d - loud]);
  };
  const own = broad(ch, midi);
  const others = beside.map((b) => broad(b.ch, b.midi));
  return tone(ch, own.map(([f, d]): [number, number] => {
    const want = others.reduce((s, o) => s + read(o, f), 0) / others.length;
    return [f, Math.max(-5, Math.min(5, 0.5 * (want - d)))];
  }));
}

/** Moves a note to a pitch nobody played, then sets each partial to what the notes either side of it say it should be. */
function morph(ch: Ch, srcMidi: number, other: Ch, otherMidi: number, target: number): Ch {
  const ratio = 2 ** ((target - srcMidi) / 12);
  const moved = ch.map((x) => {
    const n = Math.floor(x.length / ratio) - 8;
    const y = new Float32Array(n);
    const cut = Math.min(1, 1 / ratio);
    for (let i = 0; i < n; i++) {
      const p = i * ratio, k0 = Math.floor(p);
      let s = 0;
      for (let j = -15; j <= 16; j++) {
        const d = p - (k0 + j);
        const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / 17);
        const z = Math.PI * d * cut;
        s += (x[k0 + j] ?? 0) * w * cut * (Math.abs(z) < 1e-6 ? 1 : Math.sin(z) / z);
      }
      y[i] = s;
    }
    return y;
  });
  const mine = partialsOf(ch[0]!, srcMidi), theirs = partialsOf(other[0]!, otherMidi);
  const now = partialsOf(moved[0]!, target);
  const blend = Math.abs(target - srcMidi) / Math.abs(otherMidi - srcMidi);
  const gains = now.map(([f, d]): [number, number] => [f, Math.max(-24, Math.min(12, (1 - blend) * read(mine, f) + blend * read(theirs, f) - d))]);
  return tone(moved, gains);
}

interface Shaped { ch: Ch; loop?: [number, number] }

/** A held note: quick start, level sustain, a loop that can't be heard starting over. */
function hold(src: Ch, job: Job): Shaped {
  const section = !!job.stereo;
  const roll = job.art === "roll";
  const env = envelope(src, 0.03);
  const sorted = [...env].map(db);
  const top = Math.max(...sorted);
  const mid = sorted.filter((d) => d > top - 15).sort((a, b) => a - b);
  const steady = mid[mid.length >> 1]!;
  const t6 = env.findIndex((p) => db(p) > steady - 6) * HOP;
  const settle = t6 + Math.round((section ? 0.14 : roll ? 0.2 : 0.12) * RATE);

  // Level out swells slower than about 3 Hz from there on. Vibrato is faster.
  const slow = envelope(src, roll ? 0.6 : 0.42);
  const target = slow[Math.floor((settle + 0.6 * RATE) / HOP)]!;
  const from = Math.floor(settle / HOP);
  const gain = (i: number): number => {
    const p = Math.max(from, i / HOP - 0.5), b = Math.floor(p);
    const a = slow[Math.min(b, slow.length - 1)]!, c = slow[Math.min(b + 1, slow.length - 1)]!;
    return Math.max(0.35, Math.min(2.8, Math.sqrt(target / (a + (c - a) * (p - b) + 1e-14))));
  };
  const end = Math.min(src[0]!.length, settle + Math.round(5.5 * RATE));
  const ch = src.map((x) => {
    const y = x.slice(0, end);
    for (let i = 0; i < end; i++) y[i]! *= gain(i);
    return y;
  });

  // Look for the two places that sound most alike, so the crossfade joins like to like.
  const fade = Math.round((section || roll ? 0.25 : 0.2) * RATE);
  const lo = 1.6;
  // Treble up for the comparison: a match on the lowest partial alone lets the others cancel.
  const D = 8;
  const treble = (x: Float32Array, keep: number): Float32Array => x.map((v, i) => v - keep * (i ? x[i - 1]! : 0));
  const small = ch.map((x) => {
    const n = Math.floor(x.length / D);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -D; j < 2 * D; j++) s += (x[i * D + j] ?? 0) * (j < 0 ? j + D : j < D ? D : 2 * D - j);
      y[i] = s / (2 * D * D);
    }
    return treble(y, 0.88);
  });
  let best = { r: -2, s: 0, e: 0, score: -9 };
  const m = Math.floor(fade / D);
  const first = Math.floor((settle + fade) / D);
  const seek = (slack: number, reach: number, cost: number): void => {
    best.score = -9;
    for (let s = first; s <= (settle + fade + slack * RATE) / D; s += Math.round((0.025 * RATE) / D)) {
      let aa = 0;
      for (const x of small) for (let i = s - m; i < s; i++) aa += x[i]! ** 2;
      const e0 = s + Math.floor((lo * RATE) / D), e1 = Math.min(s + Math.floor(((lo + reach) * RATE) / D), small[0]!.length - 1);
      let bb = 0;
      for (const x of small) for (let i = e0 - m; i < e0; i++) bb += x[i]! ** 2;
      for (let e = e0; e < e1; e++) {
        let ab = 0;
        for (const x of small) for (let i = 1; i <= m; i += 2) ab += x[s - i]! * x[e - i]!;
        const r = (2 * ab) / Math.sqrt(aa * bb + 1e-20);
        // Every extra second is kept in memory by whoever plays this, so it has to earn it.
        const score = r - (cost * (e - first) * D) / RATE;
        if (score > best.score) best = { r, s: s * D, e: e * D, score };
        for (const x of small) bb += x[e]! ** 2 - x[e - m]! ** 2;
      }
    }
  };
  seek(section ? 0.3 : 0.2, section || roll ? 0.4 : 0.3, section ? 0.4 : 0.3);
  // Some notes don't hold still that soon. Those may take longer.
  if (!section && best.r < (roll ? 0.45 : 0.9)) seek(0.6, 0.8, 0.12);
  // Down to the sample.
  const { s } = best;
  let e = best.e, r = -2;
  const bright = ch.map((x) => treble(x, 0.985));
  let aa = 0;
  for (const x of bright) for (let i = s - fade; i < s; i++) aa += x[i]! ** 2;
  for (let c = best.e - D; c <= best.e + D; c++) {
    let ab = 0, bb = 0;
    for (const x of bright) for (let i = 1; i <= fade; i++) {
      ab += x[s - i]! * x[c - i]!;
      bb += x[c - i]! ** 2;
    }
    const v = ab / Math.sqrt(aa * bb + 1e-20);
    if (v > r) [r, e] = [v, c];
  }
  const like = (n: number): number => {
    let ab = 0, bb = 0, cc = 0;
    for (const x of ch) for (let i = n; i < n + 960; i++) {
      ab += x[s - fade + i]! * x[e - fade + i]!;
      bb += x[s - fade + i]! ** 2;
      cc += x[e - fade + i]! ** 2;
    }
    return ab / Math.sqrt(bb * cc + 1e-20);
  };
  let plain = 0;
  const parts = Math.floor(fade / 960);
  for (let i = 0; i < parts; i++) plain += like(i * 960) / parts;
  const tail = Math.round((0.06 + SLIDE) * RATE);
  const out = ch.map((x) => {
    const y = new Float32Array(e + tail);
    y.set(x.subarray(0, e));
    for (let i = 0; i < fade; i++) {
      const p = (Math.PI / 2) * ((i + 0.5) / fade);
      const a = Math.cos(p), b = Math.sin(p);
      // Equal power, less what the two already have in common.
      y[e - fade + i] = (a * x[e - fade + i]! + b * x[s - fade + i]!) / Math.sqrt(1 + 2 * Math.max(-0.3, plain) * a * b);
    }
    y.set(x.subarray(s, s + tail), e);
    return y;
  });

  // Now the front: from 30 dB under, but never more than `quick` before it's there.
  const quick = section ? 0.15 : roll ? 0.12 : 0.09;
  const level = db(power(out, s, e));
  const fine = envelope(out, 0.02);
  const ready = fine.findIndex((p) => db(p) > level - 6) * HOP;
  let start = ready;
  while (start > 0 && db(fine[start / HOP]!) > level - 30) start -= HOP;
  const late = ready - start > quick * RATE;
  if (late) start = ready - Math.round(quick * RATE);
  const rise = Math.round((late ? 0.05 : 0.004) * RATE);
  const cut = out.map((x) => {
    const y = x.slice(start);
    for (let i = 0; i < rise; i++) y[i]! *= Math.sin((Math.PI / 2) * (i / rise)) ** 2;
    return y;
  });
  joins.set(job, r);
  return { ch: cut, loop: [s - start, e - start] };
}
const joins = new Map<Job, number>();
/**
 * Opus doesn't write the two ends of a loop quite alike, and a bare step there
 * ticks on a soft horn. Any point this far past the first choice loops just as
 * well, so take the one where the encoded ends agree best.
 */
const SLIDE = 0.02;
function settleSeam(got: Ch, [s, e]: [number, number]): [number, number] {
  let best = 0, least = Infinity;
  for (let d = 1; d < SLIDE * RATE; d++) {
    let m = 0;
    for (const x of got) m += (x[s + d]! - x[e + d]!) ** 2 + (x[s + d - 1]! - x[e + d - 1]!) ** 2;
    if (m < least) [least, best] = [m, d];
  }
  return [s + best, e + best];
}

/** A note that ends by itself. */
function strike(src: Ch, job: Job): Shaped {
  const env = envelope(src, 0.01);
  const swell = job.art === "swell";
  let top = 0;
  const near = swell ? env.length : Math.min(env.length, Math.floor((0.6 * RATE) / HOP));
  for (let b = 0; b < near; b++) if (env[b]! > env[top]!) top = b;
  const peak = db(env[top]!);
  let start: number;
  if (swell) start = Math.max(0, top * HOP - Math.round(2.6 * RATE));
  else {
    let b = top;
    const first = env.findIndex((p) => db(p) > peak - 6);
    b = first;
    while (b > 0 && db(env[b]!) > peak - 32) b--;
    start = Math.max(b * HOP, first * HOP - Math.round(0.05 * RATE));
  }
  const floor = job.art === "spic" || job.art === "stac" ? 40 : 50;
  const wide = envelope(src, 0.05);
  let stop = top;
  while (stop < wide.length && db(wide[stop]!) > peak - floor) stop++;
  const n = Math.min(Math.round((job.keep ?? 2) * RATE), src[0]!.length - start, Math.max(Math.round(0.25 * RATE), stop * HOP - start));
  const out = Math.floor(n * (swell ? 0.35 : 0.45));
  const rise = swell ? Math.round(0.25 * RATE) : 48;
  return {
    ch: src.map((x) => {
      const y = x.slice(start, start + n);
      for (let i = 0; i < rise; i++) y[i]! *= Math.sin((Math.PI / 2) * (i / rise)) ** 2;
      for (let i = 0; i < out; i++) y[n - out + i]! *= Math.cos((Math.PI / 2) * (i / out)) ** 2;
      return y;
    }),
  };
}

// ---------------------------------------------------------------- one zone

/** Rooms and microphones differ note by note here. A clarinet's registers differ too, but that's the clarinet. */
const VOICED = new Set(["violins", "violas", "celli", "basses"]);

const NAMES = ["c", "cs", "d", "ds", "e", "f", "fs", "g", "gs", "a", "as", "b"];
const nameOf = (m: number): string => `${NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;

async function build(job: Job): Promise<OrchestraZone> {
  const long = job.art === "sus" || job.art === "roll";
  let src = await decode(join(BASE, job.src), job.hiss ? "volume=30dB,afftdn=nr=14:nf=-45:tn=1" : undefined);
  if (!job.stereo) src = one(src);
  const hz = 440 * 2 ** ((job.midi - 69) / 12);
  highpass(src, Math.max(25, Math.min(110, hz * 0.7)));
  if (job.from) {
    const other = one(await decode(join(BASE, job.from.other)));
    highpass(other, 30);
    src = morph(src, job.from.midi, other, job.from.otherMidi, job.midi);
  }
  if (long && VOICED.has(job.inst)) {
    const row = jobs.filter((j) => j.inst === job.inst && j.art === job.art && j.vel === job.vel).sort((a, b) => a.midi - b.midi);
    const i = row.indexOf(job);
    const beside = await Promise.all([row[i - 1], row[i + 1]].filter((j) => j !== undefined).map(async (j) => {
      const ch = await decode(join(BASE, j.src));
      return { ch: job.stereo ? ch : one(ch), midi: j.midi };
    }));
    src = voice(src, job.midi, beside);
  }
  const shaped = long ? hold(src, job) : strike(src, job);
  const { ch } = shaped;
  if (ch.length === 2 && shaped.loop) {
    // The players sat where they sat, but a tune shouldn't jump from ear to ear.
    const [l, r] = ch.map((x) => power([x], ...shaped.loop!));
    const g = (r! / l!) ** 0.25;
    ch.forEach((x, c) => { for (let i = 0; i < x.length; i++) x[i]! *= c ? 1 / g : g; });
  }
  let peak = 0;
  for (const x of ch) for (const v of x) peak = Math.max(peak, Math.abs(v));
  // Opus overshoots a little, so leave it room. `level` says how loud it came out.
  for (const x of ch) for (let i = 0; i < x.length; i++) x[i]! *= 0.8 / Math.max(peak, 1e-6);

  const file = `${job.inst}-${job.art}-${nameOf(job.midi)}-${Math.round(job.vel * 100)}${job.take ? `-${job.take}` : ""}.ogg`;
  const tmp = join(OUT, `.${file}.wav`);
  await Bun.write(tmp, wav(ch[0]!, ch[1] ?? ch[0]!, RATE));
  // Both channels are the same in a mono one, and ffmpeg's own mixdown would turn it up or down.
  const mono = ch.length === 1 ? ["-af", "pan=mono|c0=c0"] : [];
  await run(["ffmpeg", "-v", "error", "-y", "-i", tmp, ...mono, "-c:a", "libopus", "-b:a", `${KBPS * ch.length}k`, "-vbr", "on", "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", join(OUT, file)]);
  await unlink(tmp);

  // What actually shipped.
  const [l, r] = await decode(join(OUT, file), ch.length === 1 ? "pan=stereo|c0=c0|c1=c0" : undefined);
  const got = ch.length === 1 ? [l!] : [l!, r!];
  const loop = shaped.loop && settleSeam(got, shaped.loop);
  const env = envelope(got, 0.02);
  const level = loop ? db(power(got, loop[0], loop[1])) : db(power(got, 0, Math.min(got[0]!.length, 0.4 * RATE)));
  const steady = loop ? level : db(Math.max(...env));
  const ready = env.findIndex((p) => db(p) >= steady - 6) * HOP;
  const partials: [number, number] = job.partials ?? (job.midi < 48 ? [2, 8] : job.midi < 60 ? [1, 6] : [1, 4]);
  let root = job.midi;
  if (job.inst !== "cymbal") {
    const a = loop ? loop[0] : ready + Math.round((job.inst === "timpani" ? 0.12 : 0.03) * RATE);
    const n = loop ? loop[1] - loop[0] : Math.min(got[0]!.length - a, Math.round((job.art === "spic" || job.art === "stac" ? 0.3 : 0.9) * RATE));
    root = pitch(got, job.midi, a, n, partials, long);
    if (got.length === 2 && long) root = (root + pitch([got[1]!], job.midi, a, n, partials, true)) / 2;
  }
  const zone: OrchestraZone = {
    file, inst: job.inst, art: job.art, root: Math.round(root * 1000) / 1000, vel: job.vel, take: job.take,
    level: Math.round(level * 10) / 10, ready: Math.round((ready / RATE) * 1000) / 1000,
  };
  if (loop) zone.loop = [loop[0] / RATE, loop[1] / RATE].map((t) => Math.round(t * 1e6) / 1e6) as [number, number];
  if (job.art === "swell") {
    let top = 0;
    const e = envelope(got, 0.1);
    e.forEach((p, b) => { if (p > e[top]!) top = b; });
    zone.peak = Math.round((top * HOP) / RATE * 100) / 100;
  }
  const join_ = joins.get(job);
  console.error(`${file.padEnd(28)} ${(got[0]!.length / RATE).toFixed(2)}s x${ch.length}  ${((root - job.midi) * 100).toFixed(0).padStart(4)} cents  ${zone.level.toFixed(1)} dB  ready ${zone.ready.toFixed(3)}${loop ? `  loop ${zone.loop!.map((t) => t.toFixed(2)).join("-")} alike ${join_!.toFixed(2)}` : ""}`);
  return zone;
}

// ---------------------------------------------------------------- all of them

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "--list") {
    const files = new Set(jobs.flatMap((j) => (j.from ? [j.src, j.from.other] : [j.src])));
    console.log(["/LICENSE", ...[...files].map((f) => `/${f}`)].join("\n"));
    process.exit(0);
  }
  const shard = process.env.ORCHESTRA_SHARD?.split("/").map(Number);
  const wanted = jobs.filter((j) => args.length === 0 || args.includes(j.inst) || args.includes(`${j.inst}-${j.art}`));
  if (shard) {
    const zones: OrchestraZone[] = [];
    for (let i = shard[0]!; i < wanted.length; i += shard[1]!) zones.push(await build(wanted[i]!));
    console.log(JSON.stringify(zones));
    process.exit(0);
  }
  const missing = wanted.filter((j) => !existsSync(join(BASE, j.src)));
  if (missing.length) throw new Error(`not fetched, see the top of this file:\n${missing.map((j) => j.src).join("\n")}`);
  await mkdir(OUT, { recursive: true });
  const N = 3;
  const parts = await Promise.all(Array.from({ length: N }, async (_, i) => {
    const p = Bun.spawn(["bun", import.meta.path, ...args], { env: { ...process.env, ORCHESTRA_SHARD: `${i}/${N}` }, stderr: "inherit" });
    const text = await new Response(p.stdout).text();
    if ((await p.exited) !== 0) throw new Error(`part ${i} failed`);
    return JSON.parse(text) as OrchestraZone[];
  }));
  const at_ = join(OUT, "pack.json");
  const kept: OrchestraZone[] = args.length && existsSync(at_) ? (await Bun.file(at_).json()).zones.filter((z: OrchestraZone) => !wanted.some((j) => j.inst === z.inst && j.art === z.art)) : [];
  const order = (z: OrchestraZone): number => jobs.findIndex((j) => j.inst === z.inst && j.art === z.art);
  const zones = [...kept, ...parts.flat()].sort((a, b) => order(a) - order(b) || a.vel - b.vel || a.root - b.root || a.take - b.take);
  await Bun.write(at_, `${JSON.stringify({
    id: "orchestra", rate: RATE,
    source: "VSCO 2: Community Edition, trimmed, looped and levelled for this project",
    author: "Sam Gossner and Simon Dalzell (Versilian Studios), samples cut by Elan Hickler",
    url: "https://github.com/sgossner/VSCO-2-CE",
    licence: "CC0 1.0, https://github.com/sgossner/VSCO-2-CE/blob/master/LICENSE",
    zones,
  }, null, 1)}\n`);
  const live = new Set(zones.map((z) => z.file));
  let bytes = 0;
  for (const f of await readdir(OUT)) {
    if (f.endsWith(".ogg") && !live.has(f)) await unlink(join(OUT, f));
    else if (f.endsWith(".ogg")) bytes += Bun.file(join(OUT, f)).size;
  }
  console.log(`orchestra: ${zones.length} files, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
}
