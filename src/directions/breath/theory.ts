/**
 * What four players who listen to each other know: which chords go where, how
 * to get there moving as little as possible, what may be held over from the
 * last chord and where it has to go, and how to tune the result so it stands
 * still. No time in here, and nothing about text.
 *
 * Pitches are scale steps from the tonic: 0 is do, 7 the do above.
 */
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
export const mod7 = (n: number): number => ((n % 7) + 7) % 7;
export const mod12 = (n: number): number => ((n % 12) + 12) % 12;

export interface Chord {
  readonly name: string;
  readonly root: number;
  /** Degree at the bottom. */
  readonly bass: number;
  /** Root, third, fifth, and what may be added, in the order they matter. */
  readonly tones: readonly number[];
  /** Degrees borrowed from the minor, in semitones. */
  readonly bend?: Readonly<Record<number, number>>;
}

const on = (name: string, root: number, bass = root, extra: number[] = [], bend?: Record<number, number>): Chord => ({
  name, root, bass, tones: [root, mod7(root + 2), mod7(root + 4), ...extra], ...(bend ? { bend } : {}),
});

export const CHORDS: Readonly<Record<string, Chord>> = {
  I: on("I", 0),
  I6: on("I6", 0, 2, [1]),
  ii: on("ii", 1, 1, [0]),
  ii6: on("ii6", 1, 3, [0]),
  iii: on("iii", 2, 2, [1]),
  IV: on("IV", 3, 3, [2, 4]),
  IV6: on("IV6", 3, 5, [2]),
  V: on("V", 4, 4, [1]),
  V6: on("V6", 4, 6),
  vi: on("vi", 5, 5, [4, 6]),
  vi6: on("vi6", 5, 0),
  iii6: on("iii6", 2, 4),
  vii6: on("vii6", 6, 1),
  iv6: on("iv6", 3, 5, [], { 5: -1 }),
  bVII: on("bVII", 6, 6, [5], { 6: -1 }),
};

/** Where a chord likes to go, and how much. Plain I is never offered: it's the end. */
export const GOES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  I: { IV: 3, vi: 3, iii: 2, V6: 3, ii6: 1.5 },
  I6: { IV: 4, ii6: 2, vi: 1.5, V: 1.5 },
  ii: { V: 4, V6: 1.5, iii: 1.2, vi: 0.8 },
  ii6: { V: 3.5, I6: 2, iii: 1.2, vi: 0.8 },
  iii: { vi: 3.5, IV: 3, ii6: 0.8 },
  IV: { I6: 3, V: 2, ii: 1.8, iii: 1.5, vi: 1.2, V6: 1 },
  IV6: { V: 2.5, V6: 2, ii: 1, I6: 1.5 },
  V: { vi: 3.5, IV6: 2.5, I6: 2.5, iii: 0.8 },
  V6: { vi: 3, IV6: 2, I6: 1.2, iii: 0.8 },
  vi: { IV: 3, ii: 2.2, iii: 2, V6: 1.5, I6: 1.6, ii6: 1.2, bVII: 0.35 },
  bVII: { IV: 2, IV6: 2, I6: 1.2, ii: 1 },
  iv6: { V: 4, I6: 1 },
  vi6: { IV: 2, ii6: 2, V: 1 },
  iii6: { vi: 2, IV: 2 },
  vii6: { I6: 3, vi: 1, iii: 1 },
};
/** Chords a sentence may lean back on. All of them leave the door open. */
export const RESTS: Readonly<Record<string, number>> = { V: 3, IV: 2.4, vi: 1.4, ii6: 1.2, I6: 1, ii: 0.8 };

