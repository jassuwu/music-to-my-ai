import type { Composer, Damp, End, Gesture, Note, ReplyEvent, Role, Scene, Stop, Stroke } from "../../core/types";
import { join } from "../../music/gather";
import { pick, rng, wobble, type Rng } from "../../music/rng";
import { again, change, seed, type Cell } from "./cell";
import {
  FIELDS, ground, hold, Key, LANES, mask, mod12, mod7, OPENINGS, ROWS, rubs, settle, STREETS, WALKS, type Field, type Name,
} from "./fields";
import { KALIMBA, MARIMBA, VIBES } from "./trio";

/**
 * Three people round a table, passing a reply between them.
 *
 * Every piece of text that lands is one note, and the gaps between them decide
 * whose. After a wait, however short, it's the low hand: a marimba bar with some
 * weight on it. Pieces that come close behind go to the vibraphone, lightly, in
 * between. Left to itself that falls into threes and twos, but it's never left
 * to itself: the lilt is the text's own, and a different text lilts differently.
 *
 * The kalimba has the tune (cell.ts). At a full stop with some words behind it
 * the field changes, a low bar says so, and the pedal clears. None of those is home. Low do is struck
 * once, when the reply is over.
 */

/** The least time between notes when something matters. */
const TIGHT = 0.12;
/** A must waits at most this long for room. */
const LATE = 0.1;
/** Onsets in any one second. One more for what can't wait, and never two. */
const BUSY = 6;
const LAST = BUSY + 1;
/** A full stop holds this long in case a new paragraph comes with it. Longer than a tick. */
const PAUSE = 0.014;
/** Seconds a passing vibraphone note takes to go, with the pedal half down. A chord gets longer. */
const AIR = 3;
/** Handed over this early, to land exactly on time. */
const AHEAD = 0.011;

/** Threes and twos, for when the text comes evenly. */
const GROUPS: readonly (readonly number[])[] = [
  [3, 3, 2],
  [3, 2],
  [2, 3, 3],
  [3, 2, 2],
  [3, 3, 2, 2],
];
/** How the vibraphone goes round its four bars. */
const ROUNDS: readonly (readonly number[])[] = [
  [2, 1, 3],
  [1, 3, 2, 0],
  [3, 1, 2],
  [1, 2, 3, 2, 0],
  [2, 3, 1, 0, 3],
];
/** And the marimba its three. */
const STEPS: readonly (readonly number[])[] = [
  [0, 2, 1],
  [0, 1, 2, 1],
  [1, 0, 2],
  [0, 2, 1, 2],
];
/** Code: five notes that suit everything, by indentation. */
const LADDER = [-3, -2, 0, 1, 2, 4];

const RANK: Record<Stop, number> = { none: 0, word: 1, clause: 2, line: 3, sentence: 4, question: 5 };

/** Some text, and how the block before it ended if that's in here too. */
interface Moment extends Stroke {
  readonly ended: Stop;
  /** A heading went by in here, of this level. */
  readonly heads: number;
}
const one = (s: Stroke): Moment => ({ ...s, ended: "none", heads: s.opens && s.place === "heading" ? s.level || 1 : 0 });
function merge(a: Moment, s: Stroke): Moment {
  const b = one(s);
  if (!s.opens) return { ...b, ...join(a, s), at: s.at, ended: a.ended, heads: a.heads };
  return {
    ...b, chars: a.chars + s.chars, words: a.words + s.words, lines: a.lines + s.lines, total: a.total,
    ended: RANK[a.stop] > RANK[a.ended] ? a.stop : a.ended, heads: b.heads || a.heads,
  };
}
const over = (s: Stop): boolean => s === "sentence" || s === "question";

class Player {
  begun = false;
  ended = false;
  held: Moment | null = null;
  due = Infinity;
  cause = 0;
  heard = -9;
  /** Last onset, and the end of whatever is still being rolled. */
  last = -9;
  busy = -9;
  breath = 0;
  readonly onsets = new Float64Array(LAST).fill(-9);
  beat = 0;
  brushed = false;
  place: Stroke["place"] | "" = "";
  usual = 24;
  /** Usual time between pieces, and between its own notes. */
  pace = 0.15;
  swing = 0.22;
  // The low hand.
  since = 0;
  groups: readonly number[] = GROUPS[0]!;
  group = 0;
  steps: readonly number[] = STEPS[0]!;
  step = 0;
  // The vibraphone.
  round: readonly number[] = ROUNDS[0]!;
  turn = 0;
  // The tune: what this reply is about, how it goes in this phrase, and right now.
  theme: Cell = [];
  cell: Cell = [];
  now: Cell = [];
  next = 0;
  rests = 0;
  /** This phrase has said its three notes, plainly, once. */
  told = false;
  /** Where the tune stands, where it is, in scale steps, and when it last spoke. */
  stand = 9;
  at = 9;
  sung = -9;
  /** And on which tine. */
  tine = 0;
  /** When this phrase began, and how many strokes are in it. */
  began = -9;
  strokes = 0;
  sentences = 0;
  paragraphs = 0;
  fresh = true;
  /** The full stop about to be played is the last of its paragraph. */
  closes = false;
  asking = false;
  high = -99;
  spark = -9;
  // Everything else.
  item = 0;
  street = STREETS[0]!;
  figure = 0;
  top = 9;
  row = 0;
  rows: readonly Name[] = ROWS[0]!;
  line = 0;
  indent = 0;
  muse = 0;

  constructor(readonly id: string, public scene: Scene, readonly r: Rng) {}
}

export class Postcards implements Composer {
  private readonly players = new Map<string, Player>();
  private later: Gesture[] = [];
  private r: Rng;
  private count = 0;
  // What they've agreed on.
  private home = 0;
  private key = new Key(0);
  private conversation = NaN;
  private field: Field = FIELDS.I;
  private hand: number[] = [];
  private tenor: number[] = [];
  private bass = 45;
  private turned = -9;
  private walk: readonly Name[] = OPENINGS[0]!;
  private way = 0;
  private house = 0;
  private trips: number[] = [];
  /** For the lab: what was decided, and when. */
  trace: ((at: number, what: string) => void) | null = null;

  constructor(private readonly seed: number) {
    this.r = rng(seed);
  }

  hear(e: ReplyEvent, scene: Scene): Gesture[] {
    if (e.type === "begin") {
      this.sit(e.stream, e.seed, scene);
      return [];
    }
    const p = this.players.get(e.stream) ?? this.sit(e.stream, 1, scene);
    p.scene = scene;
    this.release(p, e.at);
    if (e.type === "end") this.finish(p, e);
    else this.stroke(p, e);
    return this.handOver(e.at);
  }

  tick(now: number): Gesture[] {
    for (const p of this.players.values()) this.release(p, now);
    return this.handOver(now);
  }

  // ---------------------------------------------------------------- when

  private release(p: Player, now: number): void {
    if (!p.held || now < p.due) return;
    const m = p.held;
    const at = p.due;
    p.held = null;
    p.due = Infinity;
    this.play(p, m, at, p.cause);
  }

