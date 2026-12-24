/**
 * bun lab/ears.ts <render.wav> [more.wav ...]     (needs the .json beside each)
 *
 * What someone with ears would tell you in a minute, worked out the long way.
 * One column per render, so anything can sit beside v1 and be compared.
 * Draws <render>.png: spectrogram, the notes that were meant, the text above.
 */
import type { Gesture, Note, ReplyEvent, Stroke } from "../src/core/types";
import { Fft } from "./fft";

const N = 4096;

interface Heard {
  l: Float32Array;
  r: Float32Array;
  rate: number;
}

export function readWav(bytes: ArrayBuffer): Heard {
  const v = new DataView(bytes);
  const rate = v.getUint32(24, true);
  const n = Math.floor(v.getUint32(40, true) / 6);
  const b = new Uint8Array(bytes);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const s24 = (p: number): number => ((b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16)) << 8) / 2147483648;
  for (let i = 0; i < n; i++) {
    l[i] = s24(44 + i * 6);
    r[i] = s24(47 + i * 6);
  }
  return { l, r, rate };
}

/** Beating between partials, after Vassilakis. A fifth is ~0, a semitone is not. */
export function roughness(peaks: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < peaks.length; i++) {
    for (let j = i + 1; j < peaks.length; j++) {
      const [f1, a1] = peaks[i]!;
      const [f2, a2] = peaks[j]!;
      const lo = Math.min(f1, f2);
      const d = Math.abs(f1 - f2);
      const s = 0.24 / (0.0207 * lo + 18.96);
      const m = Math.min(a1, a2);
      const M = Math.max(a1, a2);
      sum += Math.pow(m * M, 0.1) * 0.5 * Math.pow((2 * m) / (m + M), 3.11) * (Math.exp(-3.5 * s * d) - Math.exp(-5.75 * s * d));
    }
  }
  return sum;
}

export function peaksOf(mag: Float32Array, rate: number, floor: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 3; i < mag.length - 2; i++) {
    const m = mag[i]!;
    if (m < floor || m <= mag[i - 1]! || m < mag[i + 1]!) continue;
    const a = Math.log(mag[i - 1]! + 1e-12);
    const b = Math.log(m + 1e-12);
    const c = Math.log(mag[i + 1]! + 1e-12);
    out.push([((i + (0.5 * (a - c)) / (a - 2 * b + c)) * rate) / (mag.length * 2), m]);
  }
  return out.sort((x, y) => y[1] - x[1]).slice(0, 24);
}

