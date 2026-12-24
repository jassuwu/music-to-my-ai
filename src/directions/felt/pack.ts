/**
 * Cuts the felt pack from the original recordings.
 *
 *   bun src/directions/felt/pack.ts [assets/packs/felt/recipe.json]
 *
 * scripts/pack.ts trims and encodes. These takes need more than that, because
 * they were a bright upright played quietly and we want a felted one:
 *
 *   agree    the two microphones hear some notes in opposite phase and up to
 *            9 dB apart, so a tune would jump from ear to ear and thin out on a
 *            laptop. Each take is lined up and levelled.
 *   hush     the softest takes sit 30 dB above the room. The room goes.
 *   felt     cloth between hammer and string makes the blow longer. A longer
 *            blow is the same string convolved with a wider pulse, so that is
 *            literally what this does: no edge on the attack, no top end.
 *   sustain  the first second falls a little slower, as it does up close.
 *
 * Stored at 24 kHz: there is nothing above 5 kHz to keep, and it halves both
 * the memory and the work of playing it.
 */
import { mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { rms } from "../../../lab/packs";
import { wav } from "../../../lab/wav";
import { pitch } from "./pitch";

interface Take {
  src: string;
  root: number;
  vel: number;
  kind?: "note" | "release" | "noise";
  keep?: number;
}
interface Recipe {
  id: string;
  kbps: number;
  source: string;
  author: string;
  url: string;
  licence: string;
  base: string;
  takes: Take[];
}

const RATE = 24000;
const path = resolve(process.argv[2] ?? "assets/packs/felt/recipe.json");
const recipe: Recipe = await Bun.file(path).json();
const out = dirname(path);
const base = resolve(out, recipe.base);

/** The first seconds, and the last few, which are where the room is on its own. */
async function decode(file: string, seconds: number): Promise<[Float32Array, Float32Array]> {
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-i", file, "-af", `asplit[a][b];[a]atrim=0:${seconds},asetpts=PTS-STARTPTS[c];[b]areverse,atrim=0:1.2,asetpts=PTS-STARTPTS[d];[c][d]concat=n=2:v=0:a=1`, "-f", "f32le", "-ac", "2", "-ar", String(RATE), "-"], { stdout: "pipe" });
  const raw = new Float32Array(await new Response(p.stdout).arrayBuffer());
  const n = raw.length >> 1;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    l[i] = raw[i * 2]!;
    r[i] = raw[i * 2 + 1]!;
  }
  return [l, r];
}

const N = 2048;
const HOP = N / 4;
const WINDOW = Float64Array.from({ length: N }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / N));
const COS = Float64Array.from({ length: N / 2 }, (_, k) => Math.cos((2 * Math.PI * k) / N));
const SIN = Float64Array.from({ length: N / 2 }, (_, k) => Math.sin((2 * Math.PI * k) / N));

/** In place, radix two, N long. */
function fft(re: Float64Array, im: Float64Array, back = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let k = 0; k < half; k++) {
      const c = COS[k * step]!;
      const s = back ? SIN[k * step]! : -SIN[k * step]!;
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const x = re[j]! * c - im[j]! * s;
        const y = re[j]! * s + im[j]! * c;
        re[j] = re[i]! - x;
        im[j] = im[i]! - y;
        re[i] = re[i]! + x;
        im[i] = im[i]! + y;
      }
    }
  }
  if (back) for (let i = 0; i < n; i++) (re[i]! /= n), (im[i]! /= n);
}

/** Takes the room out. The strings are thin lines in the spectrum; the room is what's between them. */
function hush(x: Float32Array, most: number): Float32Array {
  const frames = Math.floor(x.length / HOP) + 4;
  const alone = Math.floor((x.length - 1.1 * RATE) / HOP);
  const y = new Float32Array(x.length);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const load = (f: number): void => {
    im.fill(0);
    for (let i = 0; i < N; i++) re[i] = (x[(f - 3) * HOP + i] ?? 0) * WINDOW[i]!;
    fft(re, im);
  };
  // The quiet end of the take, smoothed across pitch by a median that steps
  // over any string still ringing.
  const power = new Float64Array(N / 2 + 1);
  let used = 0;
  for (let f = Math.max(4, alone); f < frames - 6; f += 2) {
    load(f);
    for (let k = 0; k <= N / 2; k++) power[k]! += re[k]! ** 2 + im[k]! ** 2;
    used++;
  }
  const noise = new Float64Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) {
    const w = 14 + (k >> 5);
    const near = power.slice(Math.max(0, k - w), Math.min(N / 2 + 1, k + w)).sort();
    noise[k] = (near[near.length >> 1]! / Math.max(1, used)) * 1.6;
  }
  const floor = Math.pow(10, -most / 20);
  const gain = new Float64Array(N / 2 + 1).fill(1);
  for (let f = 0; f < frames; f++) {
    load(f);
    for (let k = 0; k <= N / 2; k++) {
      const p = re[k]! ** 2 + im[k]! ** 2;
      const want = Math.max(floor, 1 - (3 * noise[k]!) / (p + 1e-20));
      gain[k] = want > gain[k]! ? want : gain[k]! * 0.72 + want * 0.28;
      re[k]! *= gain[k]!;
      im[k]! *= gain[k]!;
      if (k > 0 && k < N / 2) {
        re[N - k] = re[k]!;
        im[N - k] = -im[k]!;
      }
    }
    fft(re, im, true);
    for (let i = 0; i < N; i++) {
      const at = (f - 3) * HOP + i;
      if (at >= 0 && at < y.length) y[at]! += (re[i]! * WINDOW[i]!) / 2;
    }
  }
  return y;
}

