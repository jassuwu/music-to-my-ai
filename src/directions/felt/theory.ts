/**
 * What the pianist knows: a key, the chords in it, how to get from one to the
 * next without lifting the hand far, and which notes of a tune can rest on
 * which chord. No time in here, and nothing about text.
 *
 * Tunes and chords are counted in scale steps from the tonic (0 is do, 7 is the
 * do above), so an idea can be moved, turned over and still be in key.
 */
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

export interface Chord {
  readonly name: string;
  /** Scale step in the bass. */
  readonly bass: number;
  /** Steps the inner hand wants, most needed first. */
  readonly want: readonly number[];
  /** Steps a tune can come to rest on, best first. */
  readonly rest: readonly number[];
  /** Steps borrowed from the minor, in semitones. */
  readonly bend?: Readonly<Record<number, number>>;
}

const c = (name: string, bass: number, want: number[], rest: number[], bend?: Record<number, number>): Chord =>
  bend ? { name, bass, want, rest, bend } : { name, bass, want, rest };

/**
 * Several colours of each chord. Hardly a plain triad among them: the added
 * second, the sixth, the major seventh and the held fourth are the sound.
 */
export const CHORDS: Readonly<Record<string, readonly Chord[]>> = {
  I: [c("Iadd9", 0, [2, 4, 1, 0], [4, 2, 1]), c("Imaj9", 0, [2, 6, 1, 4], [1, 4, 6]), c("I6/9", 0, [2, 5, 1, 4], [4, 1, 5])],
  "I/3": [c("I/3", 2, [0, 4, 1, 0], [4, 1, 0]), c("Iadd9/3", 2, [1, 4, 0, 4], [4, 1])],
  "I/5": [c("I/5", 4, [2, 0, 1, 4], [2, 1, 4])],
  ii: [c("ii9", 1, [3, 0, 2, 5], [2, 5, 0, 3]), c("ii11", 1, [3, 0, 4, 5], [4, 0, 5])],
  iii: [c("iii7", 2, [4, 1, 6, 2], [1, 6, 4]), c("iii11", 2, [4, 1, 5, 6], [1, 5, 4])],
  IV: [c("IVmaj9", 3, [5, 2, 4, 0], [4, 2, 0, 5]), c("IV6/9", 3, [5, 4, 1, 0], [4, 1, 0]), c("IVadd9", 3, [5, 0, 4, 3], [0, 4, 5])],
  "IV/1": [c("IV/1", 0, [5, 3, 4, 0], [4, 5, 3])],
  V: [c("V9sus", 4, [0, 3, 5, 1], [1, 5, 0]), c("V13sus", 4, [0, 3, 2, 5], [2, 1, 5])],
  /** The doorstep: the fourth has come down to the leading note and stays. */
  "V!": [c("V", 4, [6, 1, 4, 2], [1, 2, 4])],
  "V/7": [c("V/7", 6, [4, 1, 5, 4], [1, 4, 5])],
  vi: [c("vi9", 5, [0, 4, 6, 2], [6, 4, 2, 0]), c("vi11", 5, [0, 4, 1, 2], [1, 2, 4])],
  iv: [c("iv6", 3, [5, 0, 1, 3], [0, 1, 4], { 5: -1 })],
  bVII: [c("bVIImaj9", 6, [1, 5, 0, 3], [1, 0, 5], { 6: -1 })],
  bVI: [c("bVImaj7", 5, [0, 4, 2, 5], [4, 0], { 5: -1, 2: -1 })],
};

/**
 * Where the harmony goes. Each is a walk of a few chords that leads somewhere
 * and doesn't arrive: none of them ends on, or passes through, a plain tonic
 * with its root in the bass. That chord is kept for the end of the reply.
 */
