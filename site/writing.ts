import type { Arrival, Note } from "../src/core/types";
import { noteLight, type Rgb } from "../src/look/colour";
import type { Surface } from "../src/look/surface";
import { CLOSING, isBack, isDense, startsBack } from "./words";

/**
 * Lays a reply out as big glass words and lets it appear as it lands. As big as
 * fits; one too long for that goes up as it grows, the way it does in a chat.
 * Each piece takes the colour of the note it caused and keeps it, so a finished
 * reply is its own harmony, written down.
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
  /** Written from the right. */
  readonly back: boolean;
}
interface Style {
  readonly font: (px: number) => string;
  readonly scale: number;
  readonly lead: number;
}
/** A word that belongs to the page and not to a reply. */
export interface Sign {
  readonly id: string;
  readonly text: string;
  /** From the top of the page. `y` is what it stands on. */
  readonly x: number;
  readonly y: number;
  readonly wide: number;
  readonly size: number;
  /** One for each letter, null until it's been played. None at all: it's a heading. */
  readonly colours: (() => readonly (Rgb | null)[]) | null;
}
const HEAVY: Style = { font: (px) => `800 ${px}px rounded, ui-rounded, system-ui`, scale: 1, lead: 1.2 };
const TITLE: Style = { ...HEAVY, scale: 1.18 };
const QUIET: Style = { font: (px) => `500 ${px}px rounded, ui-rounded, system-ui`, scale: 0.78, lead: 1.25 };
const CODE: Style = { font: (px) => `700 ${px}px ui-monospace, SFMono-Regular, Menlo, monospace`, scale: 0.6, lead: 1.42 };
const styleOf = (a: Arrival): Style => (a.place === "code" ? CODE : a.place === "heading" ? TITLE : a.place === "thinking" || a.place === "tool" ? QUIET : HEAVY);

export const LARGEST = 104;
const PLAIN: Rgb = [0.6, 0.57, 0.74];
/** As dark as a letter may be once its light has gone, 0-1. Blue would be lost on the water. */
const DARKEST = 0.27;
/** Stained, not painted: the colour at full strength, with a little of the room in it. */
const stain = (c: Rgb | null | undefined, dim = false): string => {
  const most = c ? Math.max(...c) : 1;
  const it = PLAIN.map((p, i) => Math.min(1, c ? (c[i]! / most) * (dim ? 0.74 : 0.86) + p * (dim ? 0.24 : 0.16) : p * 0.8)) as unknown as Rgb;
  return `rgb(${lighter(it, c ? (dim ? 0.36 : DARKEST) : 0).map((x) => Math.round(255 * x)).join(" ")})`;
};
/** A heading was never going to be played, so it's clear glass with the light behind it. */
const CLEAR = "rgb(226 220 248)";
const lighter = (c: Rgb, least: number): Rgb => {
  const [r, g, b] = c.map((x) => x * x) as [number, number, number];
  const now = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const k = now >= least ? 0 : (least - now) / (1 - now);
  return [r, g, b].map((x) => Math.sqrt(x + (1 - x) * k)) as unknown as Rgb;
};

export class Writing {
  private arrivals: Arrival[] = [];
  private runs: Run[] = [];
  private colours: (Rgb | null)[] = [];
  private shown = 0;
  private lit = -1;
  private many = 0;
  private largest = 0;
  size = 48;
  /** The size of the average letter in the reply. */
  private body = 48;
  /** Further down the page. */
  signs: readonly Sign[] = [];
  /** 1: the words. 0: all the player ever gets, which is how long they were. */
  private words = 1;

  /** Where the top left of it ended up, and how far it has gone up since. */
  onLaid: (top: number, left: number) => void = () => {};
  onUp: (by: number) => void = () => {};
  /** The height there is to write on. */
  tall: () => number = () => this.glass.tall;
  private up = 0;
  private drawn = 0;
  /** Doesn't fit on one page. */
  private over = false;

