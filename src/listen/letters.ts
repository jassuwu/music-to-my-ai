import type { Note, Stroke } from "../core/types";
import { hueOf, light, type Rgb } from "../look/colour";
import type { Surface } from "../look/surface";
import { LEAD, STANDS, type Em, type Spot } from "./lay";
import type { Kind } from "./room";

/**
 * The lines, in glass. A line that changes its mind melts from the old words
 * into the new ones while it moves to its new place. Whoever's working is lit
 * from underneath by their own notes, a letter at a time, and what they wrote
 * trails behind as pills, one for each word.
 *
 * Light means something here:
 *   amber     it's your turn. No note is ever this colour, and it doesn't go out
 *   a colour  somebody working, in the notes they last played
 *   dark      finished
 *   cracked   it stopped, and not because it was done
 */
const FONT = "rounded, ui-rounded, system-ui, sans-serif";
const PLAIN: Rgb = [0.6, 0.57, 0.74];
/** What waiting for you looks like, and the light it stands in: gold, over embers. Bright on dark, or it's only pretty. */
const gold = (i: number): Rgb => [1, 0.75 + 0.07 * Math.sin(i * 1.9), 0.2];
const EMBER = light(0.62, 0.17, 54);
/** Seconds for one sentence to become another. That's for news. */
const MELT = 0.85;
/** "working" to "thinking" isn't. The word changes, and the rest of the line stays as it is. */
const SWAP = 0.32;
const LEVELS = 12;
/** Longer than this between two pieces and the second starts a new trail. */
const PAUSE = 1.4;

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ease = (t: number): number => t * t * (3 - 2 * t);
/** Not so dark that it's lost on the water. The glass squares a tint, so this does too. */
function atLeast(c: Rgb, least: number): Rgb {
  const [r, g, b] = [c[0] * c[0], c[1] * c[1], c[2] * c[2]];
  const now = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const k = now >= least ? 0 : (least - now) / (1 - now);
  return [Math.sqrt(r + (1 - r) * k), Math.sqrt(g + (1 - g) * k), Math.sqrt(b + (1 - b) * k)];
}
/** Stained, not painted: the colour at full strength with a little of the room in it. */
function stain(c: Rgb): Rgb {
  const most = Math.max(...c);
  return atLeast([(c[0] / most) * 0.86 + PLAIN[0] * 0.16, (c[1] / most) * 0.86 + PLAIN[1] * 0.16, (c[2] / most) * 0.86 + PLAIN[2] * 0.16], 0.34);
}
/** The colour of a note, as everywhere else, except that the ones round amber move over. That one's taken. */
export function noteColour(midi: number): Rgb {
  const hue = 114 + ((((hueOf(midi) - 114) % 360) + 360) % 360) * (264 / 360);
  return light(0.52 + 0.3 * Math.min(1, Math.max(0, (midi - 34) / 56)), 0.17, hue);
}
const REST: Record<Kind, Rgb> = {
  yours: PLAIN,
  busy: [0.77, 0.75, 0.9],
  helper: [0.77, 0.75, 0.9],
  stopped: [0.9, 0.54, 0.56],
  done: [0.66, 0.65, 0.76],
  over: [0.8, 0.79, 0.92],
  nobody: [0.7, 0.67, 0.86],
  lost: [0.92, 0.91, 0.97],
};

interface Glyph {
  readonly ch: string;
  /** In letter heights. */
  readonly x: number;
  readonly w: number;
  readonly row: number;
}
interface Text {
  readonly rows: readonly string[];
  readonly kind: Kind;
  readonly glyphs: readonly Glyph[];
  readonly wide: number;
  tints: Rgb[];
  wants: Rgb[];
  readonly shards: readonly Shard[];
}
interface Shard {
  readonly path: readonly (readonly [number, number])[];
  readonly from: number;
  readonly to: number;
  readonly dx: number;
  readonly dy: number;
  readonly turn: number;
}
interface Pill {
  readonly x: number;
  readonly w: number;
  readonly row: number;
  /** The piece it was in, by when that landed. */
  readonly at: number;
  tint: Rgb;
  want: Rgb;
  grown: number;
}

const same = (a: Glyph | undefined, b: Glyph): boolean => a !== undefined && a.ch === b.ch && a.row === b.row && Math.abs(a.x - b.x) < 1e-6;

