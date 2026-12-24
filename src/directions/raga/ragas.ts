/**
 * Eight ragas, one after another round the clock.
 *
 * The time theory followed is the Hindustani one (samay chakra): Bhatkhande's,
 * as David Clarke and Vijay Rajput set it out in "Rāgs Around the Clock"
 * (Open Book Publishers 2024, doi 10.11647/OBP.0313, sections 1.6 and 2.5).
 * Carnatic music has mostly let the association go, so it isn't Carnatic.
 * Ascent, descent, vadi and samvadi are from the same book, except:
 *
 *   Alhaiya Bilaval  The Raga Guide (Bor, ed., Nimbus 1999): the chalan is theirs
 *   Madhuvanti       a twentieth century raga, not in Bhatkhande. Late afternoon,
 *                    vadi Pa, by common practice (en.wikipedia.org/wiki/Madhuvanti,
 *                    ragajunglism.org/ragas/madhuvanti)
 *
 * The day has a shape, and it is Bhatkhande's: the two twilights take the flat
 * second with the natural third; the hours after each take natural 2, 3 and 6;
 * the long middle of day and night take the flat third or seventh. The plain
 * fourth belongs to the morning, the sharp one to the evening.
 *
 * Notation. S r R g G m M P d D n N, capital is natural, small is flat, M is the
 * sharp fourth. After a letter:
 *   ,  octave below      '  octave above
 *   -  rested on         .  passed through
 *   ~  shaken when held
 * Before it:
 *   ^  reached by pulling the string, not by a new stroke
 *   (x) touched from x first
 */
export const LETTERS = ["S", "r", "R", "g", "G", "m", "M", "P", "d", "D", "n", "N"] as const;

export interface Swara {
  /** Semitones from the middle Sa, before tuning. */
  readonly p: number;
  /** How long it wants, against an ordinary note. */
  readonly long: number;
  readonly rest: boolean;
  readonly shake: boolean;
  readonly pulled: boolean;
  /** Grace note, semitones from the middle Sa. NaN: none. */
  readonly kan: number;
}

export interface Shake {
  /** Cents below and above the note, and swings a second. */
  readonly under: number;
  readonly over: number;
  readonly rate: number;
}

export interface Raga {
  readonly id: string;
  /** Local hours, from and to. May wrap midnight. */
  readonly hours: readonly [number, number];
  readonly vadi: number;
  readonly samvadi: number;
  /** Cents of each of the twelve places, just. Unused ones stay equal. */
  readonly tuning: readonly number[];
  /** Pitch classes that may be reached from below, left upward, reached from above. */
  readonly upTo: ReadonlySet<number>;
  readonly upFrom: ReadonlySet<number>;
  readonly downTo: ReadonlySet<number>;
  /** Steps the three sets get wrong, "from*12+to" as pitch classes. */
  readonly also: ReadonlySet<number>;
  readonly never: ReadonlySet<number>;
  /** Where a sentence may come to rest. Never Sa: Sa is the end. */
  readonly rests: readonly number[];
  /** The note that wants to move. A question is left on it. */
  readonly door: number;
  /** The second open string: Pa, or Ma where Pa is weak or absent. */
  readonly open: number;
  readonly shakes: ReadonlyMap<number, Shake>;
  /** What a heading moves to: the note the next stretch leans on. */
  readonly houses: readonly number[];
  readonly mukhra: readonly Phrase[];
  readonly mid: readonly Phrase[];
  readonly high: readonly Phrase[];
  readonly low: readonly Phrase[];
  readonly rise: readonly Phrase[];
  /** Three notes at most, home on the last. */
  readonly home: readonly Phrase[];
}

export type Phrase = readonly Swara[];

const pc = (letter: string): number => {
  const i = (LETTERS as readonly string[]).indexOf(letter);
  if (i < 0) throw new Error(`no such note: ${letter}`);
  return i;
};
export const mod12 = (p: number): number => ((p % 12) + 12) % 12;

