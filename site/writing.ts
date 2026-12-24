import type { Arrival, Note } from "../src/core/types";
import { noteLight, type Rgb } from "../src/look/colour";
import type { Surface } from "./surface";

/**
 * Lays a reply out as big glass words, sized so all of it fits, and lets it
 * appear as it lands. Each piece takes the colour of the note it caused and
 * keeps it, so a finished reply is its own harmony, written down.
 */
interface Run {
  readonly piece: number;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly font: string;
  readonly size: number;
  readonly dim: boolean;
}
interface Style {
  readonly font: (px: number) => string;
  readonly scale: number;
  readonly lead: number;
}
const HEAVY: Style = { font: (px) => `800 ${px}px rounded, ui-rounded, system-ui`, scale: 1, lead: 1.2 };
const TITLE: Style = { ...HEAVY, scale: 1.18 };
const QUIET: Style = { font: (px) => `500 ${px}px rounded, ui-rounded, system-ui`, scale: 0.78, lead: 1.25 };
const CODE: Style = { font: (px) => `700 ${px}px ui-monospace, SFMono-Regular, Menlo, monospace`, scale: 0.6, lead: 1.42 };
const styleOf = (a: Arrival): Style => (a.place === "code" ? CODE : a.place === "heading" ? TITLE : a.place === "thinking" || a.place === "tool" ? QUIET : HEAVY);

const PLAIN: Rgb = [0.6, 0.57, 0.74];

export class Writing {
  private arrivals: Arrival[] = [];
  private runs: Run[] = [];
  private colours: (Rgb | null)[] = [];
  /** What was asked. Above the reply, small, and silent. */
  private ask = "";
  private shown = 0;
  private largest = 0;
  size = 48;
  /** 1: the words. 0: all the player ever gets, which is how long they were. */
  private words = 1;

  constructor(
    private readonly glass: Surface,
    /** Room to leave at the edges, CSS px: top, side, bottom. */
    public margin: readonly [number, number, number],
  ) {}

  /** The whole of a reply that hasn't happened yet, or as much as has been typed. */
  set(arrivals: readonly Arrival[], largest = 74, ask = ""): void {
    this.ask = ask;
    if (arrivals.length < this.arrivals.length || arrivals[0] !== this.arrivals[0]) {
      this.shown = 0;
      this.colours = [];
    }
    this.arrivals = [...arrivals];
    this.largest = largest;
    this.fit();
  }