/** Same line, same cracks. */
function dice(seed: string): () => number {
  let h = 9;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 387420489);
  return () => (h = (Math.imul(h, 48271) >>> 0) % 2147483647) / 2147483647;
}

/** Glass that was dropped: a crack along it, a few across, and the pieces not quite back in place. */
function broken(wide: number, seed: string): Shard[] {
  const r = dice(seed);
  const along: [number, number][] = [];
  for (let x = -0.6; x < wide + 0.6; x += 0.2 + r() * 0.34) along.push([x, STANDS - 0.32 + (along.length % 2 ? 1 : -1) * (0.05 + r() * 0.17)]);
  along.push([wide + 0.7, STANDS - 0.3]);
  const y = (x: number): number => {
    const i = Math.max(1, along.findIndex((p) => p[0] >= x));
    const [a, b] = [along[i - 1]!, along[i]!];
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / Math.max(1e-6, b[0] - a[0]);
  };
  const cuts = [-0.6];
  for (let x = 1 + r() * 1.4; x < wide - 0.6; x += 1.5 + r() * 2.2) cuts.push(x);
  cuts.push(wide + 0.6);
  const out: Shard[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [a, b] = [cuts[i]!, cuts[i + 1]!];
    const seam = along.filter((p) => p[0] > a && p[0] < b);
    const [la, lb] = [i === 0 ? 0 : 0.16 * (r() - 0.5), i === cuts.length - 2 ? 0 : 0.16 * (r() - 0.5)];
    const middle: [number, number][] = [[a, y(a)], ...seam, [b, y(b)]];
    out.push({ path: [[a + la, -0.4], [b + lb, -0.4], ...[...middle].reverse()], from: a - 0.2, to: b + 0.2, dx: 0.03 * (r() - 0.5), dy: -0.02 * r(), turn: 0.03 * (r() - 0.5) });
    out.push({ path: [...middle, [b - lb, 1.6], [a - la, 1.6]], from: a - 0.2, to: b + 0.2, dx: 0.02 + 0.07 * (r() - 0.35), dy: 0.05 + 0.06 * r(), turn: 0.07 * (r() - 0.5) });
  }
  return out;
}

class Words {
  x = 0;
  y = 0;
  size = 0;
  private vx = 0;
  private vy = 0;
  private vs = 0;
  spot: Spot;
  from: Text | null = null;
  to: Text | null = null;
  t = 0;
  /** How many letters stay where they are while the end of the line changes. -1: it's news, and all of it melts. */
  stays = -1;
  /** Colours its letters have been given by notes. */
  stains: (Rgb | null)[] = [];
  /** The next letter to light. */
  next = 0;
  pills: Pill[] = [];
  fading: Pill[] = [];
  fade = 0;
  spoke = -99;
  penX = 0;
  row = 0;
  scroll = 0;
  hover = 0;
  phase = 0;

  constructor(spot: Spot) {
    this.spot = spot;
    // From further off.
    this.size = spot.size * 0.62;
    this.x = spot.x;
    this.y = spot.y - spot.size * 0.25;
  }

  get going(): boolean {
    return this.to === null;
  }

  /** Towards its place, with a little weight. True while it's on the way. */
  move(dt: number, still: boolean): boolean {
    const { x, y, size } = this.spot;
    const goal = this.going ? [x, y - size * 0.35, size * 0.6] : [x, y, size];
    const far = Math.abs(goal[0]! - this.x) + Math.abs(goal[1]! - this.y) + Math.abs(goal[2]! - this.size) * 3;
    if (still || (far < 0.25 && Math.abs(this.vx) + Math.abs(this.vy) + Math.abs(this.vs) < 2)) {
      [this.x, this.y, this.size] = goal as [number, number, number];
      this.vx = this.vy = this.vs = 0;
      return false;
    }
    for (let left = dt; left > 1e-6; left -= 0.012) {
      const h = Math.min(0.012, left);
      this.vx += ((goal[0]! - this.x) * 62 - this.vx * 13.5) * h;
      this.vy += ((goal[1]! - this.y) * 62 - this.vy * 13.5) * h;
      this.vs += ((goal[2]! - this.size) * 62 - this.vs * 13.5) * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.size += this.vs * h;
    }
    return true;
  }
  get speed(): readonly [number, number] {
    return [this.vx, this.vy];
  }
}

