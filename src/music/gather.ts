import type { Stop, Stroke } from "../core/types";

/**
 * How much text one note stands for.
 *
 * Sites deliver anywhere from 3 to 60 pieces a second. Hands don't play 60
 * notes a second and ears don't want them, so pieces that land too close to
 * the last note wait and join the next one. Nothing is dropped: every character
 * of the reply is in exactly one note.
 *
 * The composer sets the gap, so the same reply can be a note per token when it
 * starts and a note per clause once it has settled in.
 */
const RANK: Record<Stop, number> = { none: 0, word: 1, clause: 2, line: 3, sentence: 4, question: 5 };

export function join(a: Stroke, b: Stroke): Stroke {
  const second = RANK[b.stop] >= RANK[a.stop] && b.stop !== "none";
  return {
    ...b,
    at: a.at,
    chars: a.chars + b.chars,
    words: a.words + b.words,
    lines: a.lines + b.lines,
    opens: a.opens || b.opens,
    begins: a.begins || b.begins,
    stop: second ? b.stop : a.stop,
    past: second ? b.past : a.past + b.chars,
    sofar: a.sofar,
    total: a.total,
    sentence: a.sentence,
    grain: (a.grain + b.grain * 0.618) % 1,
  };
}

export interface Gathered {
  readonly stroke: Stroke;
  /** When it should sound: its own time, or the moment the gap allows. */
  readonly at: number;
}

export class Gather {
  private held: Stroke | null = null;
  private due = 0;
  private last = -Infinity;

  /** Returns the stroke if it can sound now; otherwise keeps it for `due`. */
  add(stroke: Stroke, gap: number): Gathered | null {
    if (this.held) {
      this.held = join(this.held, stroke);
      // A sentence shouldn't wait on the gap's account: its end is the news.
      return null;
    }
    if (stroke.at - this.last >= gap) {
      this.last = stroke.at;
      return { stroke, at: stroke.at };
    }
    this.held = stroke;
    this.due = this.last + gap;
    return null;
  }

  /** Something held whose time has come. */
  take(now: number): Gathered | null {
    if (!this.held || now < this.due) return null;
    const stroke = this.held;
    this.held = null;
    this.last = this.due;
    return { stroke, at: this.due };
  }

  /** Whatever is held, now. For when the reply ends mid-gap. */
  flush(now: number): Gathered | null {
    if (!this.held) return null;
    const stroke = this.held;
    this.held = null;
    this.last = now;
    return { stroke, at: now };
  }
}