  fit(): void {
    const { wide, tall } = this.glass;
    const [top, side, bottom] = this.margin;
    const most = Math.min(this.largest, (wide - side * 2) * 0.105);
    let lo = 11;
    let hi = Math.max(lo, most);
    // Biggest that fits. Eight halvings is a tenth of a pixel.
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (this.lay(mid) <= tall - top - bottom) lo = mid;
      else hi = mid;
    }
    const high = this.lay(lo);
    const down = top + Math.max(0, (tall - top - bottom - high) * 0.42);
    this.runs = this.runs.map((r) => ({ ...r, y: r.y + down }));
    this.size = this.glass.size = lo;
    this.draw();
  }

  /** Fills `runs` for a size; returns the height. */
  private lay(size: number): number {
    const { pen, wide } = this.glass;
    const side = this.margin[1];
    const right = wide - side;
    const runs: Run[] = [];
    let y = 0;
    let i = 0;
    if (this.ask) {
      const px = Math.max(15, Math.min(24, size * 0.42));
      pen.font = QUIET.font(px);
      const words = this.ask.split(" ");
      let line = "";
      const lines: string[] = [];
      for (const w of words) {
        if (line && pen.measureText(`${line} ${w}`).width > right - side) {
          lines.push(line);
          line = w;
        } else line = line ? `${line} ${w}` : w;
      }
      for (const text of [...lines, line]) {
        runs.push({ piece: -1, text, x: side, y: y + px, w: 0, font: QUIET.font(px), size: px, dim: false });
        y += px * 1.3;
      }
      y += size * 0.35;
    }
    while (i < this.arrivals.length) {
      const first = this.arrivals[i]!;
      let j = i;
      let text = "";
      const from: number[] = [];
      for (; j < this.arrivals.length && this.arrivals[j]!.block === first.block; j++) {
        for (const ch of this.arrivals[j]!.text) from.push(...Array<number>(ch.length).fill(j));
        text += this.arrivals[j]!.text;
      }
      const style = styleOf(first);
      const dim = first.place === "thinking" || first.place === "tool";
      let px = size * style.scale;
      const indent = first.place === "list" ? size * (0.95 * Math.max(1, first.level)) : first.place === "quote" ? size * 0.6 : 0;
      const left = side + indent;
      if (first.place === "code") {
        pen.font = style.font(px);
        const widest = Math.max(...text.split("\n").map((l) => pen.measureText(l).width), 1);
        px *= Math.min(1, (right - left) / widest);
      }
      pen.font = style.font(px);
      const line = px * style.lead;
      const add = (piece: number, s: string, x: number, w: number): void => {
        runs.push({ piece, text: s, x, y: y + line * 0.78, w, font: style.font(px), size: px, dim });
      };
      if (first.place === "list") add(i, first.ordinal > 0 && first.level === 1 ? `${first.ordinal}` : "•", left - size * 0.82, size * 0.4);
      let x = left;
      let at = 0;
      for (const bit of text.split(first.place === "code" ? /(\n| +)/ : /(\s+)/)) {
        if (bit === "") continue;
        if (first.place === "code" && bit === "\n") {
          x = left;
          y += line;
        } else if (/^\s+$/.test(bit)) x += x === left && first.place !== "code" ? 0 : pen.measureText(bit.replace(/\n/g, " ")).width;
        else {
          const w = pen.measureText(bit).width;
          if (x + w > right && x > left && first.place !== "code") {
            x = left;
            y += line;
          }
          // A word can arrive in two goes. Each half is lit by its own note.
          for (let k = 0; k < bit.length; ) {
            let m = k + 1;
            while (m < bit.length && from[at + m] === from[at + k]) m++;
            const before = pen.measureText(bit.slice(0, k)).width;
            add(from[at + k]!, bit.slice(k, m), x + before, pen.measureText(bit.slice(0, m)).width - before);
            k = m;
          }
          x += w;
        }
        at += bit.length;
      }
      y += line;
      const next = this.arrivals[j];
      if (next) y += size * (next.place === "list" && first.place === "list" ? 0.18 : next.place === "table" && first.place === "table" ? 0.1 : 0.5);
      i = j;
    }
    this.runs = runs;
    return y;
  }

  /** Everything that had landed by `now`. */
  reveal(now: number): void {
    let n = this.shown;
    while (n < this.arrivals.length && this.arrivals[n]!.at <= now) n++;
    if (n === this.shown) return;
    this.shown = n;
    this.draw();
  }

  get done(): boolean {
    return this.shown >= this.arrivals.length;
  }

  /** A note sounds: let its light go under the words that asked for it. */
  sound(n: Note): void {
    let piece = Math.max(0, this.shown - 1);
    while (piece > 0 && this.arrivals[piece]!.at > n.cause + 0.02) piece--;
    const mine = this.runs.filter((r) => r.piece === piece && r.text !== "•");
    const run = mine[Math.floor(((n.midi * 7919) % 1000) / 1000 * mine.length)] ?? this.runs.findLast((r) => r.piece <= piece);
    if (!run) return;
    const c = noteLight(n.midi);
    const low = n.role === "bass";
    const soft = n.role === "inner";
    const power = (low ? 0.75 : soft ? 1.1 : 2.6) * (0.25 + n.vel) * (0.35 + 0.65 * n.near) * (run.dim ? 0.6 : 1);
    const reach = Math.max(9, this.size * (low ? 1.7 : soft ? 0.55 : 0.72));
    // Higher than the middle floats up, lower sinks.
    const rise = Math.max(-1, Math.min(1, (n.midi - 62) / 18));
    const lean = ((n.midi * 37) % 7) / 3 - 1;
    this.glass.light(run.x + run.w / 2, run.y - run.size * 0.28 + (low ? run.size * 0.5 : 0), [c[0] * power, c[1] * power, c[2] * power], reach, [
      lean * this.size * 1.5,
      -rise * this.size * 3.2 * (0.4 + n.vel),
    ]);
  }

  /** Words keep the colour of the note that stood for them. One note can stand for several. */
  colour(n: Note): void {
    let piece = Math.max(0, this.shown - 1);
    while (piece > 0 && this.arrivals[piece]!.at > n.cause + 0.02) piece--;
    if (n.role === "bass" && this.colours[piece]) return;
    this.colours[piece] = noteLight(n.midi);
    for (let p = piece - 1; p >= 0 && !this.colours[p]; p--) this.colours[p] = this.colours[piece]!;
    this.draw();
  }

  /** Light one word again, by hand. Returns which piece it was. */
  at(x: number, y: number): number | null {
    const r = this.runs.find((q) => q.piece >= 0 && q.piece < this.shown && x >= q.x - 3 && x <= q.x + q.w + 3 && y >= q.y - q.size && y <= q.y + q.size * 0.35);
    return r ? r.piece : null;
  }

  /** Slide between the words and what the player is told of them. */
  blind(k: number): void {
    this.words = 1 - k;
    this.draw();
  }

  draw(): void {
    const { pen, dpr, paper } = this.glass;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, paper.width, paper.height);
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.textBaseline = "alphabetic";
    for (const r of this.runs) {
      if (r.piece >= this.shown) continue;
      const c = this.colours[r.piece];
      const on = r.dim ? 0.5 : 1;
      const most = c ? Math.max(...c) : 1;
      // Stained, not painted: the colour at full strength, with a little of the room in it.
      const tint = PLAIN.map((p, i) => Math.round(255 * Math.min(1, (c ? (c[i]! / most) * 0.86 + p * 0.16 : p * 0.8) * on)));
      pen.fillStyle = `rgb(${tint.join(" ")})`;
      if (this.words > 0.01) {
        pen.globalAlpha = this.words;
        pen.font = r.font;
        pen.fillText(r.text, r.x, r.y);
      }
      if (this.words < 0.99) {
        pen.globalAlpha = 1 - this.words;
        pen.beginPath();
        pen.roundRect(r.x + 1, r.y - r.size * 0.56, Math.max(3, r.w - 2), r.size * 0.46, r.size * 0.2);
        pen.fill();
      }
    }
    pen.globalAlpha = 1;
    this.glass.written();
  }
}
