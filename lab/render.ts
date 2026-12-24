/**
 * bun lab/render.ts <direction> <reply> [--out dir] [--near 0..1] [--seed n] [--site pace]
 *
 * Writes <direction>-<reply>.wav and .json (every note and the stroke that
 * caused it) and prints the numbers you'd want first.
 */
import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { AT_HAND } from "../src/core/types";
import { direction } from "../src/directions";
import { render, score } from "../src/stage/perform";
import { loadPacks } from "./packs";
import { events, recording } from "./streams";
import { wav } from "./wav";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string", default: ".out" }, near: { type: "string", default: "1" }, seed: { type: "string", default: "1" }, site: { type: "string" } },
});
const [id = "orchestra", reply = "question"] = positionals;
const RATE = 48000;

const d = direction(id);
const rec = await recording(reply, values.site ? { site: values.site } : {});
const heard = events(rec, 0.5);
const near = Number(values.near);
const seed = Number(values.seed);
const gestures = score(d, heard, seed, () => ({ ...AT_HAND, near }));
const seconds = rec.end.at + 7;
const t0 = performance.now();
const out = render(d.build(RATE, await loadPacks(d.packs), seed), gestures, { rate: RATE, from: 0, seconds });
const took = (performance.now() - t0) / 1000;

await mkdir(values.out, { recursive: true });
const name = `${values.out}/${id}-${reply}${near === 1 ? "" : `-near${near}`}`;
await Bun.write(`${name}.wav`, wav(out.l, out.r, RATE));
await Bun.write(`${name}.json`, JSON.stringify({ direction: id, reply, seconds, events: heard, gestures }, null, 1));

const notes = gestures.filter((g) => g.type === "note");
const strokes = heard.filter((e) => e.type === "stroke");
let peak = 0;
let sum = 0;
for (let i = 0; i < out.l.length; i++) {
  peak = Math.max(peak, Math.abs(out.l[i]!), Math.abs(out.r[i]!));
  sum += out.l[i]! ** 2 + out.r[i]! ** 2;
}
const lag = notes.map((n) => (n.at - n.cause) * 1000).sort((a, b) => a - b);
console.log(
  `${name}.wav  ${seconds.toFixed(1)}s, ${(seconds / took).toFixed(0)}x real time\n` +
    `  ${strokes.length} strokes, ${notes.length} notes (${(notes.length / rec.end.at).toFixed(1)}/s)\n` +
    `  rms ${(10 * Math.log10(sum / out.l.length / 2)).toFixed(1)} dBFS, peak ${(20 * Math.log10(peak)).toFixed(1)}, limiter ${out.limited.toFixed(2)} dB\n` +
    `  note after its text: median ${(lag[lag.length >> 1] ?? 0).toFixed(0)} ms, worst ${(lag[lag.length - 1] ?? 0).toFixed(0)} ms`,
);