export class Letters {
  private readonly all = new Map<string, Words>();
  private readonly widths = new Map<string, number>();
  private readonly pot = document.createElement("canvas");
  private readonly melts: boolean;
  private stale = true;
  private hovered: string | null = null;
  private pushed = 0;
  /** How far the edge of a letter fades, in dots. */
  private soft = 0;
  still = false;
  /** Someone asked for more contrast. */
  stark = false;

  constructor(public glass: Surface) {
    this.melts = "filter" in glass.pen;
    if (this.melts) filters();
  }

  /** How wide some words are, in letter heights. */
  readonly em: Em = (words) => {
    let w = this.widths.get(words);
    if (w === undefined) {
      const { pen } = this.glass;
      pen.save();
      pen.font = `800 100px ${FONT}`;
      w = pen.measureText(words).width / 100;
      pen.restore();
      if (this.widths.size > 4000) this.widths.clear();
      this.widths.set(words, w);
    }
    return w;
  };

  private set_(kind: Kind, rows: readonly string[], key: string): Text {
    const glyphs: Glyph[] = [];
    rows.forEach((r, row) => {
      let x = 0;
      for (let i = 0; i < r.length; i++) {
        const to = this.em(r.slice(0, i + 1));
        if (r[i] !== " ") glyphs.push({ ch: r[i]!, x, w: to - x, row });
        x = to;
      }
    });
    const wide = Math.max(0.1, ...rows.map(this.em));
    return { rows, kind, glyphs, wide, tints: [], wants: [], shards: kind === "stopped" ? broken(wide, key) : [] };
  }

  /** Everything that should be on the water now. Whatever isn't in here goes. */
  set(spots: readonly Spot[], at_once = false): void {
    const now = new Set(spots.map((s) => s.line.key));
    for (const [key, w] of this.all) if (!now.has(key) && !w.going) this.say(w, null, at_once);
    for (const spot of spots) {
      const { key, kind } = spot.line;
      let w = this.all.get(key);
      if (!w) {
        this.all.set(key, (w = new Words(spot)));
        if (kind === "nobody") w.stains = [];
      }
      w.spot = spot;
      if (!w.to || w.to.kind !== kind || w.to.rows.join("\n") !== spot.rows.join("\n")) this.say(w, this.set_(kind, spot.rows, key), at_once);
      if (at_once) w.move(0, true);
    }
    this.stale = true;
  }

  private say(w: Words, text: Text | null, at_once: boolean): void {
    const was = w.to;
    if (text) {
      if (was && was.kind !== text.kind) {
        w.stains = [];
        this.drop(w);
      }
      text.tints = text.glyphs.map((_, i) => was?.tints[Math.min(i, was.tints.length - 1)] ?? REST[text.kind]);
      this.colour(w, text);
      if (at_once) text.tints = [...text.wants];
    }
    if (w.t >= 1 || !w.from) {
      // Nothing under way. (Or it has only just come.)
      w.from = was;
      w.t = 0;
    } else if (w.t >= 0.5) {
      w.from = was;
      w.t = 1 - w.t;
    }
    w.to = text;
    const { from } = w;
    w.stays = -1;
    if (from && text && from.kind === text.kind && (from.kind === "busy" || from.kind === "helper")) {
      w.stays = 0;
      while (w.stays < text.glyphs.length && same(from.glyphs[w.stays], text.glyphs[w.stays]!)) w.stays++;
    }
    if (at_once || this.still) w.t = 1;
  }

  private colour(w: Words, text: Text): void {
    const up = w.hover;
    text.wants = text.glyphs.map((_, i) => {
      let c: Rgb;
      if (text.kind === "yours") c = gold(i);
      else c = w.stains[i] && (text.kind === "busy" || text.kind === "helper" || text.kind === "nobody") ? stain(w.stains[i]!) : REST[text.kind];
      if (text.kind === "helper") c = [c[0] * 0.95, c[1] * 0.95, c[2] * 0.95];
      if (this.stark) c = atLeast(c, 0.62);
      return up > 0 ? mix(c, [1, 1, 1], 0.14 * up) : c;
    });
  }

  private of(id: string): Words | undefined {
    for (const w of this.all.values()) if (!w.going && w.spot.line.who.includes(id)) return w;
    return undefined;
  }

