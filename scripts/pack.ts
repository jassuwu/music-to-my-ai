/**
 * Builds a pack from recordings: trims to the attack, measures the real pitch,
 * measures the level, shortens, encodes, and writes down where it came from.
 *
 *   bun scripts/pack.ts <recipe.json>
 *
 * A recipe (docs/packs.md) lives at assets/packs/<id>/recipe.json, so anyone
 * can rebuild a pack from the original files. The originals stay in .cache.
 */
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { rms } from "../lab/packs";
import { wav } from "../lab/wav";

interface Take {
  src: string;
  /** Nominal MIDI note. The measured one is what gets written. */
  root: number;
  vel: number;
  take?: number;
  kind?: "note" | "release" | "noise";
  /** Skip the pitch measurement (noise, or a tuning you trust). */
  trust?: boolean;
  /** Keep this many seconds, overriding the recipe. */
  keep?: number;
}
interface Recipe {
  id: string;
  rate: number;
  mono?: boolean;
  kbps?: number;
  /** Seconds to keep at the lowest and highest note; between is interpolated. */
  keep: [number, number];
  /** dBFS under the take's own peak where its attack is taken to begin. */
  onset?: number;
  source: string;
  author: string;
  url: string;
  licence: string;
  base: string;
  takes: Take[];
}

const path = resolve(process.argv[2] ?? "");
const recipe: Recipe = await Bun.file(path).json();
const out = dirname(path);
const base = resolve(out, recipe.base);
const RATE = 48000;

function decode(file: string): Float32Array[] {
  const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-ac", "2", "-ar", String(RATE), "-"]);
  if (p.exitCode !== 0) throw new Error(`${file}: ${p.stderr.toString()}`);
  const raw = new Float32Array(p.stdout.buffer, p.stdout.byteOffset, p.stdout.byteLength >> 2);
  const n = raw.length >> 1;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    l[i] = raw[i * 2]!;
    r[i] = raw[i * 2 + 1]!;
  }
  return recipe.mono ? [l.map((x, i) => (x + r[i]!) / 2)] : [l, r];
}

function onset(ch: readonly Float32Array[], under: number): number {
  const x = ch[0]!;
  let peak = 0;
  for (let i = 0; i < Math.min(x.length, RATE * 2); i++) peak = Math.max(peak, Math.abs(x[i]!));
  const floor = peak * Math.pow(10, under / 20);
  let i = 0;
  while (i < x.length && Math.abs(x[i]!) < floor) i++;
  // 1.5 ms of run-up so the first sample isn't mid-swing.
  return Math.max(0, i - Math.floor(0.0015 * RATE));
}

/** Strongest pitch within a semitone of where the note should be. */
export function pitch(x: Float32Array, midi: number, from = 0.12, length = 0.7): number {
  const a = Math.floor(from * RATE);
  const n = Math.min(x.length - a, Math.floor(length * RATE));
  if (n < RATE * 0.1) return midi;
  const mag = (m: number): number => {
    const w = (2 * Math.PI * 440 * Math.pow(2, (m - 69) / 12)) / RATE;
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i += 1) {
      const v = x[a + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
      re += v * Math.cos(w * i);
      im -= v * Math.sin(w * i);
    }
    return Math.hypot(re, im);
  };
  let best = midi;
  let top = 0;
  for (let c = -80; c <= 80; c += 5) {
    const g = mag(midi + c / 100);
    if (g > top) [top, best] = [g, midi + c / 100];
  }
  const at = best;
  for (let c = -5; c <= 5; c += 0.5) {
    const g = mag(at + c / 100);
    if (g > top) [top, best] = [g, at + c / 100];
  }
  return best;
}

const notes = recipe.takes.filter((t) => (t.kind ?? "note") === "note").map((t) => t.root);
const lo = Math.min(...notes);
const hi = Math.max(...notes);
await mkdir(out, { recursive: true });

const zones = [];
let bytes = 0;
for (const t of recipe.takes) {
  const ch = decode(join(base, t.src));
  const start = onset(ch, recipe.onset ?? -34);
  const f = hi > lo ? (t.root - lo) / (hi - lo) : 0;
  const keep = t.keep ?? recipe.keep[0] * Math.pow(recipe.keep[1] / recipe.keep[0], f);
  const n = Math.min(ch[0]!.length - start, Math.floor(keep * RATE));
  const cut = ch.map((c) => {
    const y = c.slice(start, start + n);
    const fade = Math.min(n, Math.floor(0.25 * n));
    for (let i = 0; i < fade; i++) y[n - fade + i]! *= Math.cos((Math.PI / 2) * (i / fade)) ** 2;
    return y;
  });
  const kind = t.kind ?? "note";
  const root = t.trust || kind !== "note" ? t.root : pitch(cut[0]!, t.root);
  let peak = 0;
  for (const c of cut) for (const x of c) peak = Math.max(peak, Math.abs(x));
  // Every file is stored near full scale so quiet takes keep their detail;
  // `level` is measured after that, so nothing about loudness is lost.
  const g = 0.89 / Math.max(peak, 1e-6);
  for (const c of cut) for (let i = 0; i < c.length; i++) c[i]! *= g;
  const file = `${kind === "note" ? "" : `${kind}-`}${t.root}-${Math.round(t.vel * 100)}-${t.take ?? 0}.ogg`;
  const tmp = join(out, `.${file}.wav`);
  await Bun.write(tmp, wav(cut[0]!, cut[1] ?? cut[0]!, RATE));
  const p = Bun.spawnSync([
    "ffmpeg", "-v", "error", "-y", "-i", tmp, "-ac", recipe.mono ? "1" : "2",
    "-c:a", "libopus", "-b:a", `${recipe.kbps ?? (recipe.mono ? 64 : 96)}k`, "-vbr", "on", join(out, file),
  ]);
  await Bun.file(tmp).delete();
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  bytes += Bun.file(join(out, file)).size;
  zones.push({
    file, root: Math.round(root * 1000) / 1000, vel: t.vel, take: t.take ?? 0, kind,
    level: Math.round(rms(cut, RATE * 0.4) * 10) / 10,
  });
  console.log(`${file.padEnd(18)} ${(n / RATE).toFixed(1)}s  ${((root - t.root) * 100).toFixed(1).padStart(6)} cents  ${zones[zones.length - 1]!.level} dB`);
}

const { source, author, url, licence } = recipe;
await Bun.write(join(out, "pack.json"), `${JSON.stringify({ id: recipe.id, rate: RATE, source, author, url, licence, zones }, null, 1)}\n`);
console.log(`${recipe.id}: ${zones.length} files, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
