/**
 * bun src/directions/raga/lab/measure.ts [reply ...] [--hour 10] [--seed 1] [--site pace] [--near 1] [--wav]
 *
 * Loudness to ITU-R BS.1770-4, gated; true peak at four times the rate; where
 * the energy sits; processor time, not wall time, because the Mac is shared.
 */
import { parseArgs } from "node:util";
import { AT_HAND, type Note } from "../../../core/types";
import { compose, render } from "../../../stage/perform";
import { events, recording } from "../../../../lab/streams";
import { wav } from "../../../../lab/wav";
import { raga } from "..";

export interface Sums {
  readonly lufs: number;
  /** Loudest 400 ms. */
  readonly moment: number;
  readonly peak: number;
  readonly bands: readonly number[];
  readonly over5k: number;
  readonly width: number;
}

/** Shelf and high-pass of BS.1770, worked out for any rate. */
function weigh(x: Float32Array, rate: number): Float64Array {
  const out = new Float64Array(x.length);
  const run = (src: ArrayLike<number>, b: number[], a: number[]): void => {
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < src.length; i++) {
      const v = src[i]!;
      const y = b[0]! * v + z1;
      z1 = b[1]! * v - a[0]! * y + z2;
      z2 = b[2]! * v - a[1]! * y;
      out[i] = y;
    }
  };
  let K = Math.tan((Math.PI * 1681.974450955533) / rate);
  let Q = 0.7071752369554196;
  const Vh = Math.pow(10, 3.999843853973347 / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  run(x, [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0], [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]);
  K = Math.tan((Math.PI * 38.13547087602444) / rate);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  run(out, [1, -2, 1], [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]);
  return out;
}

export const BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000];

/** In place, radix 2. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const t = re[i]!; re[i] = re[j]!; re[j] = t;
      const u = im[i]!; im[i] = im[j]!; im[j] = u;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const w = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(w * k);
      const s = Math.sin(w * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const x = re[j]! * c - im[j]! * s;
        const y = re[j]! * s + im[j]! * c;
        re[j] = re[i]! - x; im[j] = im[i]! - y;
        re[i] = re[i]! + x; im[i] = im[i]! + y;
      }
    }
  }
}

/** Power spectrum averaged over the whole thing. Bin width is rate/8192. */
export function spectrum(l: Float32Array, r: Float32Array): Float64Array {
  const N = 8192;
  const out = new Float64Array(N / 2);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let at = 0; at + N <= l.length; at += N / 2) {
    for (let i = 0; i < N; i++) {
      const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
      re[i] = l[at + i]! * h;
      im[i] = r[at + i]! * h;
    }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) out[k] = out[k]! + (re[k]! ** 2 + im[k]! ** 2 + re[N - k]! ** 2 + im[N - k]! ** 2) / 2;
  }
  return out;
}

