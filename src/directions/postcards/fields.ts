/**
 * What the three of them agree on: a key, and the fields in it. A field is a
 * chord with its edges taken off, a handful of notes that sound well in any
 * order, over one low bar. No time in here, and nothing about text.
 *
 * Everything is counted in scale steps from the tonic (0 is do, 7 the do above),
 * so a pattern can stay where it is while the field moves underneath it.
 */
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

export interface Field {
  readonly name: string;
  /** Scale step of the low bar. */
  readonly bass: number;
  /** What the vibraphone holds, most needed first. */
  readonly tones: readonly number[];
  /** Where a tune can stand, best first. */
  readonly rest: readonly number[];
  /** Steps borrowed from next door, in semitones. */
  readonly bend?: Readonly<Record<number, number>>;
}

const f = (name: string, bass: number, tones: number[], rest: number[], bend?: Record<number, number>): Field =>
  bend ? { name, bass, tones, rest, bend } : { name, bass, tones, rest };

/** Sixths and ninths everywhere. Not a plain triad in the book. */
export const FIELDS = {
  I: f("I", 0, [2, 4, 1, 5], [4, 1, 2, 5]),
  "I/3": f("I/3", 2, [4, 0, 1, 5], [4, 1, 0]),
  "I/5": f("I/5", 4, [2, 5, 1, 0], [2, 1, 5]),
  ii: f("ii", 1, [3, 0, 4, 5], [4, 5, 0, 2]),
  iii: f("iii", 2, [4, 6, 1, 5], [1, 4, 6]),
  IV: f("IV", 3, [5, 0, 4, 1], [4, 0, 1, 5]),
  /** With the seventh, which lets the raised-fourth sunlight in. */
  "IV+": f("IV+", 3, [5, 2, 4, 0], [2, 4, 5]),
  /** Held fourths: a door left open. */
  V: f("V", 4, [0, 1, 3, 5], [1, 5, 0]),
  /** The same door with the leading note in it. Wants something. */
  "V+": f("V+", 4, [6, 1, 2, 5], [1, 2, 5]),
  vi: f("vi", 5, [0, 4, 1, 2], [1, 4, 2, 0]),
  /** The major chord on the second step: a little lift, straight off a car radio in 1984. */
  II: f("II", 1, [3, 0, 5, 2], [5, 2, 0], { 3: 1 }),
  bVII: f("bVII", 6, [1, 5, 0, 3], [1, 0, 5], { 6: -1 }),
  bVI: f("bVI", 5, [0, 4, 6, 2], [0, 4], { 5: -1, 2: -1, 6: -1 }),
  bIII: f("bIII", 2, [4, 1, 3, 6], [1, 4], { 2: -1, 6: -1 }),
} satisfies Record<string, Field>;
export type Name = keyof typeof FIELDS;

/**
 * Where it goes. Every one of these leads somewhere and stops short of home:
 * the tonic with its own bar under it is struck low once, when the reply ends.
 */
export const OPENINGS: readonly (readonly Name[])[] = [
  ["I", "IV", "I/3", "V"],
  ["IV+", "I/3", "ii", "V"],
  ["I", "vi", "IV", "V"],
  ["IV", "V+", "iii", "vi"],
  ["I", "iii", "IV", "V"],
  ["I/3", "IV+", "vi", "V"],
];
export const WALKS: readonly (readonly Name[])[] = [
  ["IV+", "V+", "iii", "vi"],
  ["IV", "I/3", "ii", "V"],
  ["vi", "IV+", "I/5", "V"],
  ["ii", "V+", "iii", "vi"],
  ["vi", "II", "IV", "V"],
  ["I/3", "IV", "vi", "V+"],
  ["ii", "I/3", "IV+", "V"],
  ["IV+", "iii", "ii", "I/5"],
  ["iii", "vi", "II", "V"],
];
/** Round the back of the houses. For the middle of long ones, and evenings. */
export const LANES: readonly (readonly Name[])[] = [
  ["bVII", "IV", "I/3", "V"],
  ["bVI", "bVII", "I/3", "IV"],
  ["IV+", "bVII", "vi", "V"],
  ["bIII", "IV", "bVII", "V"],
  ["ii", "bVI", "bVII", "V"],
];
/**
 * A list walks up the street, a door at a time, and back if it's a long street.
 * Bass and top climb together, a third apart or a fifth.
 */
export const STREETS: readonly { readonly doors: readonly Name[]; readonly over: number }[] = [
  { doors: ["I/3", "IV", "V+", "vi", "bVII", "I"], over: 2 },
  { doors: ["iii", "IV", "V+", "vi", "bVII", "I"], over: 4 },
];
export const ROWS: readonly (readonly Name[])[] = [
  ["IV", "I/3", "ii", "V"],
  ["IV+", "V+", "iii", "vi"],
  ["vi", "IV", "I/3", "V"],
];

