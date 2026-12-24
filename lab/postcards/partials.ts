/**
 * What a struck bar or tine is made of: how loud, how long, and where its
 * overtones are. Shared by the slicer and by whatever checks a pack afterwards.
 */

/** Strength of one frequency around a moment, linear. */
export function tone(x: Float32Array, hz: number, at: number, length: number, rate: number): number {
  const a = Math.max(0, Math.floor(at * rate));
  const n = Math.min(x.length - a, Math.floor(length * rate));
  if (n < 64) return 0;
  const w = (2 * Math.PI * hz) / rate;
  const c = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const v = x[a + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)) + c * s1 - s2;
    s2 = s1;
    s1 = v;
  }
  return (Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)) * 4) / n;
}

export const hz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
const db = (v: number): number => 20 * Math.log10(v + 1e-9);

/** The strongest frequency within `span` semitones of a guess. */
export function near(x: Float32Array, midi: number, span: number, at: number, length: number, rate: number): [number, number] {
  let best = midi;
  let top = 0;
  const coarse = Math.max(0.05, Math.min(0.4, 6 / length / hz(midi)));
  for (let m = midi - span; m <= midi + span; m += coarse) {
    const v = tone(x, hz(m), at, length, rate);
    if (v > top) [top, best] = [v, m];
  }
  for (let m = best - coarse, end = best + coarse; m <= end; m += coarse / 12) {
    const v = tone(x, hz(m), at, length, rate);
    if (v > top) [top, best] = [v, m];
  }
  return [best, top];
}

export interface Bar {
  readonly midi: number;
  readonly cents: number;
  readonly peak: number;
  /** Seconds for the fundamental to fall 60 dB, from its slope between two points. */
  readonly t60: number;
  /** Seconds from the start to the loudest moment. */
  readonly rise: number;
  /** Overtones: ratio to the fundamental, dB under it in the first 60 ms and at 300 ms. */
  readonly over: readonly (readonly [number, number, number])[];
  readonly floor: number;
}

export function measure(x: Float32Array, midi: number, rate: number, places: readonly [number, number][]): Bar {
  let peak = 0;
  let where = 0;
  for (let i = 0; i < Math.min(x.length, rate); i++) if (Math.abs(x[i]!) > peak) [peak, where] = [Math.abs(x[i]!), i];
  const long = Math.min(0.5, x.length / rate - 0.1);
  const [m] = near(x, midi, 0.8, 0.08, long, rate);
  const f = hz(m);
  const a = tone(x, f, 0.12, 0.2, rate);
  let late = Math.min(1.6, x.length / rate - 0.3);
  while (late > 0.35 && db(tone(x, f, late, 0.2, rate)) < db(a) - 40) late -= 0.1;
  const b = tone(x, f, late, 0.2, rate);
  const t60 = (60 * (late - 0.12)) / Math.max(0.1, db(a) - db(b));
  const over = places.map(([r, span]): [number, number, number] => {
    const [o, v] = near(x, m + 12 * Math.log2(r), span, 0.002, 0.06, rate);
    return [hz(o) / f, db(v) - db(tone(x, f, 0.002, 0.06, rate)), db(tone(x, hz(o), 0.3, 0.1, rate)) - db(tone(x, f, 0.3, 0.1, rate))];
  });
  let s = 0;
  const tail = x.subarray(Math.max(0, x.length - 4800));
  for (const v of tail) s += v * v;
  return { midi: m, cents: (m - midi) * 100, peak: db(peak), t60, rise: where / rate, over, floor: 10 * Math.log10(s / tail.length + 1e-12) };
}

export function describe(x: Float32Array, midi: number, rate: number): string {
  const b = measure(x, midi, rate, [[2, 1], [3, 1], [4, 1.5], [10, 2]]);
  return `${(x.length / rate).toFixed(1).padStart(5)}s peak ${b.peak.toFixed(1).padStart(6)} ${b.cents.toFixed(0).padStart(4)}c t60 ${b.t60.toFixed(1).padStart(5)}s rise ${(b.rise * 1000).toFixed(0).padStart(3)}ms  ` +
    b.over.map(([r, now, then]) => `${r.toFixed(2)}x ${now.toFixed(0)}/${then.toFixed(0)}`).join("  ") + `  floor ${b.floor.toFixed(0)}`;
}