/** The blow, as wide as the cloth makes it. Hann, area one. */
function felt(x: Float32Array, seconds: number): Float32Array {
  const n = Math.max(3, Math.round(seconds * RATE) | 1);
  const k = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 1)) / (n + 1)));
  const sum = k.reduce((a, b) => a + b, 0);
  const y = new Float32Array(x.length + n);
  const pad = new Float32Array(x.length + 2 * n);
  pad.set(x, n);
  for (let i = 0; i < y.length; i++) {
    let v = 0;
    for (let j = 0; j < n; j++) v += pad[i + n - j]! * k[j]!;
    y[i] = v / sum;
  }
  return y;
}

/** Second order, for the knock of the key bed and the traffic outside. */
function lowcut(x: Float32Array, hz: number): void {
  const w = (2 * Math.PI * hz) / RATE;
  const a = Math.sin(w) / Math.SQRT2;
  const c = Math.cos(w);
  const [b0, b1, a1, a2] = [(1 + c) / 2 / (1 + a), -(1 + c) / (1 + a), (-2 * c) / (1 + a), (1 - a) / (1 + a)];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, v, y1, y];
    x[i] = y;
  }
}

/** Phase of the second microphone against the first, at one pitch. Degrees. */
function lag(l: Float32Array, r: Float32Array, from: number, hz: number): number {
  const n = Math.min(l.length - from, Math.floor(0.5 * RATE));
  let [a, b, c, d] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    const co = Math.cos((2 * Math.PI * hz * i) / RATE) * w;
    const si = Math.sin((2 * Math.PI * hz * i) / RATE) * w;
    a += l[from + i]! * co;
    b -= l[from + i]! * si;
    c += r[from + i]! * co;
    d -= r[from + i]! * si;
  }
  return (Math.atan2(b * c - a * d, a * c + b * d) * 180) / Math.PI;
}

const level = (x: Float32Array, from: number, n: number): number => {
  let s = 0;
  for (let i = from; i < Math.min(x.length, from + n); i++) s += x[i]! ** 2;
  return Math.sqrt(s / n) + 1e-12;
};