const TOKEN = /^(\^)?(?:\(([SrRgGmMPdDnN])([,']*)\))?([SrRgGmMPdDnN])([,']*)([-.~]*)$/;
const octave = (marks: string): number => {
  let o = 0;
  for (const c of marks) o += c === "'" ? 12 : -12;
  return o;
};

export function phrase(text: string): Phrase {
  return text.trim().split(/\s+/).map((t) => {
    const m = TOKEN.exec(t);
    if (!m) throw new Error(`can't read ${t} in "${text}"`);
    const tail = m[6]!;
    const rest = tail.includes("-");
    return {
      p: pc(m[4]!) + octave(m[5]!),
      long: rest ? 1.7 : tail.includes(".") ? 0.7 : 1,
      rest,
      shake: tail.includes("~"),
      pulled: m[1] !== undefined,
      kan: m[2] ? pc(m[2]) + octave(m[3]!) : NaN,
    };
  });
}

export function spell(p: number): string {
  const o = Math.floor(p / 12);
  return LETTERS[mod12(p)]! + (o < 0 ? ",".repeat(-o) : "'".repeat(o));
}

const RATIO: Record<string, number> = {
  "1/1": 1, "16/15": 16 / 15, "9/8": 9 / 8, "6/5": 6 / 5, "5/4": 5 / 4, "4/3": 4 / 3, "45/32": 45 / 32,
  "3/2": 3 / 2, "8/5": 8 / 5, "5/3": 5 / 3, "27/16": 27 / 16, "16/9": 16 / 9, "9/5": 9 / 5, "15/8": 15 / 8,
};

interface Written {
  id: string;
  hours: [number, number];
  vadi: string;
  samvadi: string;
  /** "S 1/1 R 9/8 ..." */
  tuning: string;
  up: string;
  /** Reached from below but not left upward, if any. */
  notUpFrom?: string;
  down: string;
  also?: string;
  never?: string;
  rests: string;
  door: string;
  open: string;
  shakes?: Record<string, Shake>;
  houses: string;
  mukhra: string[];
  mid: string[];
  high: string[];
  low: string[];
  rise: string[];
  home: string[];
}

const set = (s = ""): Set<number> => new Set(s.split(/\s+/).filter(Boolean).map(pc));
const steps = (s = ""): Set<number> =>
  new Set(s.split(/\s+/).filter(Boolean).map((t) => pc(t[0]!) * 12 + pc(t[1]!)));

function raga(w: Written): Raga {
  const tuning = Array.from({ length: 12 }, (_, i) => i * 100);
  const parts = w.tuning.split(/\s+/);
  for (let i = 0; i < parts.length; i += 2) tuning[pc(parts[i]!)] = 1200 * Math.log2(RATIO[parts[i + 1]!]!);
  const upFrom = set(w.up);
  for (const x of set(w.notUpFrom)) upFrom.delete(x);
  return {
    id: w.id,
    hours: w.hours,
    vadi: pc(w.vadi),
    samvadi: pc(w.samvadi),
    tuning,
    upTo: set(w.up),
    upFrom,
    downTo: set(w.down),
    also: steps(w.also),
    never: steps(w.never),
    rests: w.rests.split(/\s+/).map(pc),
    door: pc(w.door),
    open: pc(w.open),
    shakes: new Map(Object.entries(w.shakes ?? {}).map(([k, v]) => [pc(k), v])),
    houses: w.houses.split(/\s+/).map((t) => phrase(t)[0]!.p),
    mukhra: w.mukhra.map(phrase),
    mid: w.mid.map(phrase),
    high: w.high.map(phrase),
    low: w.low.map(phrase),
    rise: w.rise.map(phrase),
    home: w.home.map(phrase),
  };
}

/** Would a musician go from a to b in one step of this raga? */
export function goes(r: Raga, a: number, b: number): boolean {
  if (a === b) return true;
  const from = mod12(a);
  const to = mod12(b);
  const step = from * 12 + to;
  if (r.never.has(step)) return false;
  if (r.also.has(step)) return true;
  if (Math.abs(b - a) > 12) return false;
  return b > a ? r.upFrom.has(from) && r.upTo.has(to) : r.downTo.has(to);
}

/** Middle Sa plus this many semitones, tuned. */
export const tune = (r: Raga, p: number): number => 12 * Math.floor(p / 12) + r.tuning[mod12(p)]! / 100;

/** Slow and narrow: the note breathes. */
const ANDOLAN: Shake = { under: 22, over: 34, rate: 2.6 };
/** Leaning on the note above, as a veena player pulls one. */
const KAMPITA: Shake = { under: 8, over: 70, rate: 4.1 };

export const RAGAS: readonly Raga[] = [
  raga({
    // First light. The second and sixth are flat and never quite still.
    id: "bhairav",
    hours: [4, 7],
    vadi: "d", samvadi: "r",
    tuning: "S 1/1 r 16/15 G 5/4 m 4/3 P 3/2 d 8/5 N 15/8",
    up: "S r G m P d N",
    down: "S N d P m G r",
    never: "rN",
    rests: "P G m d",
    door: "N",
    open: "P",
    shakes: { r: ANDOLAN, d: ANDOLAN },
    houses: "G d S' m",
    mukhra: ["G. m. (N)d-~ P", "S r.~ G m- ^G", "G m P- ^m G.", "m. P (N)d-~ ^P m G", "G. m r-~ ^G m", "P. d-~ ^P m. G-", "r.~ G m- ^G P"],
    mid: ["G m r-~", "m G. m P-", "P m. G m-", "G. m d P-", "m ^G r G m-", "P d.~ P m. G-", "S G. m P-", "m P. G m r-~", "r.~ G m P-", "G m r-~ G. m-", "P m. G r-~", "m. G r-~ G"],
    high: ["m P d N S'-", "d N. S'- ^N d-~", "S' N. d-~ P", "P d N S' r'.~ S'-", "N d. P m. G-", "d-~ ^P m. P-"],
    low: ["S N,. d,-~ P,", "P, d,.~ N, S", "N, S r-~ S", "d,~ ^P, d,. N,-", "S r.~ S N,-", "P,- ^d, P, m,-"],
    rise: ["G m P d N-", "m. P d N- S'. N-", "S G m. P d. N-", "P d. N S' N-"],
    home: ["G ^r S-", "m ^r S-", "N, r ^S-", "d, N, S-"],
  }),
  raga({
    // The working morning: major, with one flat seventh that only ever falls.
    id: "alhaiya bilaval",
    hours: [7, 11],
    vadi: "D", samvadi: "G",
    tuning: "S 1/1 R 9/8 G 5/4 m 4/3 P 3/2 D 5/3 n 16/9 N 15/8",
    up: "S R G P D N",
    down: "S N D P m G R n",
    also: "Gm mn Dn",
    never: "nS nN nP NP Nn mP mS",
    rests: "G P D",
    door: "N",
    open: "P",
    houses: "G D S' P",
    mukhra: ["G. P. D- ^n D P", "G- ^R G P-", "S. G ^R G P- ^m G", "R. G P- ^m G-", "G P. (n)D- P ^m G-", "G. m. R. G P-", "G P D. N. S'-", "D. n D- P ^m G", "S R. G- ^m R. G"],
    mid: ["R G P m. G-", "D. G P ^m G-", "G m. n D- P", "P. D n. D P-", "G ^m R. G P-", "P ^m G m. R G-", "S R. G- P", "D- P. ^m G R G-", "P G. ^m R. G P-", "D P. G- m. R", "G. P D- ^P G", "P- G. ^m R- G"],
    high: ["G P N. D N. S'-", "S' ^n D n. D P-", "P N D. N S'-", "S'. R' ^S' n D-", "D. N. S' R' G'- ^R'", "S' N. ^D N. S'-", "N D- P. D n. D-", "R' S'. n D- P"],
    low: ["S D,. n, D, P,-", "P,. D, N, S R-", "S N,. D,-", "G, P, D,- ^n, D,", "D,. N, S- ^R", "R. S ^N, D,- P,", "P, ^m, G,-"],
    rise: ["G P. D N-", "R G P D N-", "P. D. N S' N-", "G P N. D N-"],
    home: ["m ^R S-", "G ^R S-", "D, N, S-", "R ^N, S-"],
  }),
  raga({
    // Noon. Five notes, no third anywhere, so nothing casts a shadow.
    id: "brindabani sarang",
    hours: [11, 13],
    vadi: "R", samvadi: "P",
    tuning: "S 1/1 R 9/8 m 4/3 P 3/2 n 16/9 N 15/8",
    up: "S R m P N",
    down: "S n P m R",
    also: "Pn SN RN",
    never: "nS nN NP Nm Nn NR nR",
    rests: "R P m",
    door: "N",
    open: "P",
    houses: "R P S' m",
    mukhra: ["N,. S R- ^m R", "R. m P- ^n P", "S R m. R- S", "R m. P n P- ^m R", "m (P)R- m. P-", "n, P,. N, S R-", "R- m. R S R", "P m. R- ^m P"],
    mid: ["P ^m R-", "R m. P-", "m. P ^n P m R-", "S. R m ^R- S", "R- m. P m. R-", "P. n P- ^m", "m R. m P-", "n P. m. R- m", "R. P ^m R-", "m. P- m ^R-", "R m P. n P-"],
    high: ["m P. N S'-", "S' ^n P-", "P N. S' R'- ^S'", "R' S'. n P- m", "S' N. S' ^n P-", "n P. N S'-", "R' m'. R' S'-", "P. n P m. P-"],
    low: ["S ^n, P,-", "P,. N, S- R", "N, S R- S", "m, P,- ^n, P,", "S n,. P, m,-", "P, N,- S. N,", "R. S ^n, P,-"],
    rise: ["R m. P N-", "m P N. S' N-", "S R m P. N-", "P. N S' N-"],
    home: ["m ^R S-", "R ^N, S-", "n, P, S-", "P ^R S-"],
  }),
  raga({
    // After lunch. Leans on the fourth; the second and sixth only on the way down.
    id: "bhimpalasi",
    hours: [13, 16],
    vadi: "m", samvadi: "S",
    tuning: "S 1/1 R 9/8 g 6/5 m 4/3 P 3/2 D 5/3 n 9/5",
    up: "S g m P n",
    down: "S n D P m g R",
    also: "SR",
    never: "Dn DS Rg Rm nm",
    rests: "m P g",
    door: "n",
    open: "m",
    shakes: { g: KAMPITA, n: { under: 6, over: 50, rate: 4.3 } },
    houses: "m P S' g",
    mukhra: ["n,. S m- ^g", "n, S g. m- P", "m- ^g. m P-", "S. g m P- ^g m", "g m. P n D P-", "P- ^m g. m-", "P, n,. S g. m-", "S m- P. g m"],
    mid: ["P m. ^g- m", "g. m P- ^m", "m P. ^g m-", "P n. D P-", "m g R. S g m-", "S m- ^g~", "P. m P ^g- m", "n D. P m-", "g m P. m g-~", "n. P m- P", "g. m P n D. P-", "m P ^m g- m"],
    high: ["m P n. S'-", "P n S'- ^n D P", "S' n. D P-", "n S'. g' R' S'-", "P. n- S' ^n", "S' R'. S' n D- P", "g'. R' S' n- D P", "m P. n- D. P"],
    low: ["S n,. D, P,-", "P, n, S- R. S", "n,- S. ^n, D, P,", "m, P, n,-", "S g ^R S- n,", "P, m,- P,. n,"],
    rise: ["g m P n-", "S g. m P n-", "m P. n S' n-", "P n S'. n-"],
    home: ["g ^R S-", "m g ^S-", "D, P, S-", "P, n, S-"],
  }),
  raga({
    // Four o'clock light: flat third under a sharp fourth, falling onto Pa.
    id: "madhuvanti",
    hours: [16, 17.5],
    vadi: "P", samvadi: "S",
    tuning: "S 1/1 R 9/8 g 6/5 M 45/32 P 3/2 D 5/3 N 15/8",
    up: "S g M P N",
    down: "S N D P M g R",
    also: "SR PD",
    never: "DN DS Rg RM RP NM",
    rests: "P g",
    door: "N",
    open: "P",
    houses: "P g S' N",
    mukhra: ["S g. M P-", "g M. P- ^M g", "P- ^M g. M P", "N,. S g- M P-", "M. P N D P-", "N, S g. M P-", "P. N D P- ^M g", "M g- M. P-"],
    mid: ["D P. M g-", "P ^g- R S", "g. M P- D. P", "M ^g M P-", "P M. ^g R S g-", "S. P- ^M g", "N D. P M- P", "g- M. g R S", "P. D P ^M g-", "N. D P- M g", "g M. P ^g-", "P- D. P M. P"],
    high: ["g M P. N S'-", "P N S'- ^N D P", "S' N. D P-", "N. S' g' R' S'-", "S' R'. S' N- D P", "P N. ^D P-", "g' R' S'. N S'-", "M P N- D. P"],
    low: ["S N,. D, P,-", "P, N, S- R. S", "N,- S. g R S", "M, P,- D,. P,", "S ^N, D, P,- M,. P,", "P, M, ^g, M, P,-"],
    rise: ["g M P N-", "S g. M P N-", "M P N. S' N-", "P. N S' N-"],
    home: ["g ^R S-", "P g ^S-", "P, N, S-", "M ^g S-"],
  }),
  raga({
    // Lamps on. The evening twilight: flat second and sixth, natural third.
    id: "puriya dhanashri",
    hours: [17.5, 19.5],
    vadi: "P", samvadi: "r",
    tuning: "S 1/1 r 16/15 G 5/4 M 45/32 P 3/2 d 8/5 N 15/8",
    up: "r G M P d N S",
    down: "S N d P M G r",
    also: "Nr",
    never: "Sr SG SM Pr PN PS",
    rests: "P G",
    door: "N",
    open: "P",
    houses: "G P S' N",
    mukhra: ["N, r G- M P-", "G. M. P- d. P", "P- ^M G. M r G-", "N,. r. G- M. G", "M d. P- ^M G", "N, r. G M d. P-", "P- M. G M- G", "G- M. r G-"],
    mid: ["M r G-", "d P. M G-", "G M P-", "P d. P ^M G-", "M G. M r. G-", "d. M G- r. G", "P M. d P-", "G- r. G M. P-", "M. G ^r G-", "P M. G- M d P", "r. G- M d. P-", "G. M d- P"],
    high: ["G M d N S'-", "N r' ^N d P-", "S' N. d P-", "M d. N r' S'-", "d N- ^d P", "r' G'. r' S'-", "N. d P M d P-", "M. d N- d. P"],
    low: ["S N,. d, P,-", "M, d, N,- r. S", "N, r S- ^N, d,", "P,- d,. P, M, G,-", "d, N, r. S-", "N,- d, P,"],
    rise: ["G M d N-", "r G M. d N-", "M d N. S' N-", "G. M. d N-"],
    home: ["G ^r S-", "N, r ^S-", "d, N, S-", "M ^r S-"],
  }),
  raga({
    // Evening, the day's work done. Sa and Pa are stepped round on the way up.
    id: "yaman",
    hours: [19.5, 22.5],
    vadi: "G", samvadi: "N",
    tuning: "S 1/1 R 9/8 G 5/4 M 45/32 P 3/2 D 27/16 N 15/8",
    up: "S R G M P D N",
    down: "S N D P M G R",
    also: "NR",
    never: "PS PN SG",
    rests: "G P R",
    door: "N",
    open: "P",
    houses: "G P N S'",
    mukhra: ["N,. R G- ^R", "N, R G. M P-", "G. M P- ^R", "P- ^M G R. G-", "N,. D, N, R G-", "G- M. G R-", "P. M G- R. G", "N, R. G- M. G", "G R. N,. R G-"],
    mid: ["P ^M G-", "R G. M P-", "M G. R G-", "P ^R- G. R", "G M D. P-", "N D P. M G-", "G- R. G M P-", "D. P ^M G R-", "G M. P ^R S. R G-", "N. D P- ^M G", "G. M D- P ^M G", "R. G M- ^G R"],
    high: ["G M D N-", "M D. N S'-", "N R' S'- N", "S' N. D P-", "N D. N- ^D P", "N. R' G'- ^R' S'", "D N S'. N D P-", "M D N. ^D P-"],
    low: ["S N,. D, P,-", "N, D,. N, R-", "D, N, R. S N,-", "M, D, N,-", "R S ^N,- D,. N,", "P,- ^M, D, N,", "N, R- S. N,"],
    rise: ["G M D N-", "R G. M D N-", "M D N. S' N-", "P. M D N-"],
    home: ["G ^R S-", "N, R ^S-", "P ^R S-", "D, N, S-"],
  }),
  raga({
    // Night. Five notes, all flat that can be, resting on the fourth.
    id: "malkauns",
    hours: [22.5, 4],
    vadi: "m", samvadi: "S",
    tuning: "S 1/1 g 6/5 m 4/3 d 8/5 n 9/5",
    up: "S g m d n",
    down: "S n d m g",
    rests: "m g d",
    door: "n",
    open: "m",
    shakes: { g: { under: 6, over: 46, rate: 3.2 } },
    houses: "m d S' g",
    mukhra: ["n,. S m- ^g", "g. m- ^g m d-", "d,. n, S m-", "m- ^g S. g m-", "S g. m d m-", "m d. m g- m", "g. m d. m- g", "d,. n, S- g m-"],
    mid: ["d m. g-~ m", "g m d- m", "m d. ^n d m-", "m ^g- S", "g. m ^g S g m-", "n d. m-", "m. d m g. m-", "S m- ^g~", "d- m. g m-", "g- m. d m. g", "d. n d m-", "m. g- S g. m-"],
    high: ["m d n. S'-", "S' n. d m-", "d n S'- ^n d", "n. S' g' S'-", "g d. n S'- n d", "S'. g' m'- ^g' S'", "n- ^d m. d-", "m d- n. d m"],
    low: ["S n,. d,-", "d, n, S- ^n,", "m, d, n,-", "S ^n, d, m,-", "n,- S. g S", "d,. m, ^g, m,-", "n, d,- n,. S"],
    rise: ["g m d n-", "m d. n S' n-", "S g. m d n-", "d n. S' n-"],
    home: ["m ^g S-", "d, n, S-", "g ^n, S-", "n, g ^S-"],
  }),
];

/** Which one belongs to this hour. */
export function ragaAt(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const i = RAGAS.findIndex(({ hours: [a, b] }) => (a < b ? h >= a && h < b : h >= a || h < b));
  return Math.max(0, i);
}