  private handOver(now: number): Gesture[] {
    if (this.later.length === 0) return [];
    const out: Gesture[] = [];
    const keep: Gesture[] = [];
    for (const g of this.later) (g.at <= now + AHEAD ? out : keep).push(g);
    this.later = keep;
    return out.sort((a, b) => a.at - b.at);
  }

  /** How long an ordinary piece of text waits its turn. Grows as a reply goes on. */
  private gap(p: Player, total: number): number {
    const age = 0.135 + 0.11 * (1 - Math.exp(-total / 2600)) + 0.42 * (1 - Math.exp(-total / 24000));
    const { near, tired, voices } = p.scene;
    return age * (1 + 1.7 * (1 - near)) * (1 + 2.4 * tired) * (1 + 0.35 * (voices - 1));
  }

  private need(p: Player, m: Moment): number {
    const { near, tired } = p.scene;
    if (m.place === "thinking") return 0.95 + 0.55 * ((m.grain * 7) % 1) + 0.5 * tired + 0.4 * (1 - near);
    if (m.place === "tool") return 0.55 + 0.4 * (1 - near) + 0.3 * tired;
    if (m.place === "code") {
      const long = 1 - Math.exp(-p.line / 80);
      return Math.max(m.lines > 0 || m.begins ? 0.14 + 0.34 * long : 0.45 + 0.8 * long, this.gap(p, m.total) * 0.75);
    }
    // A question has somewhere to get to. It doesn't sit through the rest.
    return Math.max(this.gap(p, m.total), p.breath * (m.asking ? 0.4 : 1));
  }

  /** Worth a note of its own even if the hands are full. */
  private matters(p: Player, m: Moment): boolean {
    if (m.place === "thinking" || m.place === "tool") return false;
    if (m.place === "code") return m.opens;
    if (m.place === "table") return m.opens;
    return m.opens || over(m.stop) || m.chars >= 110 || (m.stop === "clause" && m.at - p.sung > 0.5) || (m.begins && m.at - p.sung > 0.35);
  }

  private stroke(p: Player, s: Stroke): void {
    const now = s.at;
    const quiet = now - p.heard;
    p.heard = now;
    p.usual += (Math.min(200, s.chars) - p.usual) * 0.08;
    p.pace += (Math.min(0.5, quiet) - p.pace) * 0.15;
    if (this.brush(p, s)) return;

    // One piece that ends a paragraph and opens the next is one note, not two.
    if (!p.held && p.begun && now - p.last < 0.045 && s.opens && s.place === "prose" && (p.place === "prose" || p.place === "heading") && s.chars < 110) {
      p.fresh = true;
      p.place = "prose";
      return;
    }
    // A full stop still owed when something else opens: it was the last of its
    // paragraph, and it's played as an ending, not folded into what follows.
    if (p.held && p.due < Infinity && s.opens && p.held.place === "prose" && over(p.held.stop) && s.place === "prose") {
      const h = p.held;
      p.held = null;
      p.due = Infinity;
      p.closes = true;
      return this.play(p, h, Math.max(now, Math.min(now + LATE, p.last + TIGHT), Math.min(now + 0.2, p.onsets[p.beat]! + 1)), p.cause);
    }
    const m = p.held ? merge(p.held, s) : one(s);
    const matters = this.matters(p, m);
    const must = matters && (m.opens || m.stop === "question" || over(m.ended) || m.chars >= 110);
    let need = this.need(p, m);
    if (must) need = Math.max(TIGHT, p.breath * 0.4);
    else if (matters) need = Math.max(TIGHT * (1 + 1.6 * (1 - p.scene.near) + 2 * p.scene.tired), p.breath * (m.asking ? 0.4 : 0.8));
    // Ordinary words leave one place a second free for what can't wait.
    let open = Math.max(p.last + need, p.busy, p.onsets[(p.beat + (must ? 1 : 2)) % LAST]! + 1);
    if (must) open = Math.max(p.last + 0.045, Math.min(open, now + LATE), p.onsets[p.beat]! + 1);
    else if (p.scene.voices > 1 && !this.leads(p) && this.crowd(now) > 3) open = Math.max(open, now + 0.1);

    if (now >= open || p.last < 0) {
      // Is it the end of the paragraph? The next words may be in this same breath.
      if (m.stop === "sentence" && m.past <= 2 && m.place === "prose" && p.begun) {
        this.owe(p, m, now, now + PAUSE);
        return;
      }
      p.held = null;
      p.due = Infinity;
      this.play(p, m, now, now, quiet);
      return;
    }
    // Late is worse than with the next words, unless only this note can say it.
    const soon = p.due < Infinity || (open - now < 0.09 && p.pace > 0.06);
    this.owe(p, m, now, matters && (must || soon) ? Math.min(p.due, open) : Infinity);
  }

  private owe(p: Player, m: Moment, now: number, due: number): void {
    if (!p.held || p.due === Infinity) p.cause = now;
    p.held = m;
    p.due = due;
  }

  /**
   * Text that lands a frame or two behind a note is the other mallet of the same
   * stroke. Once a stroke, and never when it has something of its own to say.
   */
  private brush(p: Player, s: Stroke): boolean {
    const late = s.at - p.last;
    if (p.held || p.brushed || late < 0.014 || late > 0.07 || s.at < p.busy - 0.03 || s.opens || over(s.stop) || s.chars > 60) return false;
    if (p.place !== "prose" || s.place !== "prose" || p.swing < 0.15 || !this.leads(p) || p.scene.near < 0.4 || this.crowd(s.at) > 4) return false;
    const n = this.hand[p.round[p.turn++ % p.round.length]!];
    if (n === undefined) return false;
    p.brushed = true;
    p.onsets[p.beat] = s.at;
    p.beat = (p.beat + 1) % LAST;
    this.note(p, s.at, s.at, n, 0.22 + 0.04 * p.r(), "inner", VIBES);
    return true;
  }

  /** Onsets in the last second, everyone's. */
  private crowd(at: number): number {
    let n = 0;
    for (const t of this.struck) if (at - t < 1 && t <= at + 0.6) n++;
    return n;
  }
  private readonly struck = new Float64Array(10).fill(-9);
  private stroked = 0;

  private onset(p: Player, at: number, until = at): void {
    p.strokes += 1;
    if (p.last > 0) p.swing += (Math.min(1.4, at - p.last) - p.swing) * 0.2;
    p.last = at;
    p.busy = until;
    p.onsets[p.beat] = at;
    p.beat = (p.beat + 1) % LAST;
    p.breath = 0;
    p.brushed = false;
  }

  // ---------------------------------------------------------------- who

