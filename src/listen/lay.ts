import { sentence, type Fold, type Kind, type Line, type Seen } from "./room";

/**
 * Where each line goes and how big. Big is near: whoever's waiting for you is
 * in front, at the bottom, and as large as there's room for. The finished are
 * small and at the back. Pure; it's told how wide words are.
 */
export interface Space {
  readonly wide: number;
  readonly tall: number;
  readonly top: number;
  readonly bottom: number;
  readonly side: number;
}

export interface Spot {
  readonly line: Line;
  readonly rows: readonly string[];
  readonly size: number;
  /** Top left of its box, and the box. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** What's left after the longest it could say, for what it's writing. */
  readonly spare: number;
}

/** How wide something is, in letter heights. */
export type Em = (words: string) => number;

/** Room to leave after the words for a few pills, in letter heights, where there's room for that. */
const TRAIL = 3.4;
/** A helper stands this far to the side of whoever it helps. */
const LEAN = 0.9;
/** Between the rows of one line, and from the top of a row down to where the letters stand. */
export const LEAD = 1.02;
export const STANDS = 0.86;
const DEEP = 1.14;
const GAP = 0.16;

const MOST: Record<Kind, number> = { yours: 184, busy: 104, helper: 62, stopped: 78, done: 40, over: 128, nobody: 128, lost: 118 };
/** While somebody's waiting for you, nobody else is this big. */
const BESIDE: Partial<Record<Kind, number>> = { busy: 66, helper: 42, stopped: 54, done: 30 };
const LEAST: Record<Kind, number> = { yours: 30, busy: 21, helper: 19, stopped: 20, done: 22, over: 24, nobody: 24, lost: 24 };
/** How much it matters that a kind of line is big. */
const WEIGHT: Record<Kind, number> = { yours: 1.35, busy: 1, helper: 0.4, stopped: 0.5, done: 0.15, over: 1.2, nobody: 1, lost: 1 };
/** Working, and the only one there. Or the one you're sitting next to. */
const ALONE = 124;
const BESIDE_YOU = 112;
const small = (k: Kind): boolean => k === "busy" || k === "helper" || k === "stopped";

/** Cut into so many rows, as even as they'll go, and at a comma or a full stop if there's one about. */
export function rowsOf(words: string, many: number, em: Em): string[] {
  const bits = words.split(" ");
  if (many <= 1 || bits.length < many) return [words];
  let best = [words];
  let width = Infinity;
  const cut = (from: number, left: number, sofar: string[]): void => {
    if (left === 1) {
      const all = [...sofar, bits.slice(from).join(" ")];
      const w = Math.max(...all.map(em)) * all.slice(0, -1).reduce((a, r) => (/[.,]$/.test(r) ? a : a * 1.14), 1);
      if (w < width - 1e-6) [best, width] = [all, w];
      return;
    }
    for (let to = from + 1; to <= bits.length - left + 1; to++) cut(to, left - 1, [...sofar, bits.slice(from, to).join(" ")]);
  };
  cut(0, many, []);
  return best;
}

export interface Laid {
  readonly spots: readonly Spot[];
  /** It all fits, at sizes worth reading. */
  readonly fits: boolean;
  /** Size of the smallest one that's working. */
  readonly least: number;
}