  constructor(
    private readonly glass: Surface,
    /** Room to leave at the edges, CSS px: top, side, bottom. */
    public margin: readonly [number, number, number],
  ) {}

  /** The whole of a reply that hasn't happened yet, or as much as has been typed. */
  set(arrivals: readonly Arrival[], largest = LARGEST): void {
    if (arrivals.length < this.arrivals.length || arrivals[0] !== this.arrivals[0]) {
      this.shown = 0;
      this.colours = [];
      // The words go. The light they left stays where it is.
      this.drawn -= this.up;
      this.up = 0;
      this.onUp(0);
    }
    this.arrivals = [...arrivals];
    this.largest = largest;
    this.fit();
  }

  fit(): void {
    const { wide } = this.glass;
    const tall = this.tall();
    const [top, side, bottom] = this.margin;
    const most = Math.min(this.largest, (wide - side * 2) * 0.105);
    // Any smaller and it isn't glass any more.
    let lo = Math.min(34, Math.max(23, wide * 0.026));
    let hi = Math.max(lo, most);
    // Biggest that fits. Eight halvings is a tenth of a pixel.
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (this.lay(mid) <= tall - top - bottom) lo = mid;
      else hi = mid;
    }
    const high = this.lay(lo);
    this.over = high > tall - top - bottom + 1;
    const down = top + Math.max(0, (tall - top - bottom - high) * 0.42);
    this.runs = this.runs.map((r) => ({ ...r, y: r.y + down }));
    this.onLaid(down, side);
    this.size = lo;
    // The glass is as thick as the letters are. Code and thinking are smaller than the rest.
    let ink = 0;
    let letters = 0;
    for (const r of this.runs) {
      ink += r.size * r.text.length;
      letters += r.text.length;
    }
    this.glass.size = this.body = letters ? ink / letters : lo;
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
      const indent = first.place === "list" ? size * (1.15 * Math.max(1, first.level)) : first.place === "quote" ? size * 0.6 : 0;
      const left = side + indent;
      if (first.place === "code") {
        pen.font = style.font(px);
        const widest = Math.max(...text.split("\n").map((l) => pen.measureText(l).width), 1);
        px = Math.max(Math.min(px, 14), px * Math.min(1, (right - left) / widest));
      }
      pen.font = style.font(px);
      const line = px * style.lead;
      // From the right, some of them. Then it's all laid the usual way and turned round.
      const back = first.place !== "code" && startsBack(text);
      const add = (piece: number, s: string, x: number, w: number): void => {
        runs.push({ piece, text: s, x: back ? left + right - x - w : x, y: y + line * 0.78, w, font: style.font(px), size: px, dim, back: isBack(s) });
      };
      if (first.place === "list") {
        const mark = first.ordinal > 0 && first.level === 1 && !first.dots ? `${first.ordinal}` : "•";
        const w = pen.measureText(mark).width;
        add(i, mark, left - Math.max(size * 1.02, w + size * 0.3), w);
      }
      let x = left;
      let at = 0;
      for (const bit of text.split(/(\n| +)/)) {
        if (bit === "") continue;
        if (bit === "\n") {
          // The last one is the end of the block, not a line in it.
          if (at + 1 < text.trimEnd().length || first.place === "code") {
            x = left;
            y += line;
          }
        } else if (/^\s+$/.test(bit)) x += x === left && first.place !== "code" ? 0 : pen.measureText(bit.replace(/\n/g, " ")).width;
        else {
          const put = (s: string, start: number): void => {
            const w = pen.measureText(s).width;
            // Letters that join up can't be drawn apart. The word's there when all of it is.
            if (isBack(s)) add(from[start + s.length - 1]!, s, x, w);
            // A word can arrive in two goes. Each half is lit by its own note.
            else
              for (let k = 0; k < s.length; ) {
                let m = k + 1;
                while (m < s.length && from[start + m] === from[start + k]) m++;
                const before = pen.measureText(s.slice(0, k)).width;
                add(from[start + k]!, s.slice(k, m), x + before, pen.measureText(s.slice(0, m)).width - before);
                k = m;
              }
            x += w;
          };
          const w = pen.measureText(bit).width;
          const fits = first.place === "code" || x + w <= right;
          const dense = !fits && isDense(bit);
          if (!fits && !dense && x > left) {
            x = left;
            y += line;
          }
          if (fits || (!dense && w <= right - left)) put(bit, at);
          else {
            // Longer than a line, or no spaces to break it at.
            let held = "";
            let start = at;
            for (const { segment, index } of new Intl.Segmenter().segment(bit)) {
              if (x + pen.measureText(held + segment).width > right && (held !== "" || x > left) && !CLOSING.test(segment)) {
                if (held) put(held, start);
                x = left;
                y += line;
                held = "";
                start = at + index;
              }
              held += segment;
            }
            put(held, start);
          }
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

  /** Once a frame: keep the last line in sight. `page` is how far the page itself has been scrolled. */
  follow(dt: number, page: number, calm: boolean): void {
    let low = 0;
    for (const r of this.runs) if (r.piece < this.shown && r.y > low) low = r.y;
    const want = !this.over ? 0 : Math.max(0, low + this.size * 0.5 - (this.tall() - this.margin[2]));
    const before = this.up;
    this.up = calm || Math.abs(want - this.up) < 0.3 ? want : this.up + (want - this.up) * (1 - Math.exp(-dt * 5));
    if (this.up !== before) this.onUp(this.up);
    this.page = page;
    const to = this.up + page;
    if (Math.abs(to - this.drawn) < 0.05) return;
    this.glass.slide(to - this.drawn);
    this.drawn = to;
    this.draw();
  }
  private page = 0;

  get done(): boolean {
    return this.shown >= this.arrivals.length;
  }

  /** A note sounds: let its light go under the words that asked for it. */
  sound(n: Note, spot: readonly [number, number] | null = null): void {
    let piece = Math.max(0, this.shown - 1);
    while (piece > 0 && this.arrivals[piece]!.at > n.cause + 0.02) piece--;
    // One piece can be a whole chord. Each note after the first goes a word further back.
    if (piece !== this.lit) [this.lit, this.many] = [piece, 0];
    const words = this.runs.filter((r) => r.piece <= piece && r.text.length > 1);
    const mine = words.filter((r) => r.piece === piece).length;
    const step = this.many++;
    const run = words[Math.max(0, words.length - 1 - (mine > 1 && step < mine ? mine - 1 - step : step))];
    if (!run) return;
    const c = noteLight(n.midi);
    const low = n.role === "bass";
    const soft = n.role === "inner";
    const power = (low ? 0.75 : soft ? 1.1 : 2.6) * (0.25 + n.vel) * (0.35 + 0.65 * n.near) * (run.dim ? 0.6 : 1);
    // Small letters are lost over a light that suits big ones.
    const kind = spot ? 1 : Math.min(1, Math.max(0.42, run.size / 64));
    if (spot) return this.glass.light(spot[0], spot[1] - (n.midi - 60) * 0.7, [c[0] * power, c[1] * power, c[2] * power], low ? 90 : 34, [60, 0]);
    const reach = Math.max(9, this.size * (low ? 1.7 : soft ? 0.55 : 0.72));
    // Higher than the middle floats up, lower sinks.
    const rise = Math.max(-1, Math.min(1, (n.midi - 62) / 18));
    const lean = ((n.midi * 37) % 7) / 3 - 1;
    this.glass.light(run.x + run.w / 2, run.y - this.drawn - run.size * 0.28 + (low ? run.size * 0.5 : 0), [c[0] * power * kind, c[1] * power * kind, c[2] * power * kind], reach, [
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

  /** Stopped half way. What hadn't come yet isn't coming. */
  halt(): void {
    this.arrivals = this.arrivals.slice(0, this.shown);
    this.settle();
  }

  /** Nothing more is coming. Whatever hadn't had its note yet goes with the last one that did. */
  settle(): void {
    let last = this.shown - 1;
    while (last >= 0 && !this.colours[last]) last--;
    if (last < 0 || last === this.shown - 1) return;
    for (let p = last + 1; p < this.shown; p++) this.colours[p] = this.colours[last]!;
    this.draw();
  }

  /** Light one word again, by hand. Returns which piece it was. */
  at(x: number, onScreen: number): number | null {
    const y = onScreen + this.drawn;
    const r = this.runs.find((q) => q.piece < this.shown && x >= q.x - 3 && x <= q.x + q.w + 3 && y >= q.y - q.size && y <= q.y + q.size * 0.35);
    return r ? r.piece : null;
  }

  get shut(): number {
    return 1 - this.words;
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
    pen.setTransform(dpr, 0, 0, dpr, 0, -this.drawn * dpr);
    pen.textBaseline = "alphabetic";
    pen.textAlign = "left";
    pen.lineJoin = "round";
    for (const r of this.runs) {
      if (r.piece >= this.shown || r.y < this.drawn - r.size || r.y > this.drawn + this.glass.tall + r.size) continue;
      pen.fillStyle = pen.strokeStyle = stain(this.colours[r.piece], r.dim);
      pen.lineWidth = r.size * (r.dim ? 0.06 : 0.045);
      if (this.words > 0.01) {
        pen.globalAlpha = this.words;
        pen.font = r.font;
        pen.direction = r.back ? "rtl" : "ltr";
        pen.fillText(r.text, r.x, r.y);
        // Fatter than the font goes, so there's some glass to look into.
        if (r.size > 24) pen.strokeText(r.text, r.x, r.y);
      }
      if (this.words < 0.99) {
        pen.globalAlpha = 1 - this.words;
        pen.beginPath();
        pen.roundRect(r.x + 1, r.y - r.size * 0.56, Math.max(3, r.w - 2), r.size * 0.46, r.size * 0.2);
        pen.fill();
      }
    }
    pen.globalAlpha = 1;
    if (this.up > 0) {
      // What has gone up goes under the title and is gone.
      pen.setTransform(dpr, 0, 0, dpr, 0, -this.page * dpr);
      const top = this.margin[0];
      const g = pen.createLinearGradient(0, top - 18, 0, top + 20);
      g.addColorStop(0, "#000");
      g.addColorStop(1, "#0000");
      pen.globalCompositeOperation = "destination-out";
      pen.fillStyle = g;
      pen.fillRect(0, -this.glass.tall, this.glass.wide, this.glass.tall + top + 20);
      pen.globalCompositeOperation = "source-over";
    }
    if (this.signs.length > 0) this.sign();
    this.glass.written();
  }

  private sign(): void {
    const { pen, dpr, tall } = this.glass;
    pen.setTransform(dpr, 0, 0, dpr, 0, -this.page * dpr);
    pen.direction = "ltr";
    // The glass is as thick as whatever's on the screen, and that changes as you go.
    let letters = 20 * Math.max(0, 1 - this.page / this.tall());
    let ink = letters * this.body;
    for (const s of this.signs) {
      if (s.y < this.page - s.size * 0.4 || s.y > this.page + tall + s.size) continue;
      ink += s.size * s.text.length;
      letters += s.text.length;
      pen.font = HEAVY.font(s.size);
      pen.lineWidth = s.size * 0.045;
      const colours = s.colours?.();
      for (let i = 0; i < s.text.length; ) {
        let j = i + 1;
        while (j < s.text.length && colours?.[j] === colours?.[i]) j++;
        pen.fillStyle = pen.strokeStyle = colours ? stain(colours[i]) : CLEAR;
        const x = s.x + pen.measureText(s.text.slice(0, j)).width - pen.measureText(s.text.slice(i, j)).width;
        pen.fillText(s.text.slice(i, j), x, s.y);
        pen.strokeText(s.text.slice(i, j), x, s.y);
        i = j;
      }
    }
    if (letters > 0) this.glass.size = ink / letters;
  }
}