  private sit(id: string, conversation: number, scene: Scene): Player {
    const alone = ![...this.players.values()].some((q) => !q.ended);
    this.count += 1;
    const r = rng((Math.imul(this.seed, 2654435761) ^ Math.imul(conversation | 0, 40503) ^ Math.imul(this.count, 69621)) >>> 0);
    const p = new Player(id, scene, r);
    this.players.delete(id);
    this.players.set(id, p);
    if (alone) {
      for (const [k, q] of this.players) if (q.ended) this.players.delete(k);
      this.r = r;
      if (conversation !== this.conversation) {
        // Up in the morning, down by evening.
        const sun = Math.cos(((scene.hour - 11) / 24) * 2 * Math.PI);
        const own = Math.imul(conversation | 0, 48271) >>> 4;
        this.home = 55 + Math.round(5.5 + 2.5 * sun) + (own % 7) - 3;
        this.conversation = conversation;
      }
      this.key = new Key(this.home);
      this.house = 0;
      this.trips = [3, -4, 5, -3, 2, -5].sort(() => r() - 0.5);
      this.walk = pick(r, OPENINGS);
      this.way = 0;
      this.turned = -9;
      this.hand = [];
      this.trace?.(0, `key ${this.home}`);
    }
    p.groups = pick(r, GROUPS);
    p.round = pick(r, ROUNDS);
    p.steps = pick(r, STEPS);
    p.theme = p.cell = p.now = seed(r);
    return p;
  }

  /** The nearest reply has the tune. The rest play inside it. */
  private leads(p: Player): boolean {
    for (const q of this.players.values()) {
      if (q === p || q.ended || !q.begun || p.heard - q.heard > 20) continue;
      if (q.scene.near > p.scene.near + 0.05) return false;
      if (Math.abs(q.scene.near - p.scene.near) <= 0.05 && q.scene.seat < p.scene.seat) return false;
    }
    return true;
  }
  private company(p: Player): boolean {
    for (const q of this.players.values()) if (q !== p && !q.ended && p.heard - q.heard < 20) return true;
    return false;
  }

  // ---------------------------------------------------------------- harmony

  /** Everyone moves to a new field. Returns the bars that may ring on. */
  private move(name: Name, at: number, tune: number, bass?: number): number {
    this.field = FIELDS[name];
    this.bass = bass ?? ground(this.key, this.field, this.bass);
    const top = this.key.midi(tune, this.field);
    this.hand = hold(this.key, this.field, this.hand, 60, Math.max(70, Math.min(76, top - 2)));
    // The marimba's own three: the low note's octave and what sits round it.
    const mid: number[] = [];
    for (let s = this.key.step(49); s <= this.key.step(64); s++) {
      const deg = mod7(s);
      const n = this.key.midi(s, this.field);
      if (n >= 50 && n <= 63 && (deg === this.field.bass || this.field.tones.slice(0, 3).includes(deg)) && mid.every((x) => n - x > 1)) mid.push(n);
    }
    this.tenor = mid.length > 3 ? [mid[0]!, mid[1]!, mid[mid.length - 1]!] : mid;
    this.turned = at;
    this.trace?.(at, name);
    return mask(this.key, this.field);
  }

  private onward(grain: number): Name {
    this.way += 1;
    if (this.way >= this.walk.length) {
      const last = this.walk[this.walk.length - 1]!;
      const pool = (grain > 0.74 ? LANES : WALKS).filter((w) => w !== this.walk && w[0] !== last);
      this.walk = pick(this.r, pool);
      this.way = 0;
    }
    return this.walk[this.way]!;
  }

  private moveHouse(p: Player, at: number): void {
    this.house += 1;
    const by = this.house % 3 === 0 ? 0 : this.trips[this.house % this.trips.length]!;
    this.key = new Key(this.home + by);
    this.walk = pick(this.r, OPENINGS.filter((w) => w !== this.walk));
    this.way = 0;
    // A new place, and the tune turned over. The next one after that, back.
    p.theme = p.theme.map((x) => ({ ...x, s: -x.s }));
    p.cell = p.now = p.theme;
    p.paragraphs = 0;
    this.trace?.(at, `house ${by >= 0 ? "+" : ""}${by}`);
  }

  // ---------------------------------------------------------------- the tune

  private centre(p: Player): number {
    return this.key.step([75, 79, 72][p.scene.seat % 3]! + (p.place === "quote" ? -4 : 0));
  }

  /** A new phrase. The tune is the last one with something about its end changed. */
  private phrase(p: Player, at: number): void {
    if (p.fresh && p.strokes === 0 && p.paragraphs > 0) {
      // The last one never got a word in. It'll do, from wherever we are now.
      p.fresh = false;
      p.stand = this.where(p, p.now);
      return;
    }
    if (p.fresh) {
      p.fresh = false;
      // Back from wherever the code or the list went.
      p.at = Math.max(this.centre(p) - 3, Math.min(this.centre(p) + 3, p.at));
      p.paragraphs += 1;
      p.sentences = 0;
      // Every paragraph starts from the same three notes. Over a long reply
      // those move too, one of them at a time.
      if (p.paragraphs % 4 === 0) p.theme = change(p.theme, p.r, 0);
      p.cell = p.paragraphs > 1 ? change(p.theme, p.r) : p.theme;
      p.groups = pick(p.r, GROUPS);
      p.round = pick(p.r, ROUNDS);
      p.steps = pick(p.r, STEPS);
    } else {
      p.sentences += 1;
      p.cell = change(p.cell, p.r);
    }
    p.now = p.cell;
    p.next = 0;
    p.rests = 0;
    p.told = false;
    p.group = 0;
    p.began = at;
    p.strokes = 0;
    p.closes = false;
    p.stand = this.where(p, p.now);
    this.trace?.(at, `cell ${p.cell.map((x) => `${x.s}${x.on ? "" : "'"}`).join(" ")} from ${p.stand}`);
  }

  /**
   * Where to stand to play it. The whole tune moves until its strong notes fit
   * what's ringing, so it keeps its shape. Near where the tune was left, and
   * among the warm tines.
   */
  private where(p: Player, cell: Cell): number {
    const c = this.centre(p);
    const mid = (Math.max(...cell.map((x) => x.s)) + Math.min(...cell.map((x) => x.s))) / 2;
    let best = c;
    let cost = Infinity;
    for (let s = c - 7; s <= c + 7; s++) {
      let v = Math.abs(s + mid - c - (p.sentences % 3 === 2 ? 1.5 : 0)) * 0.3 + Math.max(0, Math.abs(s + cell[0]!.s - p.at) - 1) * 0.42 + (s + cell[0]!.s === p.at ? 0.5 : 0);
      for (const x of cell) {
        const n = this.key.midi(s + x.s, this.field);
        if (n < 66 || n > 84) v += 4;
        if (rubs(this.key, this.field, s + x.s)) v += 3;
        else if (x.on && !this.field.rest.includes(mod7(s + x.s))) v += 0.6;
      }
      if (v < cost) [cost, best] = [v, s];
    }
    return best;
  }

  /** The next note of the tune, if this is the kind of place it wants. */
  private sings(p: Player, down: boolean, at: number): boolean {
    if (p.rests > 0) {
      p.rests -= 1;
      return false;
    }
    if (at - p.sung < 0.1) return false;
    if (!p.told) return true;
    const pip = p.now[p.next]!;
    return pip.on === down || at - p.sung > p.swing * 1.8;
  }