export const OPENINGS: readonly (readonly string[])[] = [
  ["I", "iii", "vi", "IV", "I/3", "ii", "V"],
  ["I", "V/7", "vi", "I/5", "IV", "I/3", "ii", "V"],
  ["I", "IV/1", "V/7", "vi", "IV", "ii", "V"],
  ["I", "vi", "ii", "V", "I/3", "IV", "V"],
  ["I", "IV", "I/3", "ii", "vi", "IV", "V"],
];
export const WALKS: readonly (readonly string[])[] = [
  ["vi", "IV", "I/3", "V/7", "vi", "ii", "V"],
  ["IV", "I/3", "ii", "vi", "IV", "V"],
  ["IV", "iii", "vi", "ii", "iv", "I/3", "V"],
  ["vi", "iii", "IV", "I/3", "ii", "V"],
  ["I/3", "IV", "ii", "V", "vi", "IV", "V"],
  ["iii", "vi", "ii", "V", "IV", "I/3", "V"],
  ["vi", "I/5", "IV", "iv", "I/3", "ii", "V"],
  ["IV", "bVII", "I/3", "ii", "vi", "V"],
  ["bVI", "bVII", "I/3", "IV", "ii", "V"],
];
/** The same on nights and grey mornings: more of the minor side. */
export const DUSK: readonly (readonly string[])[] = [
  ["vi", "iii", "IV", "I/3", "ii", "V"],
  ["ii", "vi", "IV", "iv", "I/3", "V"],
  ["vi", "ii", "V", "iii", "IV", "V"],
  ["IV", "iii", "vi", "ii", "iv", "I/3", "V"],
  ["vi", "I/5", "IV", "iv", "I/3", "ii", "V"],
];
/** Lists go down the stairs or up them, in tenths with the tune. */
export const STAIRS = {
  down: ["I", "V/7", "vi", "I/5", "IV", "I/3", "ii"],
  up: ["I/3", "IV", "I/5", "vi", "V/7", "I", "ii"],
} as const;

export class Key {
  /** The do nearest middle C. */
  readonly do: number;
  constructor(readonly tonic: number) {
    const t = ((tonic % 12) + 12) % 12;
    this.do = t > 6 ? 48 + t : 60 + t;
  }

  /** Scale step to MIDI, with whatever the chord has borrowed. */
  midi(step: number, chord?: Chord): number {
    const deg = mod7(step);
    return this.do + 12 * Math.floor(step / 7) + MAJOR[deg]! + (chord?.bend?.[deg] ?? 0);
  }

  /** The nearest step of the scale to a MIDI note. */
  step(midi: number): number {
    let best = 0;
    let off = Infinity;
    const guess = Math.round(((midi - this.do) / 12) * 7);
    for (let s = guess - 2; s <= guess + 2; s++) {
      const d = Math.abs(this.midi(s) - midi);
      if (d < off) [off, best] = [d, s];
    }
    return best;
  }
}

export const mod7 = (n: number): number => ((n % 7) + 7) % 7;

/** Twelve bits: which pitch classes may ring on through the pedal change. */
export function mask(key: Key, chord: Chord): number {
  let m = 0;
  for (const s of [chord.bass, ...chord.want]) m |= 1 << (((key.midi(s, chord) % 12) + 12) % 12);
  return m;
}

/** The step nearest `near` that the chord lets a tune rest on. */
export function settle(chord: Chord, near: number, lean = 0, among: readonly number[] = chord.rest, fuss = 0.35): number {
  let best = near;
  let cost = Infinity;
  for (let s = near - 5; s <= near + 5; s++) {
    const rank = among.indexOf(mod7(s));
    if (rank < 0) continue;
    // Close matters most, then how good a resting place it is, then direction.
    const v = Math.abs(s - near) + rank * fuss - Math.sign(s - near) * lean * 0.8;
    if (v < cost) [cost, best] = [v, s];
  }
  return best;
}

export interface Frame {
  readonly bass: number;
  readonly tune: number;
  readonly low: number;
  readonly high: number;
  readonly count: number;
}

/**
 * The inner hand. Of every way to hold this chord, the one that moves the
 * fingers least from where they are, leaves room under the tune, and doesn't
 * grind low down.
 */