export class Key {
  readonly do: number;
  constructor(readonly tonic: number) {
    const t = mod12(tonic);
    this.do = t > 6 ? 48 + t : 60 + t;
  }
  midi(step: number, chord?: Chord): number {
    const deg = mod7(step);
    return this.do + 12 * Math.floor(step / 7) + MAJOR[deg]! + (chord?.bend?.[deg] ?? 0);
  }
  step(midi: number): number {
    const guess = Math.round(((midi - this.do) / 12) * 7);
    let best = guess;
    let off = Infinity;
    for (let s = guess - 2; s <= guess + 2; s++) {
      const d = Math.abs(this.midi(s) - midi);
      if (d < off) [off, best] = [d, s];
    }
    return best;
  }
}

/**
 * Cents from the piano's pitch to the pure one, by semitones above the root of
 * the chord: 16/15 9/8 6/5 5/4 4/3 45/32 3/2 8/5 5/3 9/5 15/8.
 */
const PURE = [0, 11.7, 3.9, 15.6, -13.7, -2, -9.8, 2, 13.7, -15.6, 17.6, -11.7];

/**
 * One chord's tuning. Inside a chord every interval is a small whole-number
 * ratio, so nothing beats. Between chords the notes that stay should hardly
 * move, so the chord as a whole sits wherever moves them least, on a spring
 * that keeps the pitch from wandering off over a long reply.
 */
export function tuning(key: Key, chord: Chord, held: readonly { readonly step: number; readonly cents: number }[]): number {
  let sum = 0;
  for (const h of held) sum += h.cents - pure(key, chord, h.step);
  return Math.max(-14, Math.min(14, sum / (held.length + 0.7)));
}
export function pure(key: Key, chord: Chord, step: number): number {
  return PURE[mod12(key.midi(step, chord) - key.midi(chord.root, chord))]!;
}

export interface Range {
  readonly low: number;
  readonly high: number;
}
/** Soprano, alto, tenor, bass. Where a clarinet played softly is warm. */
export const RANGES: readonly Range[] = [
  { low: 57, high: 80 },
  { low: 56, high: 72 },
  { low: 49, high: 65 },
  { low: 38, high: 54 },
];

/** Steps of the scale, bottom to top, that a chair can reach. null is an empty chair. */
export type Hands = readonly (number | null)[];

/**
 * The four parts in the next chord. Tries every way of holding it and keeps
 * the one that moves least, breaks none of the old rules, and leaves somebody
 * leaning on a note they'll have to come down from.
 */