  private sing(p: Player): number {
    if (p.next >= p.now.length) p.next = 0;
    if (p.next === 0 && p.sung > p.began) p.stand = this.where(p, p.now);
    const pip = p.now[p.next++]!;
    if (p.next >= 3) p.told = true;
    let to = p.stand + pip.s;
    if (p.next >= p.now.length) {
      // Said. Let it hang for a step or two, then say it again a little differently.
      p.next = 0;
      p.rests = 1 + Math.floor(p.r() * 2.4);
      p.now = again(p.cell, p.r);
    }
    return this.fit(to, false, Math.sign(to - p.at) || 1);
  }

  /** The nearest step that suits the field: one it can stand on, or at least not grind on. */
  private fit(step: number, strong: boolean, way: number): number {
    const fine = (s: number): boolean => {
      const n = this.key.midi(s, this.field);
      return n >= 64 && n <= 86 && !rubs(this.key, this.field, s) && (!strong || this.field.rest.includes(mod7(s)));
    };
    for (const by of [0, way, -way, 2 * way, -2 * way, 3 * way, -3 * way]) if (fine(step + by)) return step + by;
    return settle(this.field, step);
  }

  /** Asking: only ever upward. What's left above is for the question mark, and the door. */
  private climb(p: Player, top = 78): number | null {
    for (let s = p.high + 1; s <= p.high + 4; s++) {
      const n = this.key.midi(s, this.field);
      if (n > top) return null;
      if (n >= 64 && !rubs(this.key, this.field, s) && this.field.rest.includes(mod7(s))) return s;
    }
    return null;
  }
  /** One up from here, or the one after if that one grinds. */
  private above(step: number): number {
    for (let s = step + 1; ; s++) if (!rubs(this.key, this.field, s)) return s;
  }

  // ---------------------------------------------------------------- playing

  private play(p: Player, m: Moment, at: number, cause: number, quiet = 0): void {
    // Whatever was still being rolled gives way, except what the tune was saying.
    if (p.busy > at + 0.02) {
      this.later = this.later.filter((g) => g.stream !== p.id || g.type !== "note" || g.at <= at || g.role === "lead");
      for (const g of this.later) if (g.stream === p.id && g.type === "note" && g.at > at - 0.03) (g as { at: number }).at = Math.max(g.cause, at - 0.03);
    }
    const from = p.place;
    p.place = m.place;
    if (m.place === "thinking" || m.place === "tool") return this.think(p, m, at, cause);
    if (!p.begun || from === "thinking" || from === "tool") {
      p.begun = true;
      return this.open(p, m, at, cause, from !== "");
    }
    if (m.heads && m.place !== "heading") this.moveHouse(p, at);
    if (m.place === "code") return this.code(p, m, at, cause, from);
    if (m.place === "table") return this.table(p, m, at, cause, from);
    if (!this.leads(p)) return this.beside(p, m, at, cause);
    if (m.opens) p.fresh = true;
    // A heading and its first words in one piece: the new place still has to open.
    if (m.heads && (m.place === "prose" || m.place === "quote")) return this.open(p, m, at, cause, false);
    if (m.place === "heading") return this.heading(p, m, at, cause);
    if (m.place === "list") return m.opens ? this.item(p, m, at, cause, from) : this.inItem(p, m, at, cause);
    if (m.chars >= 110 && m.chars > p.usual * 2) return this.lump(p, m, at, cause);
    if (quiet > 2.2) return this.pickUp(p, at, cause);
    this.prose(p, m, at, cause);
  }

  /** Is this the low hand's? The wait before it says so; a count, if the text comes evenly. */
  private down(p: Player, m: Moment, at: number): boolean {
    const wait = (at - p.last) / p.swing;
    const n = p.since + 1;
    const want = p.groups[p.group % p.groups.length]!;
    return m.begins || n >= 4 || (n >= want && wait > 0.7) || (n >= 2 && wait > 1.3) || wait > 1.75;
  }

  private prose(p: Player, m: Moment, at: number, cause: number): void {
    const lands = over(m.stop) || over(m.ended);
    const asks = m.stop === "question";
    const slow = this.gap(p, m.total);
    const age = at - this.turned;
    const blurts = asks && !p.asking;
    if (m.asking && !p.asking) {
      p.high = Math.min(p.at, this.centre(p) + 1) - 4;
      p.rests = 0;
    }
    p.asking = m.asking;
    if (asks) return this.wonder(p, at, cause, blurts);
    // A sentence of four words isn't a phrase. It takes a few to make one.
    const closes = m.opens || over(m.ended) || (over(m.stop) && p.closes);
    if (lands && (closes || (at - p.began > 1.7 + slow && p.strokes >= 5))) return this.land(p, m, at, cause, slow, closes);
    if (p.fresh || p.now.length === 0) this.phrase(p, at);

    const down = this.down(p, m, at);
    const heavy = m.chars > p.usual * 1.4;
    const lift = this.swell(m);
    const wait = Math.max(-0.08, Math.min(0.09, ((at - p.last) / p.swing - 1) * 0.1));
    let keep: number | null = null;
    // Between full stops the field only moves if it has sat a good while.
    const thin = 1 + 0.6 * (1 - p.scene.near) + 1.2 * p.scene.tired;
    const sat = age - (m.asking ? 0.9 : m.stop === "clause" || m.begins ? 2.6 : 4) * thin - slow * 6;
    // And not in the middle of what the tune is saying, if that's nearly over.
    if (down && sat > (p.next === 0 || m.asking ? 0 : 1.2)) {
      const name = m.asking ? (this.field === FIELDS.V || this.field === FIELDS["V+"] ? "vi" : "V") : this.onward(m.grain);
      keep = this.move(name, at, p.stand);
    }
    let t = at;
    let sang = false;
    if (m.asking ? at - p.sung > 0.14 : this.sings(p, down, at)) {
      const to = m.asking ? this.climb(p) : this.sing(p);
      if (to !== null) {
        this.tune(p, at, cause, to, (down ? 0.6 : 0.46) + lift + wait + (heavy ? 0.03 : 0));
        sang = true;
      }
    }
    if (keep !== null) {
      t = this.floor(p, at + (sang ? 0.008 : 0), cause, 0.46 + lift, keep);
      t = this.strum(p, t + 0.035, cause, slow > 0.3 ? [2] : sang ? [1, 2] : [1, 2, 3], 0.3 + lift, 0.034);
      p.step = 1;
    } else if (down) {
      const n = this.tenor[p.steps[p.step++ % p.steps.length]!] ?? this.tenor[0] ?? this.bass + 12;
      this.note(p, at, cause, n, 0.42 + lift + wait, "inner", MARIMBA);
      // Nobody singing, or a lot of words at once: a vibraphone bar under it.
      if ((!sang || heavy) && this.crowd(at) < 5) this.note(p, at + 0.012 + 0.01 * p.r(), cause, this.bar(p), 0.27 + lift, "inner", VIBES);
    } else if (!sang) {
      this.note(p, at, cause, this.bar(p), 0.25 + lift * 0.8 + wait * 0.6, "inner", VIBES);
      if (m.grain > 0.87 && at - p.spark > 5 && p.scene.near > 0.6 && !m.asking) this.sparkle(p, at + 0.02, cause);
    }
    // A handful of words is more than one tap: the other hand answers, once.
    if (keep === null && m.words >= 5 && m.grain > 0.4 + slow * 0.8 && p.scene.near > 0.6 && p.scene.tired < 0.6 && this.crowd(at) < 4 && p.swing > 0.2) {
      t = at + Math.max(0.09, Math.min(0.17, p.swing * 0.42));
      this.note(p, t, cause, this.bar(p), 0.18 + lift * 0.8, "inner", VIBES);
    }
    if (down) {
      p.since = 0;
      p.group += 1;
    } else p.since += 1;
    this.onset(p, at, t);
    // A comma breathes. So does a full stop too soon to land.
    if (lands) p.breath = slow * 1.5;
    else if (m.stop === "clause") p.breath = slow * 1.2;
  }

