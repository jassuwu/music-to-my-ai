/**
 * bun assets/packs/nylon/cut.ts
 *
 * The University of Iowa recorded this guitar a string at a time, a dozen notes
 * to a file. This finds the notes, takes the building's rumble off (everything
 * under 60 Hz; the lowest string is 82), and writes one file each into .cache
 * for scripts/pack.ts to finish. It also writes recipe.json, which is what
 * says which note came from where.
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

if (import.meta.main) {
  await mkdir(OUT, { recursive: true });
  const takes: object[] = [];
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
        const from = Math.max(0, at[i]! - 960);
        const to = Math.min(at[i + 1] ?? x.length, from + 9 * RATE);
        const file = `${string}-${midi}-${how}.wav`;
        const y = x.slice(from, to);
        await Bun.write(join(OUT, file), wav(y, y, RATE));
        takes.push({ src: file, root: midi, vel, take: Number(string), keep: how === "pp" ? keep.soft : keep.full, from: src, at: Math.round((from / RATE) * 100) / 100 });
      }
      console.log(src, at.map((a) => (a / RATE).toFixed(1)).join(" "));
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