const pct = (xs: readonly number[], p: number): number => {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
};
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const dev = (xs: readonly number[]): number => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
export const name = (m: number): string => `${NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;

/** Everything knowable without hearing a sample. */
export function notesLayer(gestures: readonly Gesture[], events: readonly ReplyEvent[]): Record<string, number> {
  const notes = gestures.filter((g): g is Note => g.type === "note").sort((a, b) => a.at - b.at);
  const times = new Set(events.map((e) => e.at.toFixed(3)));
  const lag = notes.map((n) => n.at - n.cause);
  // The first note of each cause is the one the ear ties to the text.
  const firsts = new Map<number, number>();
  for (const n of notes) firsts.set(n.cause, Math.min(firsts.get(n.cause) ?? Infinity, n.at - n.cause));
  const onsets: number[] = [];
  for (const n of notes) if (n.at - (onsets[onsets.length - 1] ?? -1) > 0.03) onsets.push(n.at);
  let peak = 0;
  for (let i = 0; i < onsets.length; i++) {
    let j = i;
    while (j < onsets.length && onsets[j]! < onsets[i]! + 1) j++;
    peak = Math.max(peak, j - i);
  }
  const top = notes.filter((n) => n.role === "lead");
  const tune = (top.length > 4 ? top : notes).map((n) => n.midi);
  const steps = tune.slice(1).map((m, i) => m - tune[i]!);
  const span = (notes.at(-1)?.at ?? 0) - (notes[0]?.at ?? 0);
  const gaps = onsets.slice(1).map((t, i) => t - onsets[i]!);
  // How soon does a run of four intervals come back exactly?
  const seen = new Map<string, number>();
  const back: number[] = [];
  for (let i = 3; i < tune.length; i++) {
    const key = [tune[i]! - tune[i - 1]!, tune[i - 1]! - tune[i - 2]!, tune[i - 2]! - tune[i - 3]!].map((x) => x.toFixed(0)).join();
    if (seen.has(key)) back.push(1);
    else back.push(0);
    seen.set(key, i);
  }
  const strokes = events.filter((e): e is Stroke => e.type === "stroke");
  return {
    notes: notes.length,
    "notes per stroke": notes.length / Math.max(1, strokes.length),
    "onsets a second": onsets.length / Math.max(0.1, span),
    "busiest second": peak,
    "lag median ms": pct(lag, 0.5) * 1000,
    "first note p95 ms": pct([...firsts.values()], 0.95) * 1000,
    "latest after cause ms": Math.max(...lag) * 1000,
    "notes without cause": notes.filter((n) => !times.has(n.cause.toFixed(3)) || n.at < n.cause - 1e-6).length,
    lowest: Math.min(...notes.map((n) => n.midi)),
    highest: Math.max(...notes.map((n) => n.midi)),
    "pitch classes": new Set(notes.map((n) => ((Math.round(n.midi) % 12) + 12) % 12)).size,
    "touch spread": dev(notes.map((n) => n.vel)),
    "longest rest s": Math.max(0, ...gaps),
    "gap unevenness": dev(gaps) / Math.max(1e-6, mean(gaps)),
    "tune steps %": (100 * steps.filter((s) => Math.abs(s) <= 2.5 && Math.abs(s) > 0).length) / Math.max(1, steps.length),
    "tune leaps %": (100 * steps.filter((s) => Math.abs(s) > 5.5).length) / Math.max(1, steps.length),
    "figures said again %": 100 * mean(back),
  };
}

export function soundLayer({ l, r, rate }: Heard): { numbers: Record<string, number>; frames: Float32Array[]; rough: number[]; rms: number[] } {
  const fft = new Fft(N);
  const hop = Math.floor(rate * 0.05);
  const mid = l.map((x, i) => (x + r[i]!) / 2);
  const frames: Float32Array[] = [];
  const rough: number[] = [];
  const level: number[] = [];
  const total = new Float64Array(N / 2);
  for (let at = 0; at + N < mid.length; at += hop) {
    const mag = new Float32Array(N / 2);
    fft.mag(mid, at, mag);
    frames.push(mag);
    let e = 0;
    for (let i = at; i < at + hop; i++) e += (l[i]! ** 2 + r[i]! ** 2) / 2;
    level.push(10 * Math.log10(e / hop + 1e-12));
    let top = 0;
    for (const m of mag) top = Math.max(top, m);
    // Relative to the loudest partial, so quiet music isn't smooth for free.
    rough.push(top > 1e-4 ? roughness(peaksOf(mag, rate, top * 0.02).map(([f, a]) => [f, a / top])) : 0);
    for (let i = 0; i < mag.length; i++) total[i]! += mag[i]! ** 2;
  }
  const band = (lo: number, hi: number): number => {
    let s = 0;
    for (let i = Math.floor((lo * N) / rate); i < Math.min(total.length, (hi * N) / rate); i++) s += total[i]!;
    return s;
  };
  const all = band(20, 20000);
  const share = (lo: number, hi: number): number => 10 * Math.log10(band(lo, hi) / all + 1e-12);
  let weighted = 0;
  for (let i = 1; i < total.length; i++) weighted += total[i]! * ((i * rate) / N);
  // A click is a jump the samples around it don't explain.
  let clicks = 0;
  let calm = 1e-4;
  for (let i = 2; i < mid.length; i++) {
    const d = Math.abs(mid[i]! - 2 * mid[i - 1]! + mid[i - 2]!);
    if (d > calm * 14 && d > 0.004) {
      clicks++;
      i += 480;
    }
    calm += (d - calm) * 0.002;
    calm = Math.max(calm, 1e-4);
  }
  let lr = 0;
  let ll = 0;
  let rr = 0;
  for (let i = 0; i < l.length; i++) {
    lr += l[i]! * r[i]!;
    ll += l[i]! ** 2;
    rr += r[i]! ** 2;
  }
  const loud = level.map((v, i) => [v, rough[i]!] as const).filter(([v]) => v > -60);
  const quiet = level.filter((v) => v <= -60).length;
  return {
    frames,
    rough,
    rms: level,
    numbers: {
      "roughness median": pct(loud.map((x) => x[1]), 0.5),
      "roughness p95": pct(loud.map((x) => x[1]), 0.95),
      "bright: centroid Hz": weighted / all,
      "under 120 Hz dB": share(20, 120),
      "mud 120-350 Hz dB": share(120, 350),
      "over 5 kHz dB": share(5000, 20000),
      "clicks?": clicks,
      "left-right match": lr / Math.sqrt(ll * rr + 1e-18),
      "silence %": (100 * quiet) / level.length,
      "level spread dB": pct(level.filter((v) => v > -60), 0.95) - pct(level.filter((v) => v > -60), 0.1),
    },
  };
}

export async function loudness(file: string): Promise<Record<string, number>> {
  const p = Bun.spawn(["ffmpeg", "-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { stderr: "pipe", stdout: "ignore" });
  const text = await new Response(p.stderr).text();
  const tail = text.slice(text.lastIndexOf("Summary"));
  const get = (re: RegExp): number => Number(re.exec(tail)?.[1] ?? NaN);
  const short = [...text.matchAll(/ S:\s*(-?[\d.]+)/g)].map((m) => Number(m[1]));
  return { "loudness LUFS": get(/I:\s*(-?[\d.]+) LUFS/), "loudest 3s LUFS": Math.max(...short), "range LU": get(/LRA:\s*(-?[\d.]+)/), "true peak dBFS": get(/Peak:\s*(-?[\d.]+)/) };
}

/* ---- the picture ------------------------------------------------------- */

// 3x5 digits, one octal row each.
const DIGITS: Record<string, number[]> = {
  "0": [7, 5, 5, 5, 7], "1": [2, 6, 2, 2, 7], "2": [7, 1, 7, 4, 7], "3": [7, 1, 7, 1, 7], "4": [5, 5, 7, 1, 1],
  "5": [7, 4, 7, 1, 7], "6": [7, 4, 7, 5, 7], "7": [7, 1, 2, 2, 2], "8": [7, 5, 7, 5, 7], "9": [7, 5, 7, 1, 7],
  k: [4, 5, 6, 5, 5], s: [3, 4, 2, 1, 6], C: [7, 4, 4, 4, 7],
};

class Sheet {
  readonly px: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.px = new Uint8Array(w * h * 3).fill(12);
  }
  dot(x: number, y: number, c: readonly number[], a = 1): void {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const p = (y * this.w + x) * 3;
    for (let k = 0; k < 3; k++) this.px[p + k] = this.px[p + k]! * (1 - a) + c[k]! * a;
  }
  box(x: number, y: number, w: number, h: number, c: readonly number[], a = 1): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.dot(x + i, y + j, c, a);
  }
  text(x: number, y: number, s: string, c: readonly number[], k = 2): void {
    for (const ch of s) {
      const g = DIGITS[ch];
      if (g) for (let r = 0; r < 5; r++) for (let q = 0; q < 3; q++) if (g[r]! & (4 >> q)) this.box(x + q * k, y + r * k, k, k, c);
      x += 4 * k;
    }
  }
}

const PLACE_COLOUR: Record<string, readonly number[]> = {
  thinking: [120, 110, 170], prose: [220, 220, 220], heading: [255, 200, 90], list: [120, 210, 255],
  quote: [180, 180, 140], table: [255, 140, 200], code: [140, 240, 140], tool: [240, 150, 90],
};
const ROLE_COLOUR: Record<string, readonly number[]> = { lead: [255, 90, 70], inner: [90, 200, 255], bass: [255, 210, 80], color: [190, 140, 255] };

async function draw(file: string, sound: ReturnType<typeof soundLayer>, gestures: Gesture[], events: ReplyEvent[], rate: number): Promise<void> {
  const W = 1600;
  const TOP = 70;
  const SPEC = 620;
  const LOW = 130;
  const s = new Sheet(W, TOP + SPEC + LOW);
  const seconds = sound.frames.length * 0.05;
  const X = (t: number): number => 40 + ((W - 50) * t) / seconds;
  const Y = (f: number): number => TOP + SPEC - (SPEC * Math.log(f / 50)) / Math.log(8000 / 50);
  for (let x = 40; x < W - 10; x++) {
    const frame = sound.frames[Math.min(sound.frames.length - 1, Math.floor(((x - 40) / (W - 50)) * sound.frames.length))]!;
    for (let y = 0; y < SPEC; y++) {
      const f = 50 * Math.pow(160, (SPEC - y) / SPEC);
      const b = (f * N) / rate;
      const i = Math.floor(b);
      const m = Math.max(frame[i]! + (frame[i + 1]! - frame[i]!) * (b - i), 1e-9);
      const v = Math.max(0, Math.min(1, (20 * Math.log10(m) + 95) / 65));
      s.dot(x, TOP + y, [255 * v ** 1.6, 200 * v ** 2.4, 60 + 150 * v * (1 - v) * 2 + 80 * v ** 3]);
    }
  }
  for (const f of [100, 200, 500, 1000, 2000, 5000]) {
    s.box(36, Y(f), W, 1, [255, 255, 255], 0.13);
    s.text(2, Y(f) - 5, f >= 1000 ? `${f / 1000}k` : String(f), [170, 170, 170]);
  }
  for (let t = 0; t < seconds; t += seconds > 60 ? 10 : seconds > 25 ? 5 : 1) {
    s.box(X(t), TOP, 1, SPEC + LOW, [255, 255, 255], 0.13);
    s.text(X(t) + 3, TOP + SPEC + LOW - 14, String(t), [170, 170, 170]);
  }
  for (const g of gestures) {
    if (g.type === "damp") {
      s.box(X(g.at), TOP, 2, SPEC, [255, 255, 255], 0.35);
      continue;
    }
    const y = Y(440 * 2 ** ((g.midi - 69) / 12));
    const len = Math.max(6, Math.min(X(g.at + Math.min(g.hold, 0.6)) - X(g.at), 60));
    s.box(X(g.at), y - 1, len, 3, ROLE_COLOUR[g.role]!, 0.35 + 0.65 * g.vel);
    s.box(X(g.at), y - 4, 2, 9, ROLE_COLOUR[g.role]!);
  }
  for (const e of events) {
    if (e.type === "stroke") {
      const h = 6 + 14 * Math.min(1, Math.log10(1 + e.chars) / 2.5);
      s.box(X(e.at), 44 - h, 3, h, PLACE_COLOUR[e.place]!);
      if (e.stop === "sentence") s.box(X(e.at) - 1, 50, 5, 5, [255, 255, 255]);
      if (e.stop === "question") s.box(X(e.at) - 2, 48, 7, 14, [255, 80, 200]);
      if (e.opens) s.box(X(e.at), 8, 2, 50, PLACE_COLOUR[e.place]!, 0.6);
    } else s.box(X(e.at), 4, 3, 60, e.type === "end" ? [255, 60, 60] : [80, 255, 120]);
  }
  sound.rms.forEach((v, i) => s.box(X(i * 0.05), TOP + SPEC + 60 - Math.max(0, (v + 70) * 0.9), 2, 2, [240, 240, 240]));
  sound.rough.forEach((v, i) => s.box(X(i * 0.05), TOP + SPEC + 108 - Math.min(44, v * 22), 2, 2, [255, 120, 90]));
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${s.w}x${s.h}`, "-i", "-", "-frames:v", "1", "-update", "1", file], { stdin: "pipe" });
  p.stdin.write(s.px);
  await p.stdin.end();
  await p.exited;
}