  private bar(p: Player): number {
    return this.hand[p.round[p.turn++ % p.round.length]!] ?? this.hand[0] ?? 64;
  }

  /** The low bar, and with it the pedal. */
  private floor(p: Player, at: number, cause: number, vel: number, keep: number, over = 0.8): number {
    this.note(p, at, cause, this.bass, vel, "bass", MARIMBA, { lift: over, keep });
    return at;
  }

  private strum(p: Player, at: number, cause: number, which: readonly number[], vel: number, gap: number, air = 5.5): number {
    let t = at;
    which.forEach((i, k) => {
      const n = this.hand[i];
      if (n === undefined) return;
      if (k) t += gap * (0.8 + 0.4 * p.r());
      this.note(p, t, cause, n, vel + 0.015 * k + 0.03 * p.r(), "inner", VIBES, { air });
    });
    return t;
  }

  private tune(p: Player, at: number, cause: number, to: number, vel: number, role: Role = "lead", hold = Infinity): void {
    const midi = this.key.midi(to, this.field);
    // Two tines a half step apart buzz against each other for as long as both ring.
    const hint = Math.abs(midi - p.tine) === 1 ? { off: p.tine } : undefined;
    this.note(p, at, cause, midi, Math.min(0.66, vel + Math.min(0, to - this.centre(p)) * 0.006), role, KALIMBA, hint, hold);
    p.tine = midi;
    p.at = to;
    p.high = to;
    p.sung = at;
  }

  private sparkle(p: Player, at: number, cause: number): void {
    const s = settle(this.field, this.key.step(87));
    if (this.key.midi(s, this.field) > 92) return;
    this.note(p, at, cause, this.key.midi(s, this.field), 0.2, "color", KALIMBA);
    p.spark = at;
  }

  /** A full stop: the tune stands still, the field moves under it, the pedal clears. */
  private land(p: Player, m: Moment, at: number, cause: number, slow: number, closes: boolean): void {
    // First sentence of a pair looks up, second looks down.
    const lean = closes ? -1 : p.sentences % 2 ? -1 : 1;
    // Patterns want something still to go round over: a field gets its time.
    const name = at - this.turned > (closes ? 0.9 : 2 + 5 * slow) ? this.onward(m.grain) : null;
    const next = name ? FIELDS[name] : this.field;
    let to = settle(next, p.at + lean, lean * 0.6);
    while (this.key.midi(to, next) > 84) to = settle(next, to - 3, -1);
    while (this.key.midi(to, next) < 65) to = settle(next, to + 3, 1);
    const lift = this.swell(m) * 0.5;
    const keep = name ? this.move(name, at, to) : null;
    this.trace?.(at, closes ? "closes" : "lands");
    this.tune(p, at, cause, to, 0.52 + lift);
    let t = at;
    if (keep !== null) {
      this.floor(p, at + 0.01, cause, 0.48 + lift, keep);
      t = this.strum(p, at + 0.045, cause, this.crowd(at) > 5 || slow > 0.3 ? [1, 3] : [0, 2, 3], 0.31 + lift, 0.038);
    } else {
      this.note(p, at + 0.01, cause, this.tenor[0] ?? this.bass + 12, 0.4 + lift, "inner", MARIMBA);
      t = this.strum(p, at + 0.03, cause, slow > 0.3 ? [2] : [1, 2], 0.27, 0.03);
    }
    p.since = 0;
    this.onset(p, at, t);
    p.breath = Math.min(0.8, 0.1 + slow * (closes ? 1.5 : 1.1));
    if (closes) p.fresh = true;
    this.phrase(p, at);
    // More often than not somebody else goes first.
    if (p.r() < 0.65) p.rests = 1;
  }

  /** The question mark. Up, onto something that leans, and left there. */
  private wonder(p: Player, at: number, cause: number, blurts: boolean): void {
    const keep = this.field === FIELDS["V+"] ? null : this.move("V+", at, p.high + 1);
    this.trace?.(at, "asks");
    let t = at;
    if (blurts) {
      // The whole question in one piece: it still has to go up from somewhere.
      this.tune(p, at, cause, this.climb(p) ?? this.above(p.high), 0.46);
      t = at + 0.12;
    }
    this.tune(p, t, cause, this.climb(p, 81) ?? this.above(p.high), 0.53);
    if (keep !== null) this.floor(p, at + 0.01, cause, 0.42, keep);
    t = Math.max(t, this.strum(p, at + 0.045, cause, [0, 2, 3], 0.28, 0.045));
    p.since = 0;
    p.asking = false;
    p.next = p.now.length ? 1 : 0;
    this.onset(p, at, t);
    p.breath = 0.35;
  }

  /** The lid: a low bar, the vibraphone opening upwards, the first note of the tune on top. */
  private open(p: Player, m: Moment, at: number, cause: number, thought: boolean): void {
    if (!this.leads(p)) return this.beside(p, m, at, cause);
    if (m.heads) p.fresh = true;
    p.asking = false;
    if (m.place === "code" || m.place === "table") {
      this.move("I/3", at, this.centre(p));
      return m.place === "code" ? this.code(p, m, at, cause, "") : this.table(p, m, at, cause, "");
    }
    this.way = 0;
    const keep = this.move(this.walk[0]!, at, this.centre(p));
    p.at = this.centre(p);
    this.phrase(p, at);
    p.at = p.stand;
    this.trace?.(at, "opens");
    this.floor(p, at, cause, thought ? 0.5 : 0.46, keep, thought ? 1.3 : 0.8);
    const t = this.strum(p, at + 0.05, cause, [0, 1, 3], 0.32, 0.05);
    this.tune(p, t + 0.06, cause, this.sing(p), 0.55);
    p.since = 0;
    p.spark = at;
    this.onset(p, at, t + 0.07);
    p.breath = 0.2;
    if (m.place === "heading") p.fresh = true;
    if (m.place === "list") this.street(p, 1);
  }

