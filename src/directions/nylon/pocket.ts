import type { Place, Stop, Stroke } from "../../core/types";

/**
 * When a hand is free to play, and what it has to say when it is.
 *
 * `music/gather` holds a piece back until the gap is up, which on a slow site
 * makes most notes late once the gap has grown. This waits for the *next* piece
 * to land and speaks then, for both, so a note still falls on a word. Only when
 * the gap is nearly up does a piece speak for itself, never more than 100 ms on.
 */
export interface Moment {
  /** When it sounds. */
  readonly at: number;
  /** The text that made it sound: the last piece in it to land. */
  readonly cause: number;
  readonly chars: number;
  readonly words: number;
  readonly lines: number;
  readonly pieces: number;
  readonly place: Place;
  readonly level: number;
  readonly ordinal: number;
  readonly indent: number;
  readonly block: number;
  readonly opens: boolean;
  /** A heading starts somewhere in here, even if the text has moved past it. */
  readonly heads: boolean;
  readonly begins: boolean;
  /** How the block before this one ended, when both are in here. */
  readonly ended: Stop;
  readonly stop: Stop;
  readonly past: number;
  readonly asking: boolean;
  readonly sofar: number;
  readonly total: number;
  readonly grain: number;
}

export const RANK: Record<Stop, number> = { none: 0, word: 1, clause: 2, line: 3, sentence: 4, question: 5 };

const PATIENCE = 0.1;

const one = (s: Stroke): Moment => ({
  at: s.at, cause: s.at, chars: s.chars, words: s.words, lines: s.lines, pieces: 1,
  place: s.place, level: s.level, ordinal: s.ordinal, indent: s.indent, block: s.block,
  opens: s.opens, heads: s.opens && s.place === "heading", begins: s.begins, ended: "none", stop: s.stop, past: s.past,
  asking: s.asking, sofar: s.sofar, total: s.total, grain: s.grain,
});

const strongest = (a: Stop, b: Stop): Stop => (RANK[a] >= RANK[b] ? a : b);

export function add(a: Moment, s: Stroke): Moment {
  const later = RANK[s.stop] >= RANK[a.stop] && s.stop !== "none";
  return {
    at: a.at,
    cause: s.at,
    chars: a.chars + s.chars,
    words: a.words + s.words,
    lines: a.lines + s.lines,
    pieces: a.pieces + 1,
    place: s.place,
    level: s.level,
    ordinal: s.ordinal,
    indent: s.lines > 0 && a.place === "code" ? Math.min(a.indent, s.indent) : s.indent,
    block: s.block,
    opens: a.opens || s.opens,
    heads: a.heads || (s.opens && s.place === "heading"),
    begins: a.begins || s.begins,
    ended: s.opens ? strongest(a.ended, a.stop) : a.ended,
    stop: s.opens ? s.stop : later ? s.stop : a.stop,
    past: s.opens || later ? s.past : a.past + s.chars,
    asking: s.asking,
    sofar: s.opens ? s.sofar : a.sofar,
    total: a.total,
    grain: (a.grain + s.grain * 0.618) % 1,
  };
}

export class Pocket {
  private held: Moment | null = null;
  /** The hand is busy until then: the gap, a breath, or the rest of a roll. */
  free = -Infinity;
  /** The soonest it could play if it had to: a new item, a new row, a heading. */
  soon = -Infinity;
  /** Usual spacing of pieces, so a steady patter can be waited for. */
  pace = 0.2;
  private last = -Infinity;

  /** `full`: other people are playing. Keep it for later whatever the gap says. */
  add(s: Stroke, full = false): Moment | null {
    if (this.last > -Infinity) this.pace += (Math.min(0.5, s.at - this.last) - this.pace) * 0.25;
    this.last = s.at;
    // A new block is news. It doesn't wait out a breath, or the last one goes missing.
    if (s.opens && s.place !== "prose" && s.place !== "quote" && s.place !== "thinking") this.free = Math.min(this.free, this.soon);
    const all = this.held ? add(this.held, s) : one(s);
    if (!full && s.at >= this.free - 1e-6) {
      this.held = null;
      return { ...all, at: s.at };
    }
    this.held = all;
    return null;
  }

  /** A piece that was played on its own account, as part of a brush. */
  pass(s: Stroke): void {
    this.pace += (Math.min(0.5, s.at - this.last) - this.pace) * 0.25;
    this.last = s.at;
  }

  /** Something held that shouldn't wait for company. */
  take(now: number): Moment | null {
    const m = this.held;
    if (!m || now < this.free) return null;
    const late = this.free - m.cause;
    if (late > PATIENCE) return null;
    // More is probably about to land. Give it a frame or two and land with it.
    const wait = this.pace < 0.07 ? Math.min(PATIENCE - late, this.pace * 1.3) : 0;
    if (now < this.free + wait) return null;
    // Kept back by a full room, not by the gap: land now, or with the next piece.
    const at = Math.max(this.free, m.cause) + wait;
    if (now - m.cause > PATIENCE + 0.015) return null;
    this.held = null;
    return { ...m, at: now - at > 0.015 ? now : at };
  }

  /** Whatever is held, now: the reply is over. */
  flush(): Moment | null {
    const m = this.held;
    this.held = null;
    return m;
  }

  get waiting(): Moment | null {
    return this.held;
  }
}