export function lay(lines: readonly Line[], space: Space, em: Em, picked: string | null = null, columns = 3): Laid {
  const across = space.wide - space.side * 2;
  const down = Math.max(40, space.tall - space.top - space.bottom);
  const alone = lines.length === 1 && lines[0]!.kind === "busy";
  const waiting = lines.some((l) => l.kind === "yours");
  const someone = picked !== null && lines.some((l) => l.id === picked);
  /** Big enough to be worth a second row. */
  const grand = (l: Line): boolean => (small(l.kind) || l.kind === "done" ? alone || (l.kind !== "done" && l.id !== null && l.id === picked) : true);
  const most = (l: Line): number => {
    if (alone) return ALONE;
    if (small(l.kind) && grand(l)) return waiting ? 84 : BESIDE_YOU;
    const k = Math.min(MOST[l.kind], (waiting ? BESIDE[l.kind] : undefined) ?? Infinity);
    return !someone || l.kind === "yours" || l.kind === "done" ? k : k * 0.6;
  };
  const big = lines.filter((l) => grand(l) && !small(l.kind)).length;
  const close = lines.some((l) => small(l.kind) && grand(l));

  let best: Laid | null = null;
  let worth = -Infinity;
  // A narrow window with one agent in it is tall as well. It can use three.
  const tower = alone && across <= 640;
  for (const rows of big > 0 || tower ? [1, 2, 3] : close ? [1, 2] : [1]) {
    if (rows > 1 && big > 1 && across > 700) break;
    if (rows > 2 && !waiting && !tower && across > 420) break;
    const cut = lines.map((l) => (grand(l) ? rowsOf(l.words, small(l.kind) && !tower ? Math.min(rows, 2) : rows, em) : [l.words]));
    /** What each could come to, so nothing has to move when it does. */
    const could = lines.map((l, i) => Math.max(...cut[i]!.map(em), ...(small(l.kind) && l.longest ? rowsOf(l.longest, cut[i]!.length, em).map(em) : []), 0.1));
    for (const cols of [1, 2, 3]) {
      if (cols > columns) break;
      const inside = (l: Line): boolean => small(l.kind) && !(cols > 1 && grand(l));
      const ems = lines.map((l, i) => could[i]! + (cols === 1 && across > 560 && l.longest && (l.kind === "busy" || l.kind === "helper") ? (tower ? 2.8 : TRAIL) + (l.kind === "helper" ? LEAN : 0) : 0));
      if (cols > 1 && lines.filter((l) => small(l.kind)).length < cols * 2) break;
      const cell = (across - (cols - 1) * 26) / cols;
      const free = (l: Line, i: number, k: number): number => Math.min((inside(l) ? cell : across) / ems[i]!, Math.max(LEAST[l.kind], most(l) * k));
      const size = (l: Line, i: number, k: number): number => {
        const s = free(l, i, k);
        if (!waiting || l.kind === "yours") return s;
        // Nobody stands in front of whoever's waiting for you.
        return Math.min(s, 0.74 * lines.reduce((a, x, j) => (x.kind === "yours" ? Math.min(a, free(x, j, k)) : a), Infinity));
      };
      const at = (k: number): { spots: Spot[]; high: number } => {
        const spots: Spot[] = [];
        let y = 0;
        let col = 0;
        let row = 0;
        lines.forEach((line, i) => {
          const s = size(line, i, k);
          const beside = inside(line);
          const h = s * (DEEP + LEAD * (cut[i]!.length - 1));
          if (!beside || col === cols) {
            y += row;
            row = col = 0;
          }
          const lean = line.kind === "helper" && cols === 1 && line.id ? s * LEAN : 0;
          const x = space.side + (beside ? col * (cell + 26) : 0) + Math.min(lean, Math.max(0, across - ems[i]! * s));
          const w = em(cut[i]!.reduce((a, b) => (em(a) > em(b) ? a : b))) * s;
          spots.push({ line, rows: cut[i]!, size: s, x, y, w, h, spare: Math.max(0, (beside ? space.side + col * (cell + 26) + cell : space.wide - space.side) - x - could[i]! * s) });
          row = Math.max(row, h + s * GAP);
          if (beside) col++;
          else {
            y += row;
            row = col = 0;
          }
        });
        return { spots, high: y + row };
      };
      let lo = 0;
      let hi = 1;
      if (at(1).high <= down) lo = 1;
      else
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          if (at(mid).high <= down) lo = mid;
          else hi = mid;
        }
      const { spots, high } = at(lo);
      // Letters add up the way ears do: twice as big is one step, wherever you start.
      const total = spots.reduce((a, s) => a + WEIGHT[s.line.kind] * Math.log(s.size), 0) - (cols - 1) * 0.16 * lines.length - (rows - 1) * (tower ? 0.05 : 0.2);
      const over = Math.max(0, high - down);
      const score = total - over;
      if (best && score <= worth) continue;
      worth = score;
      const up = space.top + Math.max(0, down - high) * 0.5;
      const working = spots.filter((s) => s.line.kind === "busy").map((s) => s.size);
      best = {
        spots: spots.map((s) => ({ ...s, y: s.y + up })),
        fits: over < 1 && spots.every((s) => s.size >= LEAST[s.line.kind] - 0.01 || (cols === 1 && s.w > across * 0.7)),
        least: working.length > 0 ? Math.min(...working) : Infinity,
      };
    }
  }
  return best ?? { spots: [], fits: true, least: Infinity };
}

/** Folded no harder than it has to be: everyone, if there's room to read them. */
export function arrange(all: readonly Seen[], now: number, picked: string | null, up: ReadonlySet<string>, space: Space, em: Em): Laid {
  let laid: Laid | null = null;
  let count = 0;
  for (const [fold, columns, enough] of [[0, 1, 40], [1, 1, 34], [2, 1, 28], [2, 3, LEAST.busy]] as [Fold, number, number][]) {
    const lines = sentence(all, now, picked, fold, Infinity, up);
    count = lines.length;
    laid = lay(lines, space, em, picked, columns);
    // Past nine it's a list, not a sentence.
    if (laid.fits && laid.least >= enough && (fold === 2 || count < 10)) return laid;
  }
  for (let most = count - 1; most > 0 && !laid!.fits; most--) laid = lay(sentence(all, now, picked, 2, most, up), space, em, picked);
  return laid!;
}
