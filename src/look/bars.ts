import type { Stroke } from "../core/types";

/**
 * Where each piece of a reply goes: how long it was, where the lines broke,
 * what was a list and what was code. No words, because it was never given any.
 */
export interface Bar {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
/** Everything one stroke left on the page. */
export interface Piece {
  readonly at: number;
  readonly place: Stroke["place"];
  readonly bars: Bar[];
}
/** CSS px. */
export interface Sizes {
  /** How wide a letter is, and what goes between two words. */
  readonly char: number;
  readonly gap: number;
  readonly line: number;
  readonly tall: number;
  /** The least a word can be. */
  readonly least: number;
  /** Added for a heading, taken off for code. */
  readonly heading: number;
  readonly code: number;
  readonly pad: number;
  readonly top: number;
  /** One step in, for a list, and for a level of code. */
  readonly step: number;
  readonly dent: number;
  readonly dot: number;
  /** Between paragraphs, in lines. */
  readonly apart: number;
}

export class Bars {
  pieces: Piece[] = [];
  private x: number;
  private left: number;
  /** The top of the line being written. */
  y: number;

  constructor(
    private readonly s: Sizes,
    /** How far right a line that starts here may go. */
    private readonly edge: (y: number) => number,
    private readonly most = 900,
  ) {
    this.x = this.left = s.pad;
    this.y = s.top;
  }

  clear(): void {
    this.pieces = [];
    this.x = this.left = this.s.pad;
    this.y = this.s.top;
  }

  add(s: Stroke, at = s.at): Piece {
    const z = this.s;
    const bars: Bar[] = [];
    if (s.opens && this.pieces.length > 0) this.newline((s.place === "list" || s.place === "table" ? 1 : z.apart) - (this.blank() ? 1 : 0));
    if (s.opens) {
      this.left = z.pad + (s.place === "list" ? z.step * Math.max(1, s.level) : s.place === "quote" ? z.step * 0.9 : 0);
      this.x = this.left;
      if (s.place === "list") bars.push({ x: this.left - z.step * 0.73, y: this.y + (z.tall - z.dot) / 2, w: z.dot, h: z.dot });
    }
    if (s.place === "code" && s.begins) this.x = Math.max(this.x, z.pad + z.dent * (1 + s.indent));
    const tall = z.tall + (s.place === "heading" ? z.heading : s.place === "code" ? -z.code : 0);
    const words = Math.max(1, Math.min(s.words, 40));
    let spare = Math.max(1, s.chars);
    for (let i = 0; i < words; i++) {
      // Even shares, unevened by the one trace the text left.
      const share = i === words - 1 ? spare : Math.max(1, Math.round((s.chars / words) * (0.55 + ((s.grain * 7919 * (i + 1)) % 0.9))));
      const w = Math.min(this.edge(this.y) - this.left, Math.max(z.least, Math.min(spare, share) * z.char - 2));
      spare = Math.max(1, spare - share);
      if (this.x + w > this.edge(this.y)) this.newline(1);
      bars.push({ x: this.x, y: this.y, w, h: tall });
      this.x += w + z.gap;
      if (s.lines > 1 && i % Math.ceil(words / s.lines) === 0) this.newline(1);
    }
    if (s.lines > 0) {
      this.newline(1);
      if (s.place === "code") this.x = z.pad + z.dent * (1 + s.indent);
    }
    const piece = { at, place: s.place, bars };
    this.pieces.push(piece);
    if (this.pieces.length > this.most) this.pieces.splice(0, this.pieces.length - this.most);
    return piece;
  }

  /** The latest one that had landed by then. Its index, or -1. */
  by(at: number): number {
    for (let i = this.pieces.length - 1; i >= 0; i--) if (this.pieces[i]!.at <= at) return i;
    return -1;
  }

  /** Code ends with a line of its own that nothing went on. */
  private blank(): boolean {
    const last = this.pieces[this.pieces.length - 1]?.bars.at(-1);
    return !!last && last.y < this.y;
  }
  private newline(by: number): void {
    this.x = this.left;
    this.y += this.s.line * by;
  }
}