async function cut(t: Take): Promise<object> {
  const longest = (t.keep ?? 7) + 0.5;
  let [l, r] = await decode(join(base, t.src), longest);
  const kind = t.kind ?? "note";
  const note = kind === "note";
  const f0 = 440 * Math.pow(2, (t.root - 69) / 12);
  let peak = 0;
  for (let i = 0; i < Math.min(l.length, RATE * 2); i++) peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
  let at = 0;
  while (at < l.length && Math.abs(l[at]!) < peak * 0.05 && Math.abs(r[at]!) < peak * 0.05) at++;
  at = Math.max(0, at - 48);

  if (note) {
    // Line the microphones up at the fundamental, by no more than the width of
    // a head, then level them.
    const turn = lag(l, r, at + 0.05 * RATE, f0);
    const shift = Math.round(Math.max(-0.0008, Math.min(0.0008, turn / 360 / f0)) * RATE);
    if (shift > 0) r = shifted(r, -shift);
    else if (shift < 0) l = shifted(l, shift);
    const left = turn - (shift / RATE) * f0 * 360;
    const blend = Math.abs(left) > 70 ? 0.55 : 0.15;
    const k = Math.sqrt(level(l, at, RATE) / level(r, at, RATE));
    for (let i = 0; i < l.length; i++) {
      const a = l[i]! / k;
      const b = r[i]! * k;
      l[i] = a * (1 - blend / 2) + b * (blend / 2);
      r[i] = b * (1 - blend / 2) + a * (blend / 2);
    }
  }
  const quiet = t.vel < 0.4 ? 20 : 14;
  const most = Math.min(Math.floor(longest * RATE), l.length - Math.floor(1.2 * RATE));
  let ch: Float32Array[] = [l, r].map((x) => hush(x, quiet).slice(at, most));
  const span = (t.root - 27) / 72;
  if (note) {
    const blow = 0.0021 * Math.pow(0.33, span) * (t.vel < 0.4 ? 1.05 : t.vel < 0.7 ? 1 : 0.85);
    ch = ch.map((x) => felt(x, blow));
    for (const x of ch) lowcut(x, Math.max(26, Math.min(125, f0 * 0.55)));
  } else for (const x of ch) lowcut(x, 60);

  const keep = t.keep ?? (note ? { a: t.vel < 0.4 ? 6.6 : t.vel < 0.7 ? 7 : 5, b: t.vel < 0.7 ? 1.4 : 1.2 } : { a: 0.4, b: 0.4 });
  const seconds = typeof keep === "number" ? keep : keep.a * Math.pow(keep.b / keep.a, Math.max(0, Math.min(1, span)));
  const n = Math.min(ch[0]!.length, Math.floor(seconds * RATE));
  ch = ch.map((x) => x.slice(0, n));

  if (note) {
    // Slower to fall: the envelope to the power of 0.76, never more than 8 dB.
    const slope = 0.24 * Math.min(1, Math.max(0.35, (t.root - 36) / 24));
    let env = 0;
    let top = 0;
    let g = 1;
    for (let i = 0; i < n; i++) {
      const p = (ch[0]![i]! ** 2 + ch[1]![i]! ** 2) / 2;
      env += (p - env) * 0.0008;
      top = Math.max(top, env);
      const want = i < 2400 && env >= top * 0.98 ? 1 : Math.min(2.5, Math.pow(Math.sqrt(top / (env + 1e-14)), slope));
      g += (want - g) * 0.0004;
      ch[0]![i]! *= g;
      ch[1]![i]! *= g;
    }
  }
  const fade = Math.floor(n * (note ? 0.42 : 0.5));
  for (const x of ch) for (let i = 0; i < fade; i++) x[n - fade + i]! *= Math.cos((Math.PI / 2) * (i / fade)) ** 2;

  let loudest = 0;
  for (const x of ch) for (const v of x) loudest = Math.max(loudest, Math.abs(v));
  for (const x of ch) for (let i = 0; i < n; i++) x[i]! *= 0.84 / loudest;

  const file = `${note ? "" : `${kind}-`}${t.root}-${Math.round(t.vel * 100)}.ogg`;
  const tmp = join(out, `.${file}.wav`);
  await Bun.write(tmp, wav(ch[0]!, ch[1]!, RATE));
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-c:a", "libopus", "-b:a", `${recipe.kbps}k`, "-vbr", "on", join(out, file)], { stderr: "pipe" });
  if ((await p.exited) !== 0) throw new Error(await new Response(p.stderr).text());
  await rm(tmp);
  const root = note ? pitch(ch, t.root, RATE) : t.root;
  const lvl = Math.round(rms(ch, RATE * 0.4) * 10) / 10;
  console.log(`${file.padEnd(16)} ${(n / RATE).toFixed(1)}s ${((root - t.root) * 100).toFixed(1).padStart(6)} cents ${lvl} dB`);
  return { file, root: Math.round(root * 1000) / 1000, vel: t.vel, take: 0, kind, level: lvl, seconds: Math.round((n / RATE) * 100) / 100 };
}

function shifted(x: Float32Array, by: number): Float32Array {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i - by] ?? 0;
  return y;
}

await mkdir(out, { recursive: true });
const zones: object[] = new Array(recipe.takes.length);
let next = 0;
await Promise.all(
  Array.from({ length: 2 }, async () => {
    while (next < recipe.takes.length) {
      const i = next++;
      zones[i] = await cut(recipe.takes[i]!);
    }
  }),
);
const { id, source, author, url, licence } = recipe;
await Bun.write(join(out, "pack.json"), `${JSON.stringify({ id, rate: RATE, source, author, url, licence, zones }, null, 1)}\n`);
let bytes = 0;
let seconds = 0;
for (const z of zones as { file: string; seconds: number }[]) {
  bytes += Bun.file(join(out, z.file)).size;
  seconds += z.seconds;
}
console.log(`${id}: ${zones.length} files, ${(bytes / 1048576).toFixed(2)} MB on disk, ${((seconds * RATE * 8) / 1048576).toFixed(1)} MB decoded`);