  /** A great deal at once: both arms, low bars, everything ringing. */
  private lump(p: Player, m: Moment, at: number, cause: number): void {
    const size = Math.min(1, Math.log2(m.chars / 110) / 4);
    const asks = m.stop === "question";
    const name = asks ? "V+" : this.onward(m.grain);
    const lean = asks ? 1 : p.at > this.centre(p) ? -1 : 1;
    let to = settle(FIELDS[name], p.at + 2 * lean, lean);
    if (this.key.midi(to, FIELDS[name]) > 85) to -= 7;
    if (this.key.midi(to, FIELDS[name]) < 66) to += 7;
    const keep = this.move(name, at, to);
    this.trace?.(at, `lump ${m.chars}`);
    const v = 0.5 + 0.14 * size;
    this.floor(p, at, cause, v, keep, 0.6);
    const near = p.scene.near > 0.35;
    if (near) this.note(p, at + 0.012, cause, this.bass + 12 <= 60 ? this.bass + 12 : this.bass - 12 >= 38 ? this.bass - 12 : this.bass + 7, v - 0.1, "bass", MARIMBA);
    const t = this.strum(p, at + 0.05, cause, near ? [0, 1, 2, 3] : [0, 2], v - 0.12, 0.05);
    this.tune(p, t + 0.055, cause, to, v + 0.04);
    p.since = 0;
    p.fresh = p.fresh || m.opens;
    if (over(m.stop) || p.fresh) this.phrase(p, at);
    this.onset(p, at, t + 0.06);
    p.breath = 0.4 + 0.3 * size;
  }

  /** Stuck, and now it isn't: the same place, a breath, on. */
  private pickUp(p: Player, at: number, cause: number): void {
    this.trace?.(at, "picks up");
    if (p.fresh) this.phrase(p, at);
    this.turned = at;
    this.floor(p, at, cause, 0.4, mask(this.key, this.field), 1.2);
    const t = this.strum(p, at + 0.05, cause, [1, 2], 0.28, 0.05);
    this.tune(p, t + 0.05, cause, this.fit(p.at, true, 1), 0.48);
    p.since = 0;
    this.onset(p, at, t + 0.06);
  }

  /** A new place. The vibraphone says it alone, in long notes, from somewhere else. */
  private heading(p: Player, m: Moment, at: number, cause: number): void {
    if (m.opens) {
      this.moveHouse(p, at);
      const name = this.walk[0]!;
      const to = settle(FIELDS[name], this.key.step(74), 0.5);
      const keep = this.move(name, at, to);
      this.floor(p, at, cause, 0.5, keep, 0.7);
      const t = this.strum(p, at + 0.05, cause, [0, 1, 2], 0.36, 0.055);
      this.note(p, t + 0.06, cause, this.key.midi(to, this.field), 0.54, "lead", VIBES);
      p.at = to;
      p.sung = t + 0.06;
      this.onset(p, at, t + 0.07);
      p.breath = 0.3;
    } else {
      let to = settle(this.field, p.at + (m.grain > 0.42 ? 2 : -2), m.grain > 0.42 ? 0.5 : -0.5);
      if (to === p.at) to = settle(this.field, p.at + 3, 1);
      if (this.key.midi(to, this.field) > 81) to = settle(this.field, to - 4, -1);
      this.note(p, at, cause, this.key.midi(to, this.field), 0.47, "lead", VIBES);
      this.note(p, at + 0.02, cause, this.tenor[p.step++ % Math.max(1, this.tenor.length)] ?? 57, 0.3, "inner", MARIMBA);
      p.at = to;
      p.sung = at;
      this.onset(p, at);
    }
    p.fresh = true;
    p.since = 0;
  }

  // ---------------------------------------------------------------- lists, tables, code

  private street(p: Player, item: number): void {
    p.item = item;
    p.figure = Math.floor(p.r() * 3);
    p.street = pick(p.r, STREETS);
    // Mi's door to do's is six steps, and the top has to fit them all.
    p.top = 2 + p.street.over;
    while (this.key.midi(p.top) < 65) p.top += 7;
    if (this.key.midi(p.top + 5) > 86) p.top -= 7;
  }

  /** One small figure an item: low, middle, top. Next item, next door. */
  private item(p: Player, m: Moment, at: number, cause: number, from: string): void {
    if (from !== "list" || m.ordinal === 1) this.street(p, 0);
    p.fresh = false;
    if (m.level > 1) {
      // Inside an item: the figure again, small, without the floor.
      const to = this.fit(p.at + 2, true, 1);
      this.note(p, at, cause, this.bar(p), 0.3, "inner", VIBES);
      this.tune(p, at + 0.075, cause, this.key.midi(to, this.field) > 86 ? this.fit(to - 5, true, -1) : to, 0.42);
      this.onset(p, at, at + 0.09);
      return;
    }
    const n = p.item++;
    // Up the street and back down it.
    const { doors } = p.street;
    const lap = doors.length * 2 - 2;
    const door = n % lap < doors.length ? n % lap : lap - (n % lap);
    const to = p.top + door;
    // The low bar takes the same stairs.
    const name = doors[door]!;
    // Several items in one go: just the outline, or it's a scramble.
    const quick = at - this.turned < 0.4;
    const keep = this.move(name, at, to, this.key.midi(2 + door - (this.key.do > 61 ? 14 : 7), FIELDS[name]));
    p.sentences = 0;
    const v = 0.5 + 0.025 * Math.min(2, n) - Math.min(0.08, Math.max(0, n - 4) * 0.012);
    this.trace?.(at, `item ${n + 1}`);
    this.floor(p, at, cause, v - 0.02, keep, 0.5);
    const beat = at - p.last < 0.22 ? 0.07 : 0.105;
    const mid = this.hand.filter((h) => h < this.key.midi(to, this.field) - 2);
    const inner = [mid[1] ?? mid[0], mid[mid.length - 1]];
    let t = at;
    if (quick) t += 0.05;
    else if (p.figure === 0) {
      t += beat;
      if (inner[0]) this.note(p, t, cause, inner[0], v - 0.17, "inner", VIBES);
      t += beat * 0.8;
    } else if (p.figure === 1) {
      t += beat * 0.7;
      if (inner[0]) this.note(p, t, cause, inner[0], v - 0.17, "inner", VIBES);
      t += beat * 0.7;
      if (inner[1] && inner[1] !== inner[0]) this.note(p, t, cause, inner[1], v - 0.18, "inner", VIBES);
      t += beat * 0.9;
    } else t += beat * 1.5;
    this.tune(p, t, cause, to, v + 0.03);
    if (!quick && p.figure === 2 && inner[1]) {
      t += beat * 0.8;
      this.note(p, t, cause, inner[1], v - 0.2, "inner", VIBES);
    }
    p.since = 0;
    this.onset(p, at, t + 0.02);
    p.breath = 0.16;
  }

