/**
 * bun lab/postcards/pack.ts vibes marimba
 *
 * scripts/pack.ts with one difference: these were recorded in stereo with the
 * microphones far enough apart that some bars cancel when you add the sides
 * together. So each bar is cut from whichever side heard it best, and put back
 * in its place by the instrument.
 *
 * Run lab/postcards/fetch.sh first.
 */
import { join } from "node:path";
import { rms } from "../packs";
import { wav } from "../wav";
import { hz, near, tone } from "./partials";

const RATE = 48000;
const ROOT = join(import.meta.dir, "../..");
interface Recipe {
  id: string; kbps: number; keep: [number, number]; source: string; author: string; url: string; licence: string; base: string;
  takes: { src: string; root: number; vel: number }[];
}

for (const id of process.argv.slice(2)) {
  const out = join(ROOT, "assets/packs", id);
  const recipe: Recipe = await Bun.file(join(out, "recipe.json")).json();
  const lo = Math.min(...recipe.takes.map((t) => t.root));
  const hi = Math.max(...recipe.takes.map((t) => t.root));
  const zones = [];
  let bytes = 0;
  for (const t of recipe.takes) {
    const file = join(ROOT, recipe.base, t.src);
    const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-ac", "2", "-ar", String(RATE), "-"]);
    if (p.exitCode !== 0) throw new Error(`${file}: ${p.stderr.toString()}`);
    const raw = new Float32Array(p.stdout.buffer, p.stdout.byteOffset, p.stdout.byteLength >> 2);
    const sides = [0, 1].map((c) => Float32Array.from({ length: raw.length >> 1 }, (_, i) => raw[i * 2 + c]!));
    const strong = sides.map((x) => tone(x, hz(t.root), 0.1, 0.4, RATE));
    const side = strong[0]! >= strong[1]! ? 0 : 1;
    const x = sides[side]!;
    let peak = 0;
    for (let i = 0; i < Math.min(x.length, RATE); i++) peak = Math.max(peak, Math.abs(x[i]!));
    let on = 0;
    while (Math.abs(x[on]!) < peak * 0.02) on++;
    on = Math.max(0, on - 72);
    const keep = recipe.keep[0] * (recipe.keep[1] / recipe.keep[0]) ** ((t.root - lo) / (hi - lo));
    const n = Math.min(x.length - on, Math.floor(keep * RATE));
    const y = x.slice(on, on + n);
    const fade = Math.floor(0.4 * n);
    for (let i = 0; i < fade; i++) y[n - fade + i]! *= Math.cos((Math.PI / 2) * (i / fade)) ** 2;
    for (let i = 0; i < 48; i++) y[i]! *= i / 48;
    peak = 0;
    for (const v of y) peak = Math.max(peak, Math.abs(v));
    for (let i = 0; i < n; i++) y[i]! *= 0.89 / peak;
    const [root] = near(y, t.root, 0.6, 0.06, Math.min(0.6, n / RATE - 0.1), RATE);
    const name = `${t.root}-${Math.round(t.vel * 100)}.ogg`;
    const tmp = join(ROOT, ".cache", `${id}-${name}.wav`);
    await Bun.write(tmp, wav(y, y, RATE));
    const e = Bun.spawnSync(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-ac", "1", "-c:a", "libopus", "-b:a", `${recipe.kbps}k`, "-vbr", "on", join(out, name)]);
    await Bun.file(tmp).delete();
    if (e.exitCode !== 0) throw new Error(e.stderr.toString());
    bytes += Bun.file(join(out, name)).size;
    zones.push({ file: name, root: Math.round(root * 1000) / 1000, vel: t.vel, take: 0, kind: "note", level: Math.round(rms([y], RATE * 0.4) * 10) / 10 });
    console.log(`${id} ${name.padEnd(10)} ${"LR"[side]} ${(n / RATE).toFixed(1)}s ${((root - t.root) * 100).toFixed(1).padStart(5)} cents ${zones[zones.length - 1]!.level} dB`);
  }
  const { source, author, url, licence } = recipe;
  await Bun.write(join(out, "pack.json"), `${JSON.stringify({ id, rate: RATE, source, author, url, licence, zones }, null, 1)}\n`);
  console.log(`${id}: ${zones.length} files, ${(bytes / 1048576).toFixed(2)} MB on disk`);
}