  hover(key: string | null): void {
    if (key === this.hovered) return;
    this.hovered = key;
    for (const [k, w] of this.all) {
      const to = k === key ? 1 : 0;
      if (w.hover === to) continue;
      w.hover = to;
      if (w.to) this.colour(w, w.to);
      this.stale = true;
    }
  }

  /** Something landed. It's drawn whether or not it's heard. */
  stroke(id: string, s: Stroke, at: number): void {
    const w = this.of(id);
    if (!w || w.spot.line.id !== id || (w.spot.line.kind !== "busy" && w.spot.line.kind !== "helper")) return;
    const room = w.spot.spare / w.spot.size - 0.2;
    if (room < 2.4) return;
    if (at - w.spoke > PAUSE) this.drop(w);
    w.spoke = at;
    const code = s.place === "code";
    if (w.pills.length > 0 && (s.opens || code)) this.down(w);
    if (code) w.penX = Math.min(room * 0.4, s.indent * 0.34);
    const many = Math.max(1, Math.min(s.words, 26));
    let spare = Math.max(1, Math.min(s.chars, many * 9));
    for (let i = 0; i < many; i++) {
      // Even shares, unevened by the one trace the text left.
      const share = i === many - 1 ? spare : Math.max(1, Math.round((spare / (many - i)) * (0.5 + ((s.grain * 7919 * (i + 1)) % 1))));
      spare = Math.max(1, spare - share);
      const long = Math.min(1.7, Math.max(0.16, share * 0.074));
      if (w.penX + long > room) this.down(w);
      w.pills.push({ x: w.penX, w: long, row: w.row, at, tint: [0.2, 0.19, 0.27], want: [0.34, 0.33, 0.45], grown: this.still ? 1 : -0.05 * i });
      w.penX += long + 0.13;
    }
    if (w.pills.length > 160) w.pills.splice(0, w.pills.length - 160);
    this.stale = true;
  }

  private down(w: Words): void {
    w.row++;
    w.penX = 0;
  }
  private drop(w: Words): void {
    w.fading = w.pills;
    w.fade = 1;
    w.pills = [];
    w.penX = w.row = 0;
    w.scroll = 0;
  }

  /** A note sounds: let its light go under the next letter of whoever played it. */
  note(id: string, n: Note): void {
    const w = this.of(id);
    const text = w?.to;
    if (!w || !text) return;
    const c = noteColour(n.midi);
    const low = n.role === "bass";
    const soft = n.role === "inner";
    const i = w.next++ % text.glyphs.length;
    const g = text.glyphs[i]!;
    if (text.kind === "busy" || text.kind === "helper") {
      if (!low || !w.stains[i]) w.stains[i] = c;
      // One note can stand for several letters, until they get their own.
      for (let p = i - 1; p >= 0 && !w.stains[p]; p--) w.stains[p] = c;
      this.colour(w, text);
      let at = -Infinity;
      for (const p of w.pills) if (p.at <= n.cause + 0.012 && p.at > at) at = p.at;
      if (!low) for (const p of w.pills) if (p.at === at) p.want = stain(c);
      this.stale = true;
    }
    const power = (low ? 0.6 : soft ? 0.9 : 2) * (0.25 + n.vel) * (0.4 + 0.6 * n.near);
    this.glow(w, g, c, power, low ? 1.7 : soft ? 0.6 : 0.8, low ? 0.5 : 0, n);
  }

  /** It said something and nobody played it: no chair, or no sound yet. It still gets some light. */
  mark(id: string, s: Stroke): void {
    const w = this.of(id);
    if (!w?.to) return;
    const g = w.to.glyphs[w.next++ % w.to.glyphs.length]!;
    this.glow(w, g, [0.42, 0.4, 0.62], 0.5 + Math.min(0.9, s.chars / 260), 0.9, 0.1);
  }

  private glow(w: Words, g: Glyph, c: Rgb, power: number, reach: number, below: number, n?: Note): void {
    const rise = n ? Math.max(-1, Math.min(1, (n.midi - 62) / 18)) : 0;
    const lean = n ? ((n.midi * 37) % 7) / 3 - 1 : 0;
    const [x, y] = this.at(w, g);
    // Whoever asked for more contrast gets darker water, not less glass.
    if (this.stark) power *= 0.3;
    this.glass.light(x, y + below * w.size, [c[0] * power, c[1] * power, c[2] * power], Math.max(11, w.size * reach), [lean * w.size * 1.4, -rise * w.size * 2.8 * (0.4 + (n?.vel ?? 0))]);
  }
  private at(w: Words, g: Glyph): [number, number] {
    return [w.x + (g.x + g.w / 2) * w.size, w.y + (STANDS + g.row * LEAD - 0.28) * w.size];
  }