  /** The rest of an item, said lightly, so the figures stay the thing you follow. */
  private inItem(p: Player, m: Moment, at: number, cause: number): void {
    const down = this.down(p, m, at);
    const lift = this.swell(m);
    if (over(m.stop) && at - p.sung > 0.3) {
      const to = m.stop === "question" ? this.above(p.at) : this.fit(p.at + [-2, 1, -3, -1][p.sentences++ % 4]!, true, -1);
      const mark = p.at;
      this.tune(p, at, cause, to, 0.42);
      if (m.stop !== "question") p.at = mark;
      this.note(p, at + 0.012, cause, this.tenor[0] ?? 55, 0.33, "inner", MARIMBA);
      p.breath = 0.24;
      p.since = 0;
      this.onset(p, at);
      p.breath = 0.24;
      return;
    }
    if (down) this.note(p, at, cause, this.tenor[p.steps[p.step++ % p.steps.length]!] ?? this.tenor[0] ?? 55, 0.37 + lift, "inner", MARIMBA);
    else this.note(p, at, cause, this.bar(p), 0.27 + lift, "inner", VIBES);
    p.since = down ? 0 : p.since + 1;
    if (down) p.group += 1;
    this.onset(p, at);
  }

  /** A mallet drawn across the bars, up for one row and back for the next. */
  private table(p: Player, m: Moment, at: number, cause: number, from: string): void {
    if (from !== "table") {
      p.row = 0;
      p.rows = pick(p.r, ROWS);
      p.at = this.centre(p) + 1;
    }
    p.fresh = true;
    if (!m.opens) {
      this.note(p, at, cause, this.bar(p), 0.3, "inner", VIBES);
      this.onset(p, at);
      return;
    }
    const name = p.rows[p.row % p.rows.length]!;
    const to = settle(FIELDS[name], p.at - (p.row ? 1 : 0), -0.3);
    const keep = this.move(name, at, to);
    const top = this.key.midi(to, this.field);
    const bars = [this.tenor[0] ?? this.bass, ...this.hand.filter((h) => h < top)];
    const down = p.row % 2 === 1;
    let t = at;
    if (down) this.tune(p, at, cause, to, 0.46);
    (down ? bars.reverse() : bars).forEach((n, i) => {
      if (down || i) t += 0.03 + 0.008 * p.r();
      this.note(p, t, cause, n, 0.33 + 0.015 * i, "inner", n < 57 ? MARIMBA : VIBES, i === 0 ? { lift: 0.5, keep } : undefined);
    });
    if (!down) this.tune(p, (t += 0.035), cause, to, 0.48);
    p.row += 1;
    this.onset(p, at, t + 0.02);
    p.breath = 0.3;
  }

  /** The marimba alone, mallet left on the bar. A line a note, an indent a step. */
  private code(p: Player, m: Moment, at: number, cause: number, from: string): void {
    const enters = from !== "code";
    if (enters) {
      p.line = p.since = p.group = 0;
      p.groups = pick(p.r, GROUPS);
    }
    const whole = m.lines > 0 || m.begins;
    if (enters || (whole && p.line % 9 >= 7 && at - this.turned > 2.4)) {
      const name: Name = enters ? "I/5" : this.field === FIELDS.IV ? "vi" : this.field === FIELDS.vi ? "I/3" : this.field === FIELDS["I/3"] ? "ii" : "IV";
      const keep = this.move(name, at, 9);
      this.note(p, at + 0.012, cause, this.bass, 0.36, "bass", MARIMBA, { lift: 0.5, keep: enters ? 0 : keep }, 0.4);
    }
    p.line += Math.max(1, m.lines);
    const deep = Math.min(LADDER.length - 1, m.indent);
    const n = this.key.midi(LADDER[deep]!) + (this.key.do < 58 ? 12 : 0);
    // Threes and twos again, a line at a time.
    const down = whole && (p.since + 1 >= p.groups[p.group % p.groups.length]! || deep < p.indent);
    this.note(p, at, cause, n, whole ? (down ? 0.43 : 0.35) : 0.23, whole ? "lead" : "inner", MARIMBA, undefined, whole ? 0.11 : 0.06);
    // Back out of a block: the bar below it too, like closing a drawer.
    if (whole && deep < p.indent) this.note(p, at + 0.014, cause, this.key.midi(LADDER[deep]! - 3 + (deep > 1 ? 1 : 0)) + (this.key.do < 58 ? 12 : 0), 0.32, "inner", MARIMBA, undefined, 0.16);
    if (whole) {
      p.since = down ? 0 : p.since + 1;
      if (down) p.group += 1;
      p.indent = deep;
    }
    p.at = this.key.step(n);
    p.fresh = true;
    this.onset(p, at);
  }

  /** Under a blanket: low marimba, a hum, nowhere to be. */
  private think(p: Player, m: Moment, at: number, cause: number): void {
    const k = p.muse++;
    if (!this.leads(p) || this.company(p)) {
      this.note(p, at, cause, (this.tenor[k % Math.max(1, this.tenor.length)] ?? 55) - (k % 2 ? 0 : 12), 0.24, "inner", MARIMBA, { veil: 1 });
      this.onset(p, at);
      return;
    }
    let keep: number | null = null;
    if (k % 5 === 0) keep = this.move((["IV", "vi", "ii", "I/5"] as const)[((k / 5) | 0) % 4]!, at, 7);
    if (m.place === "tool") {
      this.note(p, at, cause, this.tenor[k % Math.max(1, this.tenor.length)] ?? 55, 0.3, "inner", MARIMBA, { veil: 0.6 }, 0.08);
    } else if (keep !== null) {
      this.note(p, at, cause, this.bass, 0.36 + 0.04 * m.grain, "bass", MARIMBA, { veil: 1, lift: 1.8, keep });
      const hum = this.hand[0];
      if (hum !== undefined && hum < 64) this.note(p, at + 0.05, cause, hum, 0.16, "inner", VIBES, { veil: 1 });
    } else {
      const n = this.tenor[(k + Math.floor(m.grain * 2)) % Math.max(1, this.tenor.length)] ?? 53;
      this.note(p, at, cause, n > 58 ? n - 12 : n, 0.28 + 0.06 * m.grain, "inner", MARIMBA, { veil: 1 });
    }
    this.onset(p, at);
  }

  /** Someone else has the tune. Marimba in the middle, or vibraphone up top: small things, in the gaps. */
  private beside(p: Player, m: Moment, at: number, cause: number): void {
    const c = this.centre(p);
    const low = p.scene.seat % 2 === 1;
    if (this.hand.length === 0) this.move("I/3", at, c);
    const strong = m.opens || over(m.stop);
    // Its own small round, on what everyone's holding, and never the same note twice.
    const mid = low ? c - 9 : c;
    const round: number[] = [];
    for (let s = mid - 4; s <= mid + 4; s++) if (this.field.tones.includes(mod7(s)) && s !== p.at) round.push(s);
    let to = round[p.round[p.turn++ % p.round.length]! % round.length]!;
    if (strong) {
      // A full stop goes to the next one down, a question up, and round again from the other end.
      const up = m.stop === "question";
      const way = round.filter((s) => (up ? s > p.at : s < p.at));
      to = up ? (way[0] ?? round[0]!) : (way[way.length - 1] ?? round[round.length - 1]!);
    }
    this.note(p, at, cause, this.key.midi(to, this.field), strong ? 0.42 : 0.28, strong ? "lead" : "inner", low ? MARIMBA : VIBES);
    p.at = to;
    this.onset(p, at);
    p.breath = strong ? 0.4 : 0;
    p.fresh = true;
  }