export function voice(key: Key, chord: Chord, from: readonly number[], f: Frame): number[] {
  const spots: { p: number; deg: number }[] = [];
  for (let s = key.step(f.low) - 1; s <= key.step(f.high) + 1; s++) {
    const deg = mod7(s);
    const p = key.midi(s, chord);
    if (p >= f.low && p <= f.high && p > f.bass + 2 && chord.want.includes(deg)) spots.push({ p, deg });
  }
  let best: number[] = [];
  let least = Infinity;
  const hand: { p: number; deg: number }[] = [];
  const weigh = (): void => {
    let v = 0;
    let mean = 0;
    for (let i = 0; i < hand.length; i++) {
      const { p, deg } = hand[i]!;
      mean += p / hand.length;
      if (from.length === hand.length) v += Math.abs(p - from[i]!);
      const gap = ((f.tune - p) % 12 + 12) % 12;
      if (gap === 1) v += 14;
      if (gap === 11) v += f.tune - p < 12 ? 6 : 2;
      for (let j = 0; j < i; j++) if (hand[j]!.deg === deg) v += deg === chord.want[0] ? 9 : 5;
      if (i === 0) {
        if (f.bass < 48 && p - f.bass < 7) v += 7;
        continue;
      }
      const apart = p - hand[i - 1]!.p;
      // A half step is a colour above middle C and a growl an octave under it.
      if (apart === 1) v += p < 58 ? 30 : 8;
      else if (apart < 3 && p < 60) v += p < 55 ? 16 : 6;
      else if (apart > 8) v += (apart - 8) * 1.5;
    }
    chord.want.forEach((deg, i) => {
      if (!hand.some((h) => h.deg === deg)) v += [14, 8, 4, 1][i] ?? 0;
    });
    const top = hand[hand.length - 1]!.p;
    if (f.tune - top < 3) v += (3 - (f.tune - top)) * 6;
    v += Math.abs(mean - (f.low + f.high) / 2) * 0.35;
    // Bass and a finger marching the same way in fifths or octaves.
    if (v < least) {
      least = v;
      best = hand.map((h) => h.p);
    }
  };
  const reach = (at: number): void => {
    if (hand.length === f.count) return weigh();
    for (let i = at; i <= spots.length - (f.count - hand.length); i++) {
      hand.push(spots[i]!);
      reach(i + 1);
      hand.pop();
    }
  };
  reach(0);
  if (!best.length) return spots.slice(0, f.count).map((s) => s.p);
  // With no room to open it out, three fingers and no growl beats four with one.
  if (best.length > 3) {
    const low = best.findIndex((p, i) => i > 0 && p < 58 && p - best[i - 1]! === 1);
    const rank = (p: number): number => chord.want.indexOf(mod7(key.step(p)));
    if (low > 0) best.splice(rank(best[low]!) > rank(best[low - 1]!) ? low : low - 1, 1);
  }
  return best;
}

/** The bass note for a chord: near the last one, in the warm octave and a half. */
export function ground(key: Key, chord: Chord, last: number, low = 33, high = 49): number {
  let best = 40;
  let cost = Infinity;
  for (let o = -4; o <= 0; o++) {
    const p = key.midi(chord.bass + o * 7, chord);
    if (p < low || p > high) continue;
    const v = Math.abs(p - last) + Math.abs(p - 41) * 0.45;
    if (v < cost) [cost, best] = [v, p];
  }
  return best;
}

/**
 * Every four-note idea worth remembering: starts with a small move, has exactly
 * one leap, comes back from the leap by step, and doesn't end where it began.
 * As steps from its first note.
 */
export const IDEAS: readonly (readonly number[])[] = (() => {
  const out: number[][] = [];
  const moves = [-3, -2, -1, 1, 2, 3, 4];
  for (const a of moves) for (const b of moves) for (const d of moves) {
    const leaps = [a, b, d].filter((m) => Math.abs(m) >= 3);
    const steps = [a, b, d].filter((m) => Math.abs(m) === 1);
    if (leaps.length !== 1 || steps.length < 1) continue;
    if (Math.abs(b) >= 3 && Math.sign(d) === Math.sign(b)) continue;
    if (Math.abs(a) >= 3 && (Math.sign(b) === Math.sign(a) || Math.abs(b) > 2)) continue;
    if (Math.abs(d) >= 3) continue;
    const line = [0, a, a + b, a + b + d];
    if (line[3] === 0 || new Set(line).size < 4) continue;
    if (Math.max(...line) - Math.min(...line) > 5) continue;
    out.push(line);
  }
  return out;
})();
