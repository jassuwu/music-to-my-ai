import { parse, type Frets } from "./fretboard";

/**
 * The songbook. Two guitars' worth of chord shapes, the ways they follow one
 * another, and the small ideas tunes get made from. Everything here is written
 * out by hand, low string to high, the way you'd write it for a friend. "x" is
 * a string left alone.
 *
 * The composer never invents a shape. It picks one, and moves a spare finger.
 */
export type Degree =
  | "I" | "I6" | "IVp" | "ii" | "iii" | "IV" | "IV6" | "Vs" | "V" | "V6" | "vi"
  // From next door, for the far side of a long reply.
  | "bVII" | "bVI" | "bIII" | "iv";

export interface Harmony {
  /** Bass note, semitones over the key. */
  readonly bass: number;
  /** What the chord is made of, semitones over the key. */
  readonly tones: readonly number[];
  /** Notes that aren't in it but love it. */
  readonly colour: readonly number[];
  /** The seven notes a tune can walk on while it holds. */
  readonly scale: readonly number[];
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MIXO = [0, 2, 4, 5, 7, 9, 10];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

export const HARMONY: Record<Degree, Harmony> = {
  I: { bass: 0, tones: [0, 4, 7], colour: [2, 9, 11, 5], scale: MAJOR },
  I6: { bass: 4, tones: [0, 4, 7], colour: [2, 9], scale: MAJOR },
  IVp: { bass: 0, tones: [5, 9, 0], colour: [2, 7], scale: MAJOR },
  ii: { bass: 2, tones: [2, 5, 9, 0], colour: [7, 4], scale: MAJOR },
  iii: { bass: 4, tones: [4, 7, 11, 2], colour: [0], scale: MAJOR },
  IV: { bass: 5, tones: [5, 9, 0], colour: [7, 2, 4], scale: MAJOR },
  IV6: { bass: 9, tones: [5, 9, 0], colour: [7, 2, 4], scale: MAJOR },
  Vs: { bass: 7, tones: [7, 0, 5, 2], colour: [9, 4], scale: MAJOR },
  V: { bass: 7, tones: [7, 11, 2], colour: [5, 0, 9], scale: MAJOR },
  V6: { bass: 11, tones: [7, 11, 2], colour: [5, 0, 9], scale: MAJOR },
  vi: { bass: 9, tones: [9, 0, 4, 7], colour: [2, 11], scale: MAJOR },
  bVII: { bass: 10, tones: [10, 2, 5], colour: [0, 7, 9], scale: MIXO },
  bVI: { bass: 8, tones: [8, 0, 3, 7], colour: [2], scale: MINOR },
  bIII: { bass: 3, tones: [3, 7, 10], colour: [0, 2, 5], scale: MINOR },
  iv: { bass: 5, tones: [5, 8, 0], colour: [7, 2], scale: MINOR },
};

export interface Book {
  readonly id: string;
  readonly open: readonly number[];
  /** The key, MIDI, capo off. */
  readonly tonic: number;
  /** Where a tune is comfortable, MIDI, capo off. */
  readonly low: number;
  readonly high: number;
  readonly shapes: Record<Degree, readonly Frets[]>;
  /** Parallel tenths up the neck: [bass string, fret, top string, fret], under and over a droning string. */
  readonly tenths: readonly (readonly [number, number, number, number])[];
  readonly drones: readonly number[];
  /** Two-finger grips on the low strings for code, and the chord each belongs to. */
  readonly grips: readonly { readonly on: Degree; readonly frets: Frets }[];
  /** Low, covered notes for thinking: [string, fret]. */
  readonly murmur: readonly (readonly [number, number])[];
  /** Every string that belongs to home. Rolled once, at the end. */
  readonly home: readonly Frets[];
  /** The doorstep: fourths stacked on fourths, and the fret the top string lifts to. */
  readonly ask: readonly { readonly frets: Frets; readonly lift: number }[];
  /** Natural harmonics that belong to home: [string, 12 or 7 or 5]. */
  readonly bells: readonly (readonly [number, number])[];
}

const all = (...shapes: string[]): Frets[] => shapes.map(parse);

/** D A D G A D. Three Ds, two As and a G that never quite agrees with them. */
export const OPEN: Book = {
  id: "open",
  open: [38, 45, 50, 55, 57, 62],
  tonic: 62,
  low: 57,
  high: 74,
  shapes: {
    I: all("0 0 4 2 0 0", "0 0 0 2 0 4", "0 0 4 2 0 2", "0 0 0 2 5 4", "0 0 7 7 9 7", "0 0 0 2 0 2", "0 0 0 7 9 7", "0 0 0 11 9 12"),
    I6: all("4 0 0 2 0 0", "4 x 0 2 0 2", "4 x 0 2 5 4", "4 0 0 2 0 x"),
    IVp: all("0 x 0 0 2 0", "0 x 0 0 2 5", "0 x 0 0 10 9", "0 x 0 4 5 5", "0 x 0 0 5 5"),
    ii: all("2 2 0 0 0 0", "2 2 0 0 2 0", "2 x 0 0 2 5", "2 2 2 0 0 2", "2 x 2 0 2 2", "x 7 x 0 7 9", "x 7 x 0 7 5"),
    iii: all("4 x 2 2 0 2", "4 x 2 2 4 2"),
    IV: all("5 x 0 0 2 0", "5 5 0 0 0 0", "5 x 0 0 2 2", "5 x 0 0 2 4", "5 x 0 4 5 5", "5 x 5 7 x 7", "5 x 5 7 x 9"),
    IV6: all("x 2 0 0 2 0", "x 2 0 0 0 0", "x 2 0 0 2 5", "9 x 0 0 10 9"),
    Vs: all("x 0 0 0 0 2", "x 0 2 2 0 0", "x 0 2 0 0 0", "x 0 7 7 7 7", "x 0 2 0 5 5", "x 0 0 0 7 9", "x 0 0 0 7 5"),
    V: all("x 0 2 2 4 2", "x 0 2 0 4 2", "x 0 7 6 7 7", "x 0 7 6 7 9"),
    V6: all("x 4 2 2 0 2", "x 4 2 0 0 0", "x 4 2 2 0 5", "x 4 x 6 7 7"),
    vi: all("x 2 4 2 0 0", "x 2 0 2 2 0", "x 2 4 2 0 2", "x 2 4 4 2 4", "x 2 4 2 5 4", "9 x 9 7 9 7", "9 x 0 7 9 9"),
    bVII: all("x 3 2 0 0 0", "x 3 2 0 3 0", "x 3 2 0 3 2", "x 3 5 0 3 5", "x 3 2 0 3 5"),
    bVI: all("x 1 0 2 0 0", "x 1 3 2 0 0", "x 1 3 2 0 3", "8 x 0 7 8 7"),
    bIII: all("3 0 3 2 0 0", "3 x 3 2 3 0"),
    iv: all("5 5 0 3 0 0", "5 x 0 3 5 0", "5 x 5 7 5 8"),
  },
  tenths: [
    [0, 4, 4, 0], [0, 5, 4, 2], [1, 0, 4, 4], [1, 2, 4, 5], [1, 4, 4, 7], [1, 5, 4, 9], [1, 7, 4, 10],
  ],
  drones: [3, 2, 5],
  grips: [
    { on: "I", frets: parse("0 0 0 2 0 0") },
    { on: "vi", frets: parse("x 2 0 2 2 0") },
    { on: "IV", frets: parse("5 5 0 0 0 0") },
    { on: "ii", frets: parse("2 2 0 0 0 0") },
    { on: "bVII", frets: parse("x 3 2 0 0 0") },
    { on: "Vs", frets: parse("x 0 2 2 0 0") },
  ],
  murmur: [[1, 0], [1, 2], [2, 0], [0, 5], [1, 4], [2, 2], [0, 2]],
  home: all("0 0 4 2 0 0", "0 0 0 2 5 4"),
  ask: [
    { frets: parse("x 0 0 0 0 0"), lift: 2 },
    { frets: parse("x 0 2 0 0 0"), lift: 2 },
  ],
  bells: [[2, 12], [5, 12], [4, 7]],
};

/** E A D G B E, in G. The one everybody learned first, and still the friendliest. */
export const PORCH: Book = {
  id: "porch",
  open: [40, 45, 50, 55, 59, 64],
  tonic: 55,
  low: 59,
  high: 74,
  shapes: {
    I: all("3 x 0 0 0 3", "3 x 0 0 3 3", "3 x 0 0 0 0", "3 x 0 0 0 2", "3 x 5 4 3 5", "3 2 0 0 0 0", "x x 5 7 8 7"),
    I6: all("x 2 0 0 0 3", "x 2 0 0 3 3", "x 2 0 0 3 0", "x 2 0 0 3 5", "7 x 0 7 8 7"),
    IVp: all("3 3 2 0 1 0", "3 x 2 0 1 3", "3 x 5 5 5 3"),
    ii: all("x 0 2 0 1 0", "x 0 2 0 1 3", "x 0 2 2 1 0", "x 0 5 5 5 5", "x 0 5 5 5 7", "x 0 7 5 5 8"),
    iii: all("x 2 0 2 0 2", "x 2 4 2 3 2", "x 2 4 2 3 5", "7 x 7 7 7 7"),
    IV: all("x 3 2 0 3 0", "x 3 2 0 3 3", "x 3 2 0 0 0", "x 3 2 0 1 0", "x 3 5 5 5 3", "8 x 5 5 5 7", "8 x 5 5 5 5"),
    IV6: all("0 3 2 0 1 0", "0 3 2 0 3 3", "0 x 2 0 1 3", "0 x 5 5 5 7"),
    Vs: all("x 0 0 2 1 3", "x x 0 0 1 3", "x x 0 2 1 0", "x 5 5 5 5 5", "x 5 5 5 5 8"),
    V: all("x x 0 2 3 2", "x x 0 2 3 5", "x 5 4 2 3 2", "x 5 x 7 7 5"),
    V6: all("2 x 0 2 3 2", "2 0 0 2 3 0", "2 x 0 2 3 3", "2 x 0 2 3 5"),
    vi: all("0 2 2 0 3 0", "0 2 0 0 0 0", "0 2 2 0 3 3", "0 2 4 0 0 0", "0 7 5 0 8 7", "0 x 5 4 5 7", "0 7 9 9 8 7"),
    bVII: all("1 x 3 2 1 0", "1 x 3 2 1 3", "x x 3 0 1 0", "x 8 7 5 6 5"),
    bVI: all("x 6 5 3 3 3"),
    bIII: all("x 1 0 3 3 1", "x 1 3 0 3 1", "6 x 0 7 6 6"),
    iv: all("x 3 1 0 1 3", "x 3 5 5 4 3"),
  },
  tenths: [
    [0, 3, 4, 0], [1, 0, 4, 1], [1, 2, 4, 3], [1, 3, 4, 5], [1, 5, 4, 7], [1, 7, 4, 8], [1, 9, 4, 10], [1, 10, 4, 12],
  ],
  drones: [3, 3, 2],
  grips: [
    { on: "I", frets: parse("3 2 0 0 0 0") },
    { on: "vi", frets: parse("0 2 2 0 0 0") },
    { on: "IV", frets: parse("x 3 2 0 3 0") },
    { on: "ii", frets: parse("x 0 2 2 1 0") },
    { on: "V6", frets: parse("2 0 0 2 3 0") },
    { on: "IV6", frets: parse("0 3 2 0 1 0") },
  ],
  murmur: [[0, 3], [1, 2], [0, 0], [1, 0], [2, 0], [1, 3], [2, 2]],
  home: all("3 2 0 0 0 3", "3 x 0 0 3 3"),
  ask: [
    { frets: parse("x 5 5 5 5 5"), lift: 5 },
    { frets: parse("x 0 0 0 1 0"), lift: 0 },
  ],
  bells: [[3, 12], [4, 12], [2, 7]],
};

export const BOOKS: readonly Book[] = [OPEN, PORCH];

/**
 * Roads. A paragraph walks one, a chord a sentence or so. Each is chosen for
 * its bass line first, and each ends somewhere that could go home or could not.
 */
export type Country = "home" | "warm" | "blue" | "far";

export const ROADS: Record<Country, readonly (readonly Degree[])[]> = {
  home: [
    ["I", "I6", "IV", "Vs"],
    ["I", "vi", "IV", "Vs"],
    ["I", "IVp", "I", "V6", "vi", "IV"],
    ["I", "bVII", "IV6", "IV"],
    ["I6", "ii", "IV", "Vs"],
    ["I", "V6", "vi", "I6", "IV", "Vs"],
  ],
  warm: [
    ["IV", "I6", "ii", "Vs"],
    ["IV", "V", "vi", "I6"],
    ["ii", "I6", "IV", "V"],
    ["IV6", "IV", "I6", "ii", "Vs"],
  ],
  blue: [
    ["vi", "IV", "I6", "Vs"],
    ["vi", "V6", "I", "IV"],
    ["vi", "ii", "IV", "V"],
    ["vi", "iii", "IV", "I6", "ii", "Vs"],
  ],
  far: [
    ["bVII", "IV6", "I", "Vs"],
    ["bVI", "bVII", "I6", "IV"],
    ["bIII", "bVII", "IV", "I6"],
    ["IV", "iv", "I6", "ii", "Vs"],
  ],
};

/**
 * What tunes get made from. Under every tune is a line that would bore you on
 * its own: one note a chord, mostly moving by step. The idea is what the
 * fingers do on the way from each of those to the next, in steps of the scale
 * counted from it. Two endings each, so it can be said twice and mean it.
 */
export const IDEAS: readonly (readonly [readonly number[], readonly number[]])[] = [
  [[0, 2, 1, 0], [0, 2, 1, -1]],
  [[0, -1, 1, 0], [0, -1, 1, 2]],
  [[0, 1, 2, 0], [0, 1, 2, 3]],
  [[0, -2, -1, 0], [0, -2, -1, 1]],
  [[0, 3, 2, 1], [0, 3, 2, 0]],
  [[0, 1, 0, -2], [0, 1, 0, 2]],
  [[0, -1, -2, 0], [0, -1, -2, -3]],
  [[0, 4, 2, 1], [0, 4, 2, 3]],
];

/** Where that line goes over a paragraph, in steps, a chord at a time. */
export const LINES: readonly (readonly number[])[] = [
  [-1, -1, -1, 3, -1, -1],
  [1, 1, 2, -1, -1, -2],
  [-1, -1, 1, 1, 1, -3],
  [1, -1, 2, 1, -2, -1],
  [2, -1, -1, 2, -1, -1],
];
/** How high each paragraph sets out, as a share of the tune's range. */
export const HEIGHTS: readonly (readonly number[])[] = [
  [0.55, 0.35, 0.75, 0.45],
  [0.4, 0.65, 0.5, 0.8],
  [0.7, 0.5, 0.35, 0.6],
];