  // ---------------------------------------------------------------- the end

  private finish(p: Player, e: End): void {
    const { at } = e;
    p.heard = at;
    p.held = null;
    p.due = Infinity;
    p.ended = true;
    this.later = this.later.filter((g) => g.stream !== p.id || g.type !== "note" || g.role === "lead" || e.how === "done");
    if (e.how !== "done" || !p.begun) {
      this.later = this.later.filter((g) => g.stream !== p.id);
      this.let(p, at, e.how === "stopped" ? 0.12 : 1.2, at);
      return;
    }
    const carry = 0.1 * (1 - p.scene.near);
    if (this.company(p)) this.nod(p, e, carry);
    else if (e.asked) this.doorstep(p, at, carry);
    else this.homeward(p, at, carry);
  }

  /** Two light steps and there it is: low do, for the first time. */
  private homeward(p: Player, at: number, carry: number): void {
    const { key } = this;
    // Do or mi, whichever is nearer below.
    let to = p.at - 1;
    while (mod7(to) !== 0 && mod7(to) !== 2) to -= 1;
    while (key.midi(to) < 66 || (mod7(to) !== 0 && mod7(to) !== 2)) to += 1;
    if (key.midi(to) > 82) to -= 7;
    // The way there: from the note above, or over the top, or up from under.
    const ways: readonly (readonly number[])[] = [[1], [2, 1], [-1, 1], [1, -2], [4, 1], [3, 1], [-3, 1]];
    const way = pick(p.r, ways).filter((s) => key.midi(to + s) <= 86 && key.midi(to + s) >= 64);
    if (way.length === 0) way.push(1);
    const keep = this.move("V", at, to + 1);
    const v = 0.46 + carry;
    this.floor(p, at, at, v - 0.04, keep, 0.4);
    const t = at + (way.length - 1) * 0.13 + (way.length > 1 ? 0.16 : 0.24);
    const home = mask(key, FIELDS.I);
    way.forEach((s, i) => {
      // What isn't in the last chord is gone when it comes.
      const stays = (home >> mod12(key.midi(to + s, this.field))) & 1;
      this.tune(p, at + i * 0.13, at, to + s, v + 0.02, "lead", stays ? Infinity : t - at - i * 0.13);
    });
    this.note(p, at + 0.02, at, this.hand[1]!, v - 0.18, "inner", VIBES);
    this.trace?.(t, "home");
    const low = key.do - (key.do > 61 ? 24 : 12);
    this.field = FIELDS.I;
    this.hand = hold(key, FIELDS.I, this.hand, 57, Math.max(68, Math.min(76, key.midi(to) - 2)));
    this.note(p, t, at, low, v + 0.06, "bass", MARIMBA, { lift: 0.7, keep: home });
    this.strum(p, t + 0.04, at, [0, 1, 2, 3], v - 0.1, 0.045, 0);
    this.tune(p, t + 0.012, at, to, v + 0.08);
    // The vibraphone says the last note too, an octave down, and keeps it.
    this.bass = low + 12;
    this.let(p, t + 3.8, 2.4, at);
  }

  /** Up two steps to a door, and a knock. */
  private doorstep(p: Player, at: number, carry: number): void {
    const v = 0.46 + carry;
    const keep = this.move("V+", at, p.at + 1);
    // From too high up there's no going higher: start again further down.
    const a = this.above(this.key.midi(p.at, this.field) > 81 ? p.at - 6 : p.at);
    const b = this.above(a + 1);
    this.trace?.(at, "doorstep");
    this.floor(p, at, at, v - 0.04, keep, 0.8);
    this.tune(p, at + 0.01, at, a, v);
    this.strum(p, at + 0.06, at, [0, 1, 3], v - 0.14, 0.05, 0);
    this.tune(p, at + 0.2, at, b, v + 0.08);
    this.tune(p, at + 0.44, at, b, v - 0.08);
    this.let(p, at + 5.5, 2.6, at);
  }

  /** Done, while others are still going: a small word from its own chair. */
  private nod(p: Player, e: End, carry: number): void {
    const low = p.scene.seat % 2 === 1;
    const who = low ? MARIMBA : VIBES;
    const mid = this.centre(p) - (low ? 9 : 0);
    const to = settle(this.field, mid, e.asked ? 1 : -1);
    const from = settle(this.field, to + (e.asked ? -2 : 2), e.asked ? -1 : 1);
    this.note(p, e.at, e.at, this.key.midi(from, this.field), 0.4 + carry, "lead", who);
    this.note(p, e.at + 0.17, e.at, this.key.midi(to, this.field), 0.47 + carry, "lead", who);
    this.let(p, e.at + 3, 2, e.at);
  }

  // ---------------------------------------------------------------- output

  /** Louder into the middle of a sentence, softer out of it. */
  private swell(m: Moment): number {
    return 0.1 * Math.sin(Math.PI * Math.min(1, (m.sofar + m.chars * 0.5) / 180)) - 0.045;
  }

  private note(
    p: Player, at: number, cause: number, midi: number, vel: number, role: Role, who: number,
    hint?: Record<string, number>, hold = Infinity,
  ): void {
    const { near, tired, seat, voices } = p.scene;
    if (at - this.struck[(this.stroked + 9) % 10]! > 0.045) {
      this.struck[this.stroked] = at;
      this.stroked = (this.stroked + 1) % 10;
    }
    const chair = [0, 0.34, -0.34][seat % 3]!;
    // Marimba a little left, kalimba a little right, the vibraphone laid out between.
    const side = (voices > 1 ? 0.5 : 1) * (who === MARIMBA ? (midi < 50 ? -0.06 : -0.24) : who === KALIMBA ? 0.24 + (midi - 75) * 0.008 : (midi - 65) * 0.032);
    const v = vel * (0.9 + 0.1 * near) * (1 - 0.13 * tired) + 0.02 * wobble(p.r);
    const note: Note = {
      type: "note", stream: p.id, at, midi, vel: Math.max(0.06, Math.min(0.95, v)), hold, role,
      pan: Math.max(-0.5, Math.min(0.5, side + chair)), near, cause, hint: { ...(who === VIBES && role === "inner" ? { air: AIR } : null), ...hint, who },
    };
    this.later.push(note);
  }

  private let(p: Player, at: number, over: number, cause: number): void {
    const damp: Damp = { type: "damp", stream: p.id, at, over, cause };
    this.later.push(damp);
  }
}

/** For whoever is reading the score: what the notes are called. */
export const spell = (midi: number): string => `${["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"][mod12(midi)]}${Math.floor(Math.round(midi) / 12) - 1}`;