export function measure(l: Float32Array, r: Float32Array, rate: number): Sums {
  const a = weigh(l, rate);
  const b = weigh(r, rate);
  const hop = Math.round(rate * 0.1);
  const steps: number[] = [];
  for (let at = 0; at + hop <= a.length; at += hop) {
    let e = 0;
    for (let i = at; i < at + hop; i++) e += a[i]! ** 2 + b[i]! ** 2;
    steps.push(e / hop);
  }
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= steps.length; i++) blocks.push((steps[i]! + steps[i + 1]! + steps[i + 2]! + steps[i + 3]!) / 4);
  const loud = (e: number): number => -0.691 + 10 * Math.log10(e + 1e-20);
  const mean = (x: readonly number[]): number => x.reduce((p, q) => p + q, 0) / Math.max(1, x.length);
  const first = blocks.filter((e) => loud(e) > -70);
  const gate = loud(mean(first)) - 10;
  const lufs = loud(mean(first.filter((e) => loud(e) > gate)));

  let top = 0;
  // Four times over, windowed sinc, only where a peak could hide.
  let most = 0;
  for (let i = 0; i < l.length; i++) most = Math.max(most, Math.abs(l[i]!), Math.abs(r[i]!));
  for (const x of [l, r]) {
    for (let i = 8; i < x.length - 9; i++) {
      if (Math.abs(x[i]!) < most * 0.7) continue;
      for (let f = 0; f < 4; f++) {
        let y = 0;
        for (let k = -7; k <= 8; k++) {
          const t = k - f / 4;
          y += x[i + k]! * (t === 0 ? 1 : (Math.sin(Math.PI * t) / (Math.PI * t)) * (0.5 + 0.5 * Math.cos((Math.PI * t) / 8.5)));
        }
        top = Math.max(top, Math.abs(y));
      }
    }
  }

  const p = spectrum(l, r);
  let all = 0;
  let high = 0;
  const bands = BANDS.map(() => 0);
  for (let k = 1; k < p.length; k++) {
    const f = (k * rate) / 8192;
    all += p[k]!;
    if (f > 5000) high += p[k]!;
    const i = BANDS.findIndex((c) => f > c / Math.SQRT2 && f <= c * Math.SQRT2);
    if (i >= 0) bands[i] = bands[i]! + p[k]!;
  }
  let side = 0;
  let mid = 0;
  for (let i = 0; i < l.length; i++) {
    side += (l[i]! - r[i]!) ** 2;
    mid += (l[i]! + r[i]!) ** 2;
  }
  return {
    lufs, moment: loud(Math.max(...blocks)), peak: 20 * Math.log10(top + 1e-12),
    bands: bands.map((e) => 10 * Math.log10(e / all)), over5k: 10 * Math.log10(high / all), width: 10 * Math.log10(side / mid),
  };
}

export async function play(reply: string, o: { hour?: number; seed?: number; site?: string; near?: number; tired?: number } = {}) {
  const rate = 48000;
  const rec = await recording(reply, o.site ? { site: o.site } : {});
  const seed = o.seed ?? 1;
  const scene = { ...AT_HAND, hour: o.hour ?? 10, near: o.near ?? 1, tired: o.tired ?? 0 };
  const gestures = compose(raga.compose(seed), events(rec, 0.5), () => scene);
  const seconds = rec.end.at + 7;
  const t = process.cpuUsage();
  const out = render(raga.build(rate, new Map(), seed), gestures, { rate, from: 0, seconds });
  const cpu = process.cpuUsage(t).user / 1e6;
  return { ...out, gestures, notes: gestures.filter((g): g is Note => g.type === "note"), seconds, cpu, rec };
}

if (import.meta.main) {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: { hour: { type: "string" }, seed: { type: "string" }, site: { type: "string" }, near: { type: "string" }, wav: { type: "boolean" } },
  });
  const num = (s: string | undefined): number | undefined => (s === undefined ? undefined : Number(s));
  for (const reply of positionals.length ? positionals : ["essay"]) {
    const p = await play(reply, { hour: num(o.hour), seed: num(o.seed), site: o.site, near: num(o.near) } as Parameters<typeof play>[1]);
    const m = measure(p.l, p.r, p.rate);
    console.log(
      `${reply.padEnd(9)} ${m.lufs.toFixed(1)} LUFS, loudest 400ms ${m.moment.toFixed(1)}, true peak ${m.peak.toFixed(1)} dBFS, limiter ${p.limited.toFixed(2)}, ` +
      `>5k ${m.over5k.toFixed(0)} dB, side/mid ${m.width.toFixed(0)} dB, ${(p.seconds / p.cpu).toFixed(0)}x\n` +
      `          ${BANDS.map((b, i) => `${b}:${m.bands[i]!.toFixed(0)}`).join(" ")}`,
    );
    if (o.wav) await Bun.write(`.out/raga-${reply}.wav`, wav(p.l, p.r, p.rate));
  }
}