if (import.meta.main) {
  const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const columns: [string, Record<string, number>][] = [];
  for (const file of files) {
    const base = file.replace(/\.wav$/, "");
    const heard = readWav(await Bun.file(file).arrayBuffer());
    const { events, gestures } = (await Bun.file(`${base}.json`).json()) as { events: ReplyEvent[]; gestures: Gesture[] };
    // JSON has no Infinity.
    const fixed = gestures.map((g) => (g.type === "note" ? { ...g, hold: g.hold ?? Infinity } : g));
    const sound = soundLayer(heard);
    columns.push([base.split("/").pop()!, { ...notesLayer(fixed, events), ...(await loudness(file)), ...sound.numbers }]);
    if (!process.argv.includes("--no-picture")) await draw(`${base}.png`, sound, fixed, events, heard.rate);
  }
  const keys = Object.keys(columns[0]![1]);
  const wide = Math.max(12, ...columns.map(([n]) => n.length + 2));
  console.log("".padEnd(24) + columns.map(([n]) => n.padStart(wide)).join(""));
  for (const k of keys) {
    const cell = (v: number): string => (k === "lowest" || k === "highest" ? name(v) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2));
    console.log(k.padEnd(24) + columns.map(([, c]) => cell(c[k]!).padStart(wide)).join(""));
  }
}
