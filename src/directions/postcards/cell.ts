import { pick, type Rng } from "../../music/rng";

/**
 * The tune: a few notes, said again and again while the harmony moves under
 * them. At every full stop one thing about the end of it changes: a note is
 * added, or dropped, or goes somewhere else. The first three stay put for as long
 * as the paragraph does, so you know it when it comes round.
 *
 * Steps are counted from wherever the tune is standing. `on` notes want the low
 * hand under them; the others slip into the gaps between.
 */
export interface Pip {
  readonly s: number;
  readonly on: boolean;
}
export type Cell = readonly Pip[];

/** Three notes to begin with: a hop, and somewhere to go. */
const SEEDS: readonly (readonly number[])[] = [
  [0, 2, 1], [0, 2, 4], [0, -1, 2], [2, 0, 1], [0, 3, 2], [0, 1, 4], [4, 2, 3], [2, 4, 1],
  [0, 4, 2], [3, 1, 2], [0, -2, 1], [1, 0, 3], [4, 3, 0], [2, 3, 0], [0, 3, 1], [3, 4, 1],
];
/** o on the low hand, x between. */
const GAITS = ["oxo", "oox", "xoo", "oxx", "xox", "ooo"] as const;

export function seed(r: Rng): Cell {
  const steps = pick(r, SEEDS);
  const gait = pick(r, GAITS, [4, 3, 3, 2, 2, 1]);
  const turn = r() < 0.3 ? -1 : 1;
  return steps.map((s, i) => ({ s: s * turn, on: gait[i] === "o" }));
}

const span = (c: Cell): number => Math.max(...c.map((p) => p.s)) - Math.min(...c.map((p) => p.s));
/** Worth saying: moves about, isn't a scale, doesn't sprawl. */
const good = (c: Cell): boolean => {
  if (c.length < 3 || span(c) > 7 || span(c) < 2) return false;
  let leaps = 0;
  for (let i = 1; i < c.length; i++) {
    const d = Math.abs(c[i]!.s - c[i - 1]!.s);
    if (d > 4) return false;
    if (d > 2) leaps++;
  }
  if (leaps > 1) return false;
  for (let i = 3; i < c.length; i++) {
    const a = c[i]!.s - c[i - 1]!.s;
    if (Math.abs(a) === 1 && a === c[i - 1]!.s - c[i - 2]!.s && a === c[i - 2]!.s - c[i - 3]!.s) return false;
  }
  return !c.some((p, i) => i > 1 && p.s === c[i - 1]!.s && p.s === c[i - 2]!.s);
};

/** One thing changes, after the third note. Or anywhere, for a new paragraph. */
export function change(c: Cell, r: Rng, head = 3): Cell {
  for (let tries = 0; tries < 24; tries++) {
    const i = Math.min(c.length - 1, head + Math.floor(r() * Math.max(1, c.length - head)));
    const last = c[c.length - 1]!;
    const mid = (Math.max(...c.map((p) => p.s)) + Math.min(...c.map((p) => p.s))) / 2;
    const room = c.length < 6;
    const loose = c.length > head;
    const what = pick(r, ["add", "tuck", "lift", "drop", "turn"] as const, [room ? 4 : 0, room && loose ? 2 : 0, loose ? 3 : 0, loose ? (room ? 2 : 6) : 0, head < 3 ? 2 : 0]);
    let next: Pip[] = [...c];
    if (what === "add") next.push({ s: last.s + (last.s > mid ? -1 : 1) * pick(r, [1, 2, 3, 4], [3, 4, 2, 1]), on: !last.on || r() < 0.4 });
    else if (what === "tuck") {
      const a = c[i]!;
      const b = c[(i + 1) % c.length]!;
      next.splice(i + 1, 0, { s: a.s === b.s ? a.s + 1 : a.s + Math.sign(b.s - a.s) * (Math.abs(b.s - a.s) > 2 ? 1 : -1), on: false });
    } else if (what === "lift") next[i] = { ...c[i]!, s: c[i]!.s + pick(r, [2, -2, 1, 3], [4, 3, 2, 2]) };
    else if (what === "drop") next.splice(i, 1);
    else next = [...c.slice(1), c[0]!];
    if (good(next) && next.some((p, k) => p.s !== c[k]?.s)) return next;
  }
  return c;
}

/** The same again, in the same sentence: now and then it ends another way. */
export function again(c: Cell, r: Rng): Cell {
  if (c.length < 4 || r() < 0.4) return c;
  const out = [...c];
  const i = c.length - 1;
  const was = c[i]!;
  const before = c[i - 1]!.s;
  for (const by of r() < 0.5 ? [-2, 2, 1, -1] : [2, -1, -2, 1]) {
    if (was.s + by !== before && Math.abs(was.s + by - before) <= 4) {
      out[i] = { ...was, s: was.s + by };
      break;
    }
  }
  return out;
}
