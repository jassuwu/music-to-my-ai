/**
 * bun lab/postcards/tines.ts [--each]
 *
 * The kalimba is worked out, not recorded. This is how close it is: the same
 * five measurements on real tines from three instruments and on the model, at
 * the same pitches. Run lab/postcards/fetch.sh first.
 */
import { Glob } from "bun";
import { join } from "node:path";
import type { Pack } from "../../src/core/types";
import { KALIMBA, Trio } from "../../src/directions/postcards/trio";
import { hz, near, tone } from "./partials";

const RATE = 48000;
const ROOT = join(import.meta.dir, "../../.cache/vcsl/Idiophones/Plucked Idiophones");
const SETS = ["Kalimba, Tanzania", "Kalimba, Kenya", "Nyunga Nyunga, Mozambique, Low F"];
const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const db = (v: number): number => 20 * Math.log10(v + 1e-9);

interface Tine {
  /** Seconds to fall 60 dB; the overtone's place, level and fall; the knock. dB under the fundamental's first 50 ms. */
  readonly midi: number; readonly ring: number; readonly ratio: number; readonly over: number; readonly gone: number; readonly knock: number;
}
function measure(x: Float32Array, midi: number): Tine {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  let s = 0;
  while (Math.abs(x[s]!) < peak * 0.05) s++;
  const y = x.subarray(s);
  const [m] = near(y, midi, 1.5, 0.06, 0.3, RATE);
  const f = hz(m);
  const at = (h: number, t: number, l: number): number => db(tone(y, h, t, l, RATE));
  const first = at(f, 0.004, 0.05);
  const [o, level] = near(y, m + 12 * Math.log2(6), 5, 0.002, 0.04, RATE);
  const high = hz(o);
  let knock = 0;
  for (let h = 120; h < 500; h += 20) if (Math.abs(12 * Math.log2(h / f)) > 3) knock = Math.max(knock, tone(y, h, 0, 0.03, RATE));
  return {
    midi: m,
    ring: (60 * 0.4) / Math.max(0.1, at(f, 0.05, 0.1) - at(f, 0.45, 0.1)),
    ratio: high / f,
    over: db(level) - first,
    gone: (60 * 0.06) / Math.max(0.1, at(high, 0.002, 0.04) - at(high, 0.062, 0.04)),
    knock: db(knock) - first,
  };
}
function modelled(midi: number): Tine {
  const none: Pack = { id: "", rate: RATE, zones: [] };
  const t = new Trio(RATE, none, none);
  t.play({ type: "note", stream: "", at: 0.01, midi, vel: 0.52, hold: Infinity, role: "lead", pan: 0, near: 1, cause: 0, hint: { who: KALIMBA } });
  const l = new Float32Array(RATE);
  t.render(l, new Float32Array(RATE), RATE);
  return measure(l, midi);
}
const show = (t: Tine): string =>
  `${t.midi.toFixed(1).padStart(5)}  rings ${t.ring.toFixed(2)} s   overtone ${t.ratio.toFixed(2)}x at ${t.over.toFixed(0).padStart(3)} dB, gone in ${t.gone.toFixed(2)} s   knock ${t.knock.toFixed(0).padStart(3)} dB`;
const middle = (ts: readonly Tine[]): Tine => {
  const m = (k: keyof Tine): number => ts.map((t) => t[k]).sort((a, b) => a - b)[ts.length >> 1]!;
  return { midi: m("midi"), ring: m("ring"), ratio: m("ratio"), over: m("over"), gone: m("gone"), knock: m("knock") };
};

const real: Tine[] = [];
for (const set of SETS) for (const file of [...new Glob("*.wav").scanSync(join(ROOT, set))].sort()) {
  // They're named an octave under where they sound.
  const n = /_([A-G])(#?)(\d)_/.exec(file);
  const midi = n ? 12 * (Number(n[3]) + 2) + NAMES[n[1]!]! + (n[2] ? 1 : 0) : 0;
  if (midi < 64 || midi > 90) continue;
  const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", join(ROOT, set, file), "-f", "f32le", "-ac", "1", "-ar", String(RATE), "-"]);
  const t = measure(new Float32Array(p.stdout.buffer, p.stdout.byteOffset, p.stdout.byteLength >> 2), midi);
  if (process.argv.includes("--each")) console.log(set.slice(0, 18).padEnd(18), show(t));
  real.push(t);
}
for (const [lo, hi] of [[64, 71], [71, 78], [78, 85], [85, 91]] as const) {
  const some = real.filter((t) => t.midi >= lo && t.midi < hi);
  if (some.length === 0) continue;
  console.log(`${lo}-${hi - 1}: ${some.length} real\n  real  ${show(middle(some))}\n  model ${show(middle(some.map((t) => modelled(t.midi))))}`);
}
