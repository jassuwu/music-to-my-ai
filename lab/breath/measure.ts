/**
 * What a soft clarinet is made of, read off real ones.
 *
 *   bun lab/breath/measure.ts [--write]
 *
 * University of Iowa Musical Instrument Samples: a Bb and a bass clarinet, one
 * microphone, no room at all, every semitone at pp and mf, gain never touched.
 * Cuts the scales into notes, follows each harmonic through each note, and
 * prints: how strong each harmonic is at each dynamic, how much hiss there is
 * under them, how long a note takes to speak, and how steady it is.
 * --write puts the numbers in src/directions/breath/measured.ts.
 */
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const RATE = 24000;
const H = 24;
const FILES: [who: "bb" | "bass", dyn: "pp" | "mf", file: string, from: number, to: number][] = [
  ["bb", "pp", "BbClar.pp.D3B3", 50, 59], ["bb", "pp", "BbClar.pp.C4B4", 60, 71], ["bb", "pp", "BbClar.pp.C5B5", 72, 83],
  ["bb", "mf", "BbClar.mf.D3B3", 50, 59], ["bb", "mf", "BbClar.mf.C4B4", 60, 71], ["bb", "mf", "BbClar.mf.C5B5", 72, 83],
  ["bass", "pp", "BassClarinet.pp.Db2C2", 37, 48], ["bass", "pp", "BassClarinet.pp.Db3B3", 49, 59], ["bass", "pp", "BassClarinet.pp.C4B4", 60, 71],
  ["bass", "mf", "BassClarinet.mf.Db2Bb2", 37, 46], ["bass", "mf", "BassClarinet.mf.B2Bb3", 47, 58], ["bass", "mf", "BassClarinet.mf.B3Bb4", 59, 70],
];

export async function decode(file: string, rate = RATE): Promise<Float32Array> {
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-ac", "1", "-ar", String(rate), "-"]);
  return new Float32Array(await new Response(p.stdout).arrayBuffer());
}
const dB = (x: number): number => 20 * Math.log10(x + 1e-12);
const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
const med = (x: readonly number[]): number => [...x].sort((a, b) => a - b)[x.length >> 1] ?? NaN;
const mean = (x: readonly number[]): number => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);
const sd = (x: readonly number[]): number => Math.sqrt(mean(x.map((v) => (v - mean(x)) ** 2)));

/** Stretches of sound with silence round them. */
export function cut(x: Float32Array, rate = RATE): [number, number][] {
  const hop = rate / 100;
  const e = Array.from({ length: Math.floor(x.length / hop) }, (_, i) => {
    let s = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) s += x[j]! ** 2;
    return dB(Math.sqrt(s / hop));
  });
  const sorted = [...e].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.08)]!;
  const top = sorted[Math.floor(sorted.length * 0.8)]!;
  const gate = floor + (top - floor) * 0.35;
  const out: [number, number][] = [];
  let on = -1;
  let low = 0;
  for (let i = 0; i < e.length; i++) {
    if (e[i]! > gate) {
      if (on < 0) on = i;
      low = 0;
    } else if (on >= 0 && ++low > 12) {
      if (i - low - on > 60) out.push([on * hop, (i - low) * hop]);
      on = -1;
    }
  }
  if (on >= 0) out.push([on * hop, e.length * hop]);
  return out;
}

/**
 * One harmonic, brought down to zero and smoothed: strength and phase every
 * 5 ms. Two running averages of `width` seconds, so it costs the same however
 * wide they are.
 */
export function follow(x: Float32Array, from: number, to: number, f: number, rate = RATE, width = 0.025): { a: number[]; p: number[] } {
  const w = Math.max(2, Math.round(width * rate));
  const hop = Math.floor(rate * 0.005);
  const n = to - from + 2 * w;
  let re = new Float64Array(n);
  let im = new Float64Array(n);
  const step = (2 * Math.PI * f) / rate;
  let c = Math.cos(step * (from - w));
  let s = Math.sin(step * (from - w));
  const cs = Math.cos(step);
  const sn = Math.sin(step);
  for (let i = 0; i < n; i++) {
    const v = x[from - w + i] ?? 0;
    re[i] = v * c;
    im[i] = -v * s;
    [c, s] = [c * cs - s * sn, s * cs + c * sn];
  }
  const smooth = (y: Float64Array): Float64Array<ArrayBuffer> => {
    const out = new Float64Array(n);
    const h = w >> 1;
    let sum = 0;
    for (let i = 0; i < n + h; i++) {
      if (i < n) sum += y[i]!;
      if (i - w >= 0) sum -= y[i - w]!;
      if (i - h >= 0) out[i - h] = sum / w;
    }
    return out;
  };
  re = smooth(smooth(re));
  im = smooth(smooth(im));
  const a: number[] = [];
  const p: number[] = [];
  for (let i = w; i < n - w; i += hop) {
    a.push(2 * Math.hypot(re[i]!, im[i]!));
    p.push(Math.atan2(im[i]!, re[i]!));
  }
  return { a, p };
}