  /** The room lights up letter by letter, once, for someone who has just walked in. */
  greet(k: number): void {
    for (const w of this.all.values()) {
      if (w.spot.line.kind !== "nobody" || !w.to) continue;
      const i = k % w.to.glyphs.length;
      const c = noteColour(52 + ((i * 7) % 24));
      w.stains[i] = c;
      this.colour(w, w.to);
      this.glow(w, w.to.glyphs[i]!, c, 1.5, 0.9, 0);
      this.stale = true;
    }
  }

  /**
   * On by `dt` seconds of ours and `flow` of the water's, which slows down
   * before it stops. True while a line is on the move or melting, which wants
   * every frame. A colour coming up doesn't.
   */
  step(dt: number, flow: number): boolean {
    let moving = false;
    let big = 0;
    let little = Infinity;
    for (const [key, w] of this.all) {
      if (w.move(dt, this.still)) moving = this.stale = true;
      if (w.t < 1) {
        w.t = Math.min(1, w.t + dt / (w.stays < 0 ? MELT : SWAP));
        moving = this.stale = true;
      } else if (w.going) {
        this.all.delete(key);
        this.stale = true;
        continue;
      }
      for (const text of [w.from, w.to]) {
        if (!text) continue;
        text.tints.forEach((c, i) => {
          const want = text.wants[i]!;
          const far = Math.abs(want[0] - c[0]) + Math.abs(want[1] - c[1]) + Math.abs(want[2] - c[2]);
          if (far === 0) return;
          text.tints[i] = far < 0.012 ? want : mix(c, want, 1 - Math.exp(-dt * 7));
          this.stale = true;
        });
      }
      if (w.fade > 0) {
        w.fade = Math.max(0, w.fade - dt * 3.2);
        if (w.fade === 0) w.fading = [];
        this.stale = true;
      }
      const up = Math.max(0, w.row - 2);
      if (w.scroll !== up) {
        w.scroll = this.still || Math.abs(up - w.scroll) < 0.01 ? up : w.scroll + (up - w.scroll) * (1 - Math.exp(-dt * 9));
        moving = this.stale = true;
      }
      for (const p of w.pills) {
        const far = Math.abs(p.want[0] - p.tint[0]) + Math.abs(p.want[1] - p.tint[1]) + Math.abs(p.want[2] - p.tint[2]);
        if (p.grown >= 1 && far === 0) continue;
        p.grown = Math.min(1, p.grown + dt * 4.5);
        p.tint = far < 0.012 ? p.want : mix(p.tint, p.want, 1 - Math.exp(-dt * 8));
        this.stale = true;
      }
      if (!w.going) [big, little] = [Math.max(big, w.size), Math.min(little, w.size)];
      if (flow > 0 && !w.going) this.warm(w, flow);
    }
    this.push(dt);
    if (this.stale) {
      this.stale = false;
      // There's one thickness of glass for all of it. Thick enough for the big ones is mud for the small ones, so: in
      // between. And the glass feels its way round a letter in steps, which show as stripes if they're too far apart, so
      // it's never thicker than that, and close to it the letters get a softer edge to feel.
      const thick = big > 0 ? Math.min(big * 0.6 + little * 0.4, little * 2.2) : 60;
      this.glass.size = Math.max(30, Math.min(thick, 156 / this.glass.dpr));
      this.soft = Math.max(0, this.glass.size * this.glass.dpr * 0.021 - 1.9) * 2;
      this.draw();
    }
    return moving;
  }

