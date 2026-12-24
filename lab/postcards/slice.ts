/**
 * bun lab/postcards/slice.ts
 *
 * Iowa's bars come as whole octaves, played up the keyboard with silence
 * between. This cuts them into one file a note in .cache/postcards/, named the
 * way the recipes expect, and says what each one is made of.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { wav } from "../wav";
import { describe } from "./partials";

const RATE = 48000;
const CACHE = join(import.meta.dir, "../../.cache");
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function decode(file: string): Float32Array {
  const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-ac", "1", "-ar", String(RATE), "-"]);
  if (p.exitCode !== 0) throw new Error(`${file}: ${p.stderr.toString()}`);
  return new Float32Array(p.stdout.buffer, p.stdout.byteOffset, p.stdout.byteLength >> 2);
}

/** Frames where a struck note starts: a jump over what was ringing before it. */
export function strikes(x: Float32Array, count: number): number[] {
  const hop = 240;
  const e: number[] = [];
  for (let i = 0; i + hop < x.length; i += hop) {
    let s = 0;
    for (let k = 0; k < hop; k++) s += x[i + k]! ** 2;
    e.push(10 * Math.log10(s / hop + 1e-12));
  }
  // A bump in the silence is a chair. A note is loud as well as sudden.
  const loud = [...e].sort((a, b) => b - a)[Math.floor(e.length * 0.004)]!;
  const rise: [number, number][] = [];
  for (let i = 8; i < e.length - 12; i++) {
    let before = -200;
    for (let k = 1; k < 8; k++) before = Math.max(before, e[i - k]!);
    let after = -200;
    for (let k = 0; k < 12; k++) after = Math.max(after, e[i + k]!);
    if (after > loud - 24) rise.push([i, Math.max(e[i]!, e[i + 1]!) - before]);
  }
  rise.sort((a, b) => b[1] - a[1]);
  const at: number[] = [];
  for (const [i] of rise) {
    if (at.length === count) break;
    if (at.every((j) => Math.abs(j - i) > 300)) at.push(i);
  }
  return at.sort((a, b) => a - b).map((i) => Math.max(0, (i - 2) * hop));
}

if (import.meta.main) {
  await mkdir(join(CACHE, "postcards"), { recursive: true });
  const [only, range1] = process.argv.slice(2);
  const sets = [
    ...["pp", "mf"].flatMap((d) => [["C2B2", 36, 12], ["C3B3", 48, 12], ["C4B4", 60, 12], ["C5B5", 72, 12]].map(([r, m, n]) => ["mar", d, r, m, n] as const)),
    ...["pp", "mf"].flatMap((d) => [["C3B3", 48, 12], ["C4B4", 60, 12], ["C5B5", 72, 12], ["C6F6", 84, 6]].map(([r, m, n]) => ["vib", d, r, m, n] as const)),
  ].filter((s) => !only || (`${s[0]}.${s[1]}` === only && (!range1 || s[2] === range1));
  for (const [what, d, range, from, n] of sets as [string, string, string, number, number][]) {
    const x = decode(join(CACHE, "iowa", `${what}.${d}.${range}.aif`));
    const at = strikes(x, n);
    for (const [i, a] of at.entries()) {
      const b = Math.min(x.length, (at[i + 1] ?? x.length) - 480);
      const note = x.slice(a, b);
      const m = from + i;
      await Bun.write(join(CACHE, "postcards", `${what}-${d}-${m}.wav`), wav(note, note, RATE));
      console.log(`${what} ${d} ${String(m)} ${(NAMES[m % 12]! + (Math.floor(m / 12) - 1)).padEnd(4)} ${describe(note, m, RATE)}`);
    }
  }
}
