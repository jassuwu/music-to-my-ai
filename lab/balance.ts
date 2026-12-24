/**
 * bun lab/balance.ts <reply> [--site pace] [--seed n]
 *
 * The same performance, one family at a time, so you can see what covers what.
 * Loudness is K-weighted, over 400 ms, only while that family is playing.
 */
import { parseArgs } from "node:util";
import { AT_HAND, type Gesture, type Note } from "../src/core/types";
import { lineOf } from "../src/directions/orchestra/compose";
import { orchestra } from "../src/directions/orchestra";
import { render, score } from "../src/stage/perform";
import { loadPacks } from "./packs";
import { events, recording } from "./streams";

const RATE = 48000;

/** ITU-R BS.1770, in place: a shelf for the head and a low cut for the ears. */
export function weigh(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length);
  const run = (b: number[], a: number[], src: Float32Array): void => {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < src.length; i++) {
      const v = src[i]!;
      const y = b[0]! * v + b[1]! * x1 + b[2]! * x2 - a[0]! * y1 - a[1]! * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      out[i] = y;
    }
  };
  run([1.53512485958697, -2.69169618940638, 1.19839281085285], [-1.69065929318241, 0.73248077421585], x);
  run([1, -2, 1], [-1.99004745483398, 0.99007225036621], out.slice());
  return out;
}

/** Loudness every 100 ms, over 400. */
export function loudness(l: Float32Array, r: Float32Array): number[] {
  const a = weigh(l), b = weigh(r);
  const hop = RATE / 10;
  const sums: number[] = [];
  for (let i = 0; i + hop <= a.length; i += hop) {
    let s = 0;
    for (let k = i; k < i + hop; k++) s += a[k]! * a[k]! + b[k]! * b[k]!;
    sums.push(s / hop);
  }
  return sums.map((_, i) => -0.691 + 10 * Math.log10(sums.slice(Math.max(0, i - 3), i + 1).reduce((x, y) => x + y, 0) / Math.min(4, i + 1) + 1e-12));
}

/** Gated, as a broadcaster would. */
export function integrated(m: readonly number[]): number {
  const mean = (xs: readonly number[]): number => 10 * Math.log10(xs.reduce((s, x) => s + Math.pow(10, x / 10), 0) / Math.max(1, xs.length));
  const loud = m.filter((x) => x > -70);
  const gate = mean(loud) - 10;
  return mean(loud.filter((x) => x > gate));
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { seed: { type: "string", default: "1" }, site: { type: "string" } } });
  const rec = await recording(positionals[0] ?? "long", values.site ? { site: values.site } : {});
  const gestures = score(orchestra, events(rec, 0.5, rec.id, 1), Number(values.seed), () => AT_HAND, 9);
  const packs = await loadPacks(orchestra.packs);
  const isNote = (g: Gesture): g is Note => g.type === "note";
  const line = (g: Note): string => (g.hint?.["line"] !== undefined ? lineOf(g.hint["line"]) : "");
  const short = (g: Note): boolean => ["pizz", "spic", "stac", "pluck"].includes(g.art ?? "");
  const FAMILIES: Record<string, (g: Note) => boolean> = {
    all: () => true,
    tune: (g) => line(g).startsWith("lead"),
    strings: (g) => ["celli", "celli2", "violas", "seconds", "seconds2", "counter"].includes(line(g)),
    bass: (g) => line(g) === "basses" || (g.who === "basses" && short(g)),
    steps: (g) => short(g) && g.who !== "basses" && g.who !== "harp",
    harp: (g) => g.who === "harp",
    winds: (g) => ["bassoon", "clarinet", "oboe", "flute"].includes(line(g)),
    brass: (g) => /horn|trumpet|trombone|tuba/.test(line(g)),
    drums: (g) => g.who === "timpani" || g.who === "cymbal" || g.who === "glock",
  };
  const seconds = rec.end.at + 9;
  const rows: [string, number[]][] = [];
  for (const [name, is] of Object.entries(FAMILIES)) {
    const mine = gestures.filter((g) => !isNote(g) || is(g));
    const { l, r } = render(orchestra.build(RATE, packs, 1), mine, { rate: RATE, from: 0, seconds });
    rows.push([name, loudness(l, r)]);
  }
  const all = rows[0]![1];
  const every = Math.max(1, Math.round(all.length / 40));
  console.log(`${"".padStart(8)} median  loud   ${Array.from({ length: Math.ceil(all.length / every) }, (_, i) => String(Math.round((i * every) / 10)).padStart(4)).join("")}`);
  for (const [name, m] of rows) {
    const on = m.filter((x) => x > -45).sort((a, b) => a - b);
    const cells = Array.from({ length: Math.ceil(m.length / every) }, (_, i) => {
      const x = Math.max(...m.slice(i * every, (i + 1) * every));
      return (x > -50 ? x.toFixed(0) : "·").padStart(4);
    });
    console.log(`${name.padStart(8)} ${(on[on.length >> 1] ?? NaN).toFixed(1).padStart(6)} ${(on[Math.floor(on.length * 0.95)] ?? NaN).toFixed(1).padStart(6)}  ${cells.join("")}`);
  }
  console.log(`integrated ${integrated(all).toFixed(1)} LUFS`);
}