  /** The light somebody waiting for you stands in. It doesn't fade, so it's topped up as it goes. */
  private warm(w: Words, flow: number): void {
    const { kind } = w.spot.line;
    const level = kind === "yours" ? 0.068 : w.hover > 0 ? 0.12 : 0;
    if (level === 0 || !w.to) return;
    w.phase += flow;
    const n = w.to.glyphs.length;
    const many = this.still ? n : 2;
    const breath = this.still ? 1 : 1 + 0.25 * Math.sin(w.phase * 1.25);
    const k = ((level * breath * 0.36 * n * flow) / many) * (this.still ? 1.9 : 1);
    const c = kind === "yours" ? EMBER : ([0.5, 0.46, 0.8] as const);
    for (let i = 0; i < many; i++) {
      // Round and round by a step that never quite repeats.
      const g = w.to.glyphs[this.still ? i : Math.floor(((w.phase * 7.3 + i * 0.5 + (w.phase * 43.7) % 0.21) % 1) * n)]!;
      this.glow(w, g, c, k, 0.85, 0.34);
    }
  }

  /** Something that size can't move without moving the water. */
  private push(dt: number): void {
    this.pushed += dt;
    if (this.still || this.pushed < 0.05) return;
    this.pushed = 0;
    for (const w of this.all.values()) {
      const [vx, vy] = w.speed;
      if (Math.abs(vx) + Math.abs(vy) < 60 || !w.to) continue;
      const g = w.to.glyphs[Math.floor(Math.random() * w.to.glyphs.length)]!;
      const [x, y] = this.at(w, g);
      this.glass.light(x, y, [0, 0, 0], w.size * 0.8, [vx * 0.12, vy * 0.12]);
    }
  }

  private draw(): void {
    const { pen, dpr, paper } = this.glass;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, paper.width, paper.height);
    // Furthest first.
    for (const w of [...this.all.values()].sort((a, b) => a.size - b.size)) {
      const [from, to] = [w.t < 1 ? w.from : null, w.to];
      const t = ease(w.t);
      if (w.t >= 1 && to) this.letters(pen, to, w.size, 1, dpr, w.x * dpr, w.y * dpr);
      else if (w.stays >= 0 && from && to) {
        // One goes, then the other comes. Never both at once, or for a moment it's neither.
        this.letters(pen, to, w.size, 1, dpr, w.x * dpr, w.y * dpr, 0, w.stays);
        this.letters(pen, from, w.size, Math.max(0, 1 - w.t * 2.5), dpr, w.x * dpr, w.y * dpr, w.stays);
        this.letters(pen, to, w.size, Math.max(0, w.t * 1.7 - 0.7), dpr, w.x * dpr, w.y * dpr, w.stays);
      }
      else if (w.t < 1) this.melting(w, from, to, t);
      this.trail(pen, w, dpr, from, t);
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    this.glass.written();
  }

  /** Both of them at once, run together and pulled apart again. */
  private melting(w: Words, from: Text | null, to: Text | null, t: number): void {
    const { pen, dpr } = this.glass;
    if (!this.melts) {
      for (const [text, k] of [[from, 1 - t], [to, t]] as const) if (text) this.letters(pen, text, w.size, k, dpr, w.x * dpr, w.y * dpr);
      return;
    }
    const pad = w.size * 0.5;
    const wide = Math.ceil((Math.max(from?.wide ?? 0, to?.wide ?? 0) * w.size + pad * 2) * dpr);
    const high = Math.ceil(((Math.max(from?.rows.length ?? 1, to?.rows.length ?? 1) * LEAD + 0.2) * w.size + pad * 2) * dpr);
    const { pot } = this;
    if (pot.width < wide || pot.height < high) {
      pot.width = Math.max(pot.width, wide);
      pot.height = Math.max(pot.height, high);
    }
    const p = pot.getContext("2d")!;
    p.setTransform(1, 0, 0, 1, 0, 0);
    // And what's just past the edge, or a sliver of the last one gets drawn along with it.
    p.clearRect(0, 0, wide + 4, high + 4);
    if (from) this.letters(p, from, w.size, 1 - t, dpr, pad * dpr, pad * dpr);
    if (to) this.letters(p, to, w.size, t, dpr, pad * dpr, pad * dpr);
    // Thickest in the middle, and clear glass at both ends.
    const m = Math.sin(Math.PI * w.t);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalAlpha = 1;
    pen.filter = `blur(${(m * w.size * 0.085 * dpr).toFixed(2)}px) url(#melt${Math.round(m * (LEVELS - 1))})`;
    pen.drawImage(pot, 0, 0, wide, high, Math.round((w.x - pad) * dpr), Math.round((w.y - pad) * dpr), wide, high);
    pen.filter = "none";
  }