export const mod7 = (n: number): number => ((n % 7) + 7) % 7;
export const mod12 = (n: number): number => ((Math.round(n) % 12) + 12) % 12;

export class Key {
  /** The do nearest middle C, G3 to F#4. */
  readonly do: number;
  constructor(readonly tonic: number) {
    const t = mod12(tonic);
    this.do = t > 6 ? 48 + t : 60 + t;
  }
  midi(step: number, field?: Field): number {
    const deg = mod7(step);
    return this.do + 12 * Math.floor(step / 7) + MAJOR[deg]! + (field?.bend?.[deg] ?? 0);
  }
  /** The step nearest a MIDI note. */
  step(midi: number): number {
    const guess = Math.round(((midi - this.do) / 12) * 7);
    let best = guess;
    for (let s = guess - 2; s <= guess + 2; s++) if (Math.abs(this.midi(s) - midi) < Math.abs(this.midi(best) - midi)) best = s;
    return best;
  }
}

/** Twelve bits: what may go on ringing when the pedal changes. */
export function mask(key: Key, field: Field): number {
  let m = 0;
  for (const s of [field.bass, ...field.tones]) m |= 1 << mod12(key.midi(s, field));
  return m;
}

/** Would this step sit a semitone above something the field is holding? */
export function rubs(key: Key, field: Field, step: number): boolean {
  const m = mod12(key.midi(step, field));
  return [field.bass, ...field.tones].some((s) => mod12(m - key.midi(s, field)) === 1);
}

/** The step nearest `near` where a tune can stand. `lean` prefers up or down. */
export function settle(field: Field, near: number, lean = 0, among: readonly number[] = field.rest): number {
  let best = near;
  let cost = Infinity;
  for (let s = near - 4; s <= near + 4; s++) {
    const rank = among.indexOf(mod7(s));
    if (rank < 0) continue;
    const c = Math.abs(s - near) + rank * 0.25 - Math.sign(s - near) * lean * 0.7;
    if (c < cost) [cost, best] = [c, s];
  }
  return best;
}

/** The low bar for a field: near the last one, and never the low do. That one's saved. */
export function ground(key: Key, field: Field, last: number): number {
  let best = 0;
  let cost = Infinity;
  for (let o = -4; o <= 1; o++) {
    const p = key.midi(field.bass + o * 7, field);
    if (field.bass === 0 ? p < 50 || p > 61 : p < 43 || p > 57) continue;
    const c = Math.abs(p - last) + Math.max(0, p - 52) * 0.7;
    if (c < cost) [cost, best] = [c, p];
  }
  return best;
}

/**
 * The vibraphone's four mallets. Of every way to hold the field, the one that
 * moves least from the last, spreads its hands, and stays out from under the tune.
 */
export function hold(key: Key, field: Field, from: readonly number[], low: number, high: number): number[] {
  const bars: { p: number; deg: number }[] = [];
  for (let s = key.step(low) - 1; s <= key.step(high) + 1; s++) {
    const p = key.midi(s, field);
    if (p >= low && p <= high && field.tones.includes(mod7(s))) bars.push({ p, deg: mod7(s) });
  }
  const n = Math.min(4, bars.length);
  let best: number[] = bars.slice(0, n).map((b) => b.p);
  let least = Infinity;
  const hand: { p: number; deg: number }[] = [];
  const weigh = (): void => {
    let c = 0;
    for (let i = 0; i < n; i++) {
      const { p, deg } = hand[i]!;
      if (from.length === n) c += Math.abs(p - from[i]!);
      for (let j = 0; j < i; j++) if (hand[j]!.deg === deg) c += 7;
      if (i === 0) continue;
      const apart = p - hand[i - 1]!.p;
      // A second is lovely up high and grit down low.
      if (apart === 1) c += 12;
      else if (apart === 2) c += p < 62 ? 5 : 0.5;
      else if (apart > 7) c += (apart - 7) * 1.5;
    }
    field.tones.slice(0, 3).forEach((deg, i) => {
      if (!hand.some((h) => h.deg === deg)) c += [12, 7, 3][i]!;
    });
    c += Math.abs((hand[0]!.p + hand[n - 1]!.p) / 2 - (low + high) / 2) * 0.4;
    if (c < least) [least, best] = [c, hand.map((h) => h.p)];
  };
  const reach = (at: number): void => {
    if (hand.length === n) return weigh();
    for (let i = at; i <= bars.length - (n - hand.length); i++) {
      hand.push(bars[i]!);
      reach(i + 1);
      hand.pop();
    }
  };
  if (n > 0) reach(0);
  return best;
}