export function voice(key: Key, chord: Chord, from: Hands, tune: number, parts: readonly boolean[]): number[] {
  const at = (s: number): number => key.midi(s, chord);
  const spots = (r: Range): number[] => {
    const out: number[] = [];
    for (let s = key.step(r.low) - 1; s <= key.step(r.high) + 1; s++) {
      const m = at(s);
      if (m >= r.low && m <= r.high && chord.tones.includes(mod7(s))) out.push(s);
    }
    return out;
  };
  const basses: number[] = [];
  for (let s = key.step(RANGES[3]!.low) - 1; s <= key.step(RANGES[3]!.high) + 1; s++) {
    if (mod7(s) === chord.bass && at(s) >= RANGES[3]!.low && at(s) <= RANGES[3]!.high) basses.push(s);
  }
  const third = chord.tones[1]!;
  const fifth = chord.tones[2]!;
  let best: number[] = [];
  let least = Infinity;
  for (const b of basses) for (const t of spots(RANGES[2]!)) for (const a of spots(RANGES[1]!)) {
    const v = [tune, a, t, b];
    let c = 0;
    // Only the parts that are playing have to make sense together.
    const live = v.filter((_, i) => parts[i]);
    for (let i = 0; i < 4; i++) {
      if (!parts[i]) continue;
      const was = from[i];
      if (was !== null && was !== undefined && i > 0) {
        const d = Math.abs(v[i]! - was);
        c += i === 3 ? (d > 4 ? 1.5 + d * 0.3 : d * 0.25) : d === 0 ? 0.35 : d <= 1 ? 0 : d * d * 0.55;
      }
      for (let j = i + 1; j < 4; j++) {
        if (!parts[j]) continue;
        const gap = at(v[i]!) - at(v[j]!);
        if (gap <= 0) c += 60;
        else if (gap < 3) c += gap === 1 ? 14 : 3 + (at(v[j]!) < 57 ? 6 : 0);
        if (mod12(gap) === 1) c += 12;
        if (j === i + 1 && i < 2 && gap > 12) c += (gap - 12) * 1.2;
        if (j === 3 && gap < 7 && at(v[3]!) < 48) c += 5;
        // Parallel fifths and octaves: two players turning into one.
        const x = from[i];
        const y = from[j];
        if (x !== null && x !== undefined && y !== null && y !== undefined && x !== v[i] && y !== v[j] && Math.sign(v[i]! - x) === Math.sign(v[j]! - y)) {
          const before = mod12(key.midi(x) - key.midi(y));
          if (before === mod12(gap) && (before === 0 || before === 7)) c += i === 0 || j === 3 ? 16 : 11;
        }
      }
    }
    const degs = live.map(mod7);
    if (!degs.includes(third)) c += 9;
    if (!degs.includes(chord.root)) c += 4;
    if (!degs.includes(fifth)) c += 1.6;
    const thirds = degs.filter((d) => d === third).length;
    if (thirds > 1) c += third === 6 ? 20 : 3.5;
    for (const d of degs) {
      const k = chord.tones.indexOf(d);
      if (k > 2) c += 0.8;
    }
    // Somebody who can be late for this chord is worth going out of the way for.
    const floor = parts[3] ? b : Math.min(...live);
    for (let i = 0; i < 3; i++) {
      const was = from[i];
      if (!parts[i] || was === null || was === undefined) continue;
      if (leans(key, chord, was, v[i]!, floor, v.filter((_, j) => j !== i && parts[j]))) {
        c -= 5.5;
        break;
      }
    }
    c += Math.abs(at(b) - 46) * 0.06 + Math.abs(at(t) - 57) * 0.05;
    if (c < least) [least, best] = [c, v];
  }
  return best.length ? best : [tune, tune - 2, tune - 4, tune - 9];
}

/**
 * May this part be late for the new chord? It was at home in the old one; over
 * the new bass it's a fourth, a seventh or a ninth, and its place is one step
 * down. A tritone or a semitone rub with somebody else doesn't count.
 */
export function leans(key: Key, chord: Chord, was: number, to: number, bass: number, others: readonly number[]): boolean {
  if (was !== to + 1) return false;
  const over = mod12(key.midi(was) - key.midi(bass, chord));
  if (over !== 5 && over !== 10 && over !== 11 && over !== 2) return false;
  const m = key.midi(was);
  return others.every((o) => {
    const gap = Math.abs(m - key.midi(o, chord));
    return gap !== 1 && gap !== 13 && gap !== 0;
  });
}

/**
 * Every five-note idea that sings: by step, one leap that is answered by a step
 * back, five notes or four, inside a sixth, ending somewhere new.
 */
export const IDEAS: readonly (readonly number[])[] = (() => {
  const out: number[][] = [];
  const moves = [-3, -2, -1, 1, 2, 3, 4];
  for (const a of moves) for (const b of moves) for (const c of moves) for (const d of moves) {
    const m = [a, b, c, d];
    const leaps = m.filter((x) => Math.abs(x) > 1);
    if (leaps.length !== 1) continue;
    const i = m.findIndex((x) => Math.abs(x) > 1);
    if (i === 3) continue;
    if (Math.sign(m[i + 1]!) === Math.sign(m[i]!)) continue;
    const line = m.reduce<number[]>((l, x) => [...l, l[l.length - 1]! + x], [0]);
    if (line[4] === 0 || Math.max(...line) - Math.min(...line) > 5) continue;
    // Seesaws aren't tunes.
    if (new Set(line).size < 4) continue;
    out.push(line);
  }
  return out;
})();