  private letters(c: CanvasRenderingContext2D, text: Text, size: number, alpha: number, dpr: number, x: number, y: number, first = 0, end = Infinity): void {
    if (alpha <= 0.004) return;
    c.save();
    c.setTransform(dpr * size, 0, 0, dpr * size, x, y);
    c.globalAlpha = alpha;
    c.lineJoin = "round";
    c.textBaseline = "alphabetic";
    const some = (from: number, to: number): void => {
      text.glyphs.forEach((g, i) => {
        if (i < first || i >= end || g.x + g.w < from || g.x > to) return;
        const [r, gr, b] = text.tints[i]!;
        c.fillStyle = c.strokeStyle = `rgb(${Math.round(r * 255)} ${Math.round(gr * 255)} ${Math.round(b * 255)})`;
        c.save();
        // A font one unit high isn't a font. Set it at a hundred and shrink it.
        c.translate(g.x, STANDS + g.row * LEAD);
        c.scale(0.01, 0.01);
        c.font = `800 100px ${FONT}`;
        c.fillText(g.ch, 0, 0);
        // Fatter than the font goes, so there's some glass to look into.
        if (size > 24) {
          c.lineWidth = 4.5;
          c.strokeText(g.ch, 0, 0);
        }
        if (this.soft > 0) {
          c.globalAlpha = alpha * 0.45;
          c.lineWidth = (size > 24 ? 4.5 : 0) + (this.soft * 100) / (dpr * size);
          c.strokeText(g.ch, 0, 0);
        }
        c.restore();
      });
    };
    if (text.shards.length === 0) some(-Infinity, Infinity);
    else
      for (const s of text.shards) {
        c.save();
        const mx = (s.from + s.to) / 2;
        c.translate(s.dx + mx, s.dy + STANDS);
        c.rotate(s.turn);
        c.translate(-mx, -STANDS);
        c.beginPath();
        s.path.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
        c.closePath();
        c.clip();
        some(s.from, s.to);
        c.restore();
      }
    c.restore();
  }

  private trail(c: CanvasRenderingContext2D, w: Words, dpr: number, from: Text | null, t: number): void {
    if (w.pills.length + w.fading.length === 0 || !w.to) return;
    const end = (text: Text): number => this.em(text.rows[text.rows.length - 1]!);
    // Out of the way before longer words arrive, and not back before the longer ones have gone.
    const [was, is] = [from ? end(from) : end(w.to), end(w.to)];
    const left = was + (is - was) * (is > was ? Math.min(1, t * 4) : Math.max(0, t * 4 - 3)) + 0.62;
    c.setTransform(dpr * w.size, 0, 0, dpr * w.size, (w.x + left * w.size) * dpr, (w.y + (w.to.rows.length - 1) * LEAD * w.size) * dpr);
    const edge = this.glass.wide - w.x - left * w.size;
    const put = (p: Pill, up: number, alpha: number): void => {
      const row = p.row - up;
      const k = alpha * Math.min(1, Math.max(0, row + 1)) * Math.min(1, Math.max(0, p.grown));
      if (k <= 0.01 || (p.x + p.w + 0.3) * w.size > edge) return;
      c.globalAlpha = k;
      c.fillStyle = `rgb(${p.tint.map((x) => Math.round(x * 255)).join(" ")})`;
      c.beginPath();
      c.roundRect(p.x, STANDS - 0.68 + row * 0.29, p.w * ease(Math.min(1, Math.max(0.2, p.grown))), 0.2, 0.1);
      c.fill();
    };
    const last = Math.max(0, w.fading.reduce((a, p) => Math.max(a, p.row), 0) - 2);
    for (const p of w.fading) put(p, last, w.fade);
    for (const p of w.pills) put(p, w.scroll, 1);
    c.globalAlpha = 1;
  }

  /** The size changed and the paper's blank. */
  redraw(): void {
    this.stale = true;
  }
}

/** One of these per step of melting: more and more contrast, so blurred edges pull together like drops. */
function filters(): void {
  const first = document.getElementById("melt");
  if (!first || document.getElementById("melt0")) return;
  for (let i = 0; i < LEVELS; i++) {
    const m = i / (LEVELS - 1);
    const f = first.cloneNode(true) as Element;
    f.id = `melt${i}`;
    f.firstElementChild!.setAttribute("values", `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${1 + 6 * m} ${-1.15 * m}`);
    first.after(f);
  }
}