/** Which note it is, to a fiftieth of a semitone or so. Only looks, never assumes. */
function pitch(x: Float32Array, from: number, to: number, lo: number, hi: number): number {
  const at = (from + to) >> 1;
  const score = (m: number, w: number): number => {
    let v = 0;
    for (const [k, by] of [[1, 1], [3, 0.6]] as const) {
      let re = 0;
      let im = 0;
      const s = (2 * Math.PI * hz(m) * k) / RATE;
      for (let i = -w; i < w; i++) {
        const q = (x[at + i] ?? 0) * (0.5 + 0.5 * Math.cos((Math.PI * i) / w));
        re += q * Math.cos(s * i);
        im += q * Math.sin(s * i);
      }
      v += by * Math.hypot(re, im);
    }
    return v;
  };
  const best = (a: number, b: number, step: number, w: number): number => {
    let top = -1;
    let is = a;
    for (let m = a; m <= b + 1e-9; m += step) {
      const v = score(m, w);
      if (v > top) [top, is] = [v, m];
    }
    return is;
  };
  const near = best(lo - 1.5, hi + 1.5, 0.2, Math.round(0.05 * RATE));
  const closer = best(near - 0.3, near + 0.3, 0.03, Math.round(0.15 * RATE));
  return best(closer - 0.04, closer + 0.04, 0.004, Math.round(0.4 * RATE));
}

export interface Tone {
  who: string; dyn: string; midi: number; tuned: number; level: number; harmonics: number[];
  hiss: number; speak: number; speak3: number; speak7: number; stop: number; cents: number; shake: number; seconds: number;
}

export async function measure([who, dyn, file, lo, hi]: (typeof FILES)[number]): Promise<Tone[]> {
  const x = await decode(join(ROOT, ".cache/iowa", `${file}.aiff`));
  const notes = cut(x);
  const want = hi - lo + 1;
  if (notes.length !== want) console.error(`${file}: ${notes.length} notes, expected ${want}`);
  const tones = notes.filter(([from, to]) => to - from > RATE).map(([from, to]): Tone => {
    const tuned = pitch(x, from, to, lo, hi);
    const f = hz(tuned);
    const a = Math.floor(from + (to - from) * 0.3);
    const b = Math.min(Math.floor(from + (to - from) * 0.7), a + Math.floor(1.2 * RATE));
    const steady: number[] = [];
    let cents: number[] = [];
    let shake: number[] = [];
    let whole = 0;
    for (let s = a; s < b; s++) whole += x[s]! ** 2;
    whole /= b - a;
    let voiced = 0;
    for (let k = 1; k <= H; k++) {
      if (k * f > RATE * 0.46) {
        steady.push(-120);
        continue;
      }
      const t = follow(x, a, b, k * f, RATE, 0.04);
      const amp = med(t.a);
      steady.push(dB(amp));
      voiced += mean(t.a.map((v) => v * v)) / 2;
      if (k === 1) {
        // Slow wander only: what the breath and the lip do.
        cents = t.p.slice(4).map((p, j) => {
          let d = p - t.p[j]!;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          return (1731 * d) / (2 * Math.PI * 0.02) / f;
        });
        shake = t.a.map(dB);
      }
    }
    // Hiss: what's left between the harmonics, on average, per hertz, times the band.
    let between = 0;
    let n = 0;
    for (let k = 1.5; k * f < 6000; k += 1) {
      const t = follow(x, a, b, k * f, RATE, 0.05);
      between += mean(t.a.map((v) => v * v)) / 2;
      n++;
    }
    const perBand = between / Math.max(1, n);
    const hiss = 10 * Math.log10((perBand * (6000 / 30)) / whole + 1e-12);
    // The takes have some empty tape at each end, so look for the note itself.
    const rise = (k: number): number => {
      const t = follow(x, Math.max(0, from - RATE * 0.05), a, k * f, RATE, Math.max(0.006, 1.2 / f));
      const top = 10 ** (steady[k - 1]! / 20);
      const t2 = t.a.findIndex((v) => v > 0.7 * top);
      let t1 = t2;
      while (t1 > 0 && t.a[t1]! > 0.1 * top) t1--;
      return (t2 - t1) * 5;
    };
    const tail = follow(x, b, Math.min(x.length, to + Math.floor(RATE * 0.4)), f, RATE, Math.max(0.006, 1.2 / f));
    const top = 10 ** (steady[0]! / 20);
    const t1 = tail.a.findLastIndex((v) => v > 0.7 * top);
    let t2 = t1;
    while (t2 < tail.a.length - 1 && tail.a[t2]! > 0.1 * top) t2++;
    return {
      who, dyn, midi: Math.round(tuned), tuned, level: 10 * Math.log10(whole), harmonics: steady.map((v) => v - dB(Math.sqrt(2 * whole))),
      hiss, speak: rise(1), speak3: rise(3), speak7: rise(7), stop: (t2 - t1) * 5, cents: sd(cents), shake: sd(shake), seconds: (to - from) / RATE,
    };
  });
  // Someone breathing in isn't a note.
  return tones.filter((t) => t.level > -60);
}

