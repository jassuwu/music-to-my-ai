import { pick, type Rng } from "../../music/rng";
import { mod7 } from "./theory";

/**
 * The tune: eight notes at most, and one reply is about them. Four that ask,
 * with one leap in them to know it by, and four that answer, all by step, in
 * the same rhythm. Everything the right hand sings after that is one half or
 * the other, or the front of the first half going up a stair.
 *
 * A phrase is only ever as long as the words let it be, so none of these has an
 * ending. Wherever the comma or the full stop comes, the last note is a step
 * away from somewhere it can stay (`compose.ts`, land).
 *
 * Steps are counted from the first note. `beats` is how long each one lasts
 * before the next: 1 is the next words, 2 leaves a word or two under it.
 */
export interface Line {
  readonly steps: readonly number[];
  readonly beats: readonly number[];
}
export interface Tune {
  /** Which note of the scale the first half starts on. It always goes back there. */
  readonly on: number;
  readonly ask: Line;
  readonly answer: Line;
}

/** One leap to know it by, turned back from if it's a big one, and a step at the end to land on. */
const SHAPES: readonly (readonly number[])[] = (() => {
  const out: number[][] = [];
  for (const leap of [2, 3, 4, 5, -2, -3, -4, -5]) for (const x of [1, -1]) for (const y of [1, -1]) {
    const turns = (step: number): boolean => Math.abs(leap) < 3 || step !== Math.sign(leap);
    if (turns(x)) out.push([0, leap, leap + x, leap + x + y]);
    if (turns(y)) out.push([0, x, x + leap, x + leap + y]);
  }
  return out.filter((l) => Math.max(...l) - Math.min(...l) <= 5 && l[3] !== 0);
})();
const ANSWERS: readonly (readonly number[])[] = [
  [0, 1, 0, -1], [0, -1, 0, -1], [0, 1, 2, 1], [0, -1, -2, -3], [0, 1, 0, -2], [0, 2, 1, 0], [0, -1, 1, 0], [0, 1, -1, -2],
];
/** The lilt. Long notes are where the left hand may move. */
const LILTS: readonly (readonly number[])[] = [
  [2, 1, 1, 2], [2, 1, 2, 2], [1, 1, 2, 2], [1, 2, 1, 2], [2, 2, 1, 2], [1, 1, 1, 3],
];

export function tune(r: Rng): Tune {
  const beats = pick(r, LILTS, [4, 3, 3, 2, 2, 2]);
  const on = pick(r, [4, 2, 1, 5], [4, 4, 2, 2]);
  // Over the first chord fa is the one note that grates. It may pass, not lean.
  const fits = SHAPES.filter((l) => l.every((s, i) => mod7(on + s) !== 3 || (i > 0 && i < 3 && beats[i] === 1)));
  return { on, ask: { steps: pick(r, fits), beats }, answer: { steps: pick(r, ANSWERS), beats } };
}

/** The same again, and not the same: what makes it that tune stays, and one small thing doesn't. */
export function vary(l: Line, r: Rng, last: number, ending = false): { line: Line; how: number } {
  let how = ending ? 2 : Math.floor(r() * 4);
  if (how === last) how = (how + 1) % 4;
  const { steps, beats } = l;
  const [a, b] = [steps[2]!, steps[3]!];
  // Leans on the first note from a step above.
  if (how === 1) return { how, line: { steps: [steps[0]! + 1, ...steps], beats: [1, ...beats] } };
  // Steps the other way at the end: up where it came down, down where it went up.
  if (how === 2) return { how, line: { steps: [...steps.slice(0, 3), a - (b - a)], beats } };
  // Takes its time over the third.
  if (how === 3) return { how, line: { steps, beats: [beats[0]!, beats[1]!, beats[2]! + 1, beats[3]!] } };
  return { how: 0, line: l };
}

/** After a good while: the same first three notes, going somewhere else, and another answer. */
export function older(t: Tune, r: Rng): Tune {
  const [a, b, c, d] = t.ask.steps as [number, number, number, number];
  const to = pick(r, [c + 1, c - 1, c + 2, c - 2].filter((s) => s !== d && s !== a && Math.max(a, b, c, s) - Math.min(a, b, c, s) <= 5));
  const beats = r() < 0.4 ? pick(r, LILTS) : t.ask.beats;
  return { on: t.on, ask: { steps: [a, b, c, to ?? d], beats }, answer: { steps: pick(r, ANSWERS), beats } };
}

/** The front of it, and again from higher up. */
export function climb(l: Line, by: number): Line {
  const head = l.steps.slice(0, 3);
  return {
    steps: [...head, ...head.map((s) => s + by), ...head.slice(0, 2).map((s) => s + 2 * by)],
    beats: [l.beats[0]!, l.beats[1]!, 2, l.beats[0]!, l.beats[1]!, 2, l.beats[0]!, 2],
  };
}
