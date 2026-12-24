import { db, hz } from "../../dsp/util";
import { MEASURED } from "./measured";

/**
 * One turn of the wave for every semitone, quietly blown and less quietly.
 * Both halves share their phases, so a reed can move from one to the other
 * without anything cancelling.
 */
export const SIZE = 2048;
export const LOWEST = 34;
export const TONES = 54;

/** How strong each harmonic is at a pitch: the measured notes around it, averaged. */
export function harmonics(midi: number, how: "pp" | "mf"): Float64Array {
  const out = new Float64Array(24);
  let sum = 0;
  for (const m of MEASURED) {
    const w = Math.exp(-0.5 * ((m.midi - midi) / 1.6) ** 2);
    if (w < 1e-3) continue;
    sum += w;
    for (let k = 0; k < 24; k++) out[k]! += w * (m[how][k] ?? -90);
  }
  if (sum === 0) {
    const m = midi < MEASURED[0]!.midi ? MEASURED[0]! : MEASURED[MEASURED.length - 1]!;
    return Float64Array.from({ length: 24 }, (_, k) => m[how][k] ?? -90);
  }
  return out.map((x) => x / sum);
}

let kept: { rate: number; pp: Float32Array; mf: Float32Array } | null = null;

export function tables(rate: number): { pp: Float32Array; mf: Float32Array } {
  if (kept?.rate === rate) return kept;
  const make = (how: "pp" | "mf"): Float32Array => {
    const out = new Float32Array(SIZE * TONES);
    for (let t = 0; t < TONES; t++) {
      const midi = LOWEST + t;
      const h = harmonics(midi, how);
      let power = 0;
      for (let k = 1; k <= 24; k++) {
        const f = k * hz(midi);
        if (f > Math.min(9000, rate * 0.45)) break;
        const a = db(h[k - 1]!);
        if (a < 1e-4) continue;
        power += (a * a) / 2;
        const turn = (2 * Math.PI * k) / SIZE;
        const lead = (Math.PI * k * k) / 24;
        for (let i = 0; i < SIZE; i++) out[t * SIZE + i]! += a * Math.sin(turn * i + lead);
      }
      const level = 1 / Math.sqrt(power || 1);
      for (let i = 0; i < SIZE; i++) out[t * SIZE + i]! *= level;
    }
    return out;
  };
  kept = { rate, pp: make("pp"), mf: make("mf") };
  return kept;
}