if (import.meta.main) {
  const kept = (i: number): string => join(ROOT, ".cache/iowa", `tones-${i}.json`);
  const only = process.argv[2];
  if (only?.match(/^\d+$/)) {
    await Bun.write(kept(Number(only)), JSON.stringify(await measure(FILES[Number(only)]!)));
    process.exit(0);
  }
  for (let i = 0; i < FILES.length; i += 3) {
    await Promise.all(
      [0, 1, 2].map(async (j) => {
        if (!(await Bun.file(kept(i + j)).exists())) await Bun.spawn(["bun", import.meta.path, String(i + j)], { stderr: "inherit" }).exited;
      }),
    );
  }
  const tones = (await Promise.all(FILES.map((_, i) => Bun.file(kept(i)).json()))).flat() as Tone[];
  console.log("who  dyn midi tuned  level | h1..h10 dB | hiss | ms to speak h1 h3 h7 | stop | cents shake dB");
  for (const t of tones) {
    console.log(
      `${t.who.padEnd(4)} ${t.dyn} ${t.midi} ${t.tuned.toFixed(2)} ${t.level.toFixed(1).padStart(6)} | ${t.harmonics.slice(0, 10).map((v) => v.toFixed(0).padStart(4)).join("")} | ${t.hiss.toFixed(0)} | ${t.speak} ${t.speak3} ${t.speak7} | ${t.stop} | ${t.cents.toFixed(1)} ${t.shake.toFixed(2)} ${t.seconds.toFixed(1)}s`,
    );
  }
  if (process.argv.includes("--write")) {
    // Low notes from the bass clarinet, high ones from the Bb, and where both
    // can play, a walk from one to the other.
    const row = (midi: number, dyn: string): number[] => {
      const share = Math.max(0, Math.min(1, (midi - 50) / 8));
      const get = (who: string): Tone | undefined => tones.find((t) => t.who === who && t.dyn === dyn && t.midi === midi && t.harmonics[0]! > -15);
      const [low, high] = [get("bass"), get("bb")];
      if (!low || !high) return (low ?? high)?.harmonics ?? [];
      return low.harmonics.map((v, k) => v + (high.harmonics[k]! - v) * share);
    };
    const lines: string[] = [];
    for (let midi = 37; midi <= 83; midi++) {
      const [pp, mf] = [row(midi, "pp"), row(midi, "mf")];
      const show = (x: number[]): string => `[${x.map((v) => Math.max(-90, Math.round(v))).join(",")}]`;
      if (pp.length && mf.length) lines.push(`  { midi: ${midi}, pp: ${show(pp)}, mf: ${show(mf)} },`);
    }
    await Bun.write(
      join(ROOT, "src/directions/breath/measured.ts"),
      `/**
 * Written by lab/breath/measure.ts. Don't edit.
 *
 * How strong each of the first 24 harmonics of a clarinet is, dB, at every
 * semitone, blown pp and mf. Measured, not sampled: there is no audio in here.
 *
 * Source   University of Iowa Musical Instrument Samples, Bb clarinet and bass
 *          clarinet, recorded in an anechoic chamber
 * Author   Lawrence Fritts, Electronic Music Studios, University of Iowa
 * Link     https://theremin.music.uiowa.edu/MIS.html
 * Licence  "freely available on this website and may be downloaded and used for
 *          any projects, without restrictions"
 */
export const MEASURED: readonly { readonly midi: number; readonly pp: readonly number[]; readonly mf: readonly number[] }[] = [
${lines.join("\n")}
];
`,
    );
  }
}
