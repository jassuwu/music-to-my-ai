import type { Composer, Damp, End, Gesture, Note, ReplyEvent, Role, Scene, Stroke } from "../../core/types";
import { join } from "../../music/gather";
import { pick, rng, wobble, type Rng } from "../../music/rng";
import {
  CHORDS, DUSK, ground, Key, mask, mod7, OPENINGS, settle, STAIRS, voice, WALKS, type Chord,
} from "./theory";
import { climb, older, tune, vary, type Line, type Tune } from "./tune";

/**
 * Someone good, playing softly, late, reading the reply over your shoulder.
 *
 * Most of what lands is an inner note of a broken chord. What matters sings on
 * top, and it's one small tune a reply (tune.ts): said in the first sentence or
 * two, answered, and brought back in the same place over other chords. Under
 * both, a bass that moves when the harmony does.
 *
 * Nobody knows how long the sentence is. So a phrase is four notes that have to
 * be said, then steps that circle the note it wants, slower each time, and when
 * the comma or the full stop comes it's one step from home. The chord is chosen
 * then, to suit the note, and not the other way round.
 *
 * Harmony turns at the ends of sentences and clauses, when it has been long
 * enough, and never onto a plain tonic: that one is kept for the end of the
 * reply. So while it hangs, it isn't finished.
 */

/** The least time between onsets when something matters. */
const TIGHT = 0.115;
/** Text landing this close to a note was that note. */
const SAME = 0.045;
/** A full stop holds this long to see if a new paragraph comes with it. Longer than a tick. */
const PAUSE = 0.014;
/** Nothing that has to be said waits longer than this for the hands to be free. */
const LATE = 0.105;
/** Onsets allowed in any one second. */
const BUSY = 6;
/** Notes due this soon are handed over early, to land exactly on time. */
const AHEAD = 0.011;

const PATTERNS = [
  [0, 2, 1, 3, 2, 1],
  [0, 1, 2, 3, 1, 2],
  [0, 2, 3, 1, 2, 3],
  [1, 0, 2, 1, 3, 2],
  [0, 3, 1, 2, 3, 2],
] as const;

/**
 * Said, said again with another end to it, answered, and brought back; climbed
 * with, brought back. Most replies are over by the third, so the second already
 * has to be the tune again.
 */
const FORM = ["ask", "ask", "answer", "ask", "climb", "ask", "answer", "ask"] as const;
type Kind = (typeof FORM)[number];
/** Where a phrase would like to stop: a question somewhere open, an answer lower down. */
const GOALS: Record<Kind, readonly number[]> = { ask: [1, 4, 6], answer: [2, 0, 5], climb: [4, 1, 5] };
/** What a list item says after its first note, in steps from it. All of it in the chord. */
const FIGURES = [[2, 0], [-2, 0], [2, -2]] as const;

/** One stream's chair: what its hands are doing. */
class Player {
  scene: Scene;
  begun = false;
  over = false;
  /** Text waiting for its note, and when that note may come. */
  held: Stroke | null = null;
  due = Infinity;
  cause = 0;
  lastOnset = -9;
  heard = -9;
  /** End of the gesture being played. */
  busy = -9;
  breath = 0;
  /** The full stop about to be played is the last of its paragraph. */
  closes = false;
  readonly onsets = new Float64Array(BUSY).fill(-9);
  beat = 0;
  place: Stroke["place"] | "" = "";
  /** Running idea of how big a piece of text usually is. */
  usual = 24;
  /** And of how long there is between pieces. */
  pace = 0.15;
  // The tune: where it is, and when it last spoke.
  step = 9;
  lead = -9;
  /** This phrase: its notes, how long each lasts, how many are out, and when it began. */
  line: readonly number[] = [];
  beats: readonly number[] = [];
  said = 0;
  since = -9;
  kind: Kind = "ask";
  form = 0;
  asks = 0;
  varied = 0;
  /** Placed on the keys. Only once it's about to be played, when the chord is known. */
  placed = false;
  /** Seconds the left hand has to itself before the next phrase. */
  air = 0;
  /** What it circles once the line is spent and the sentence isn't. */
  goal = 9;
  /** Usual time between its notes, all of them. */
  swing = 0.28;
  paragraph = 0;
  fresh = true;
  /** The last paragraph ended before the phrase had got going, so it's still going. */
  paused = false;
  /** Something other than prose came between: the tune comes back from the top. */
  away = true;
  asking = false;
  /** Has sung a note of the question already, so the next one is higher. */
  climbs = false;
  /** Just started to read like a question; the harmony hasn't answered yet. */
  leans = false;
  // The inner hand.
  pattern: readonly number[] = PATTERNS[0];
  turn = 0;
  sparkle = -9;
  /** The key the tune is on. */
  sung = 0;
  // Lists, code, tables, thinking.
  item = 0;
  stairs: "down" | "up" = "down";
  top = 9;
  figure: readonly number[] = FIGURES[0];
  /** How much of this item's figure is out. */
  told = 0;
  indent = 0;
  lines = 0;
  row = 0;
  muse = 0;

  constructor(readonly id: string, scene: Scene, readonly r: Rng) {
    this.scene = scene;
  }
}

export class FeltComposer implements Composer {
  private readonly players = new Map<string, Player>();
  private later: Gesture[] = [];
  private r: Rng;
  private count = 0;
  // The room everyone is playing in.
  private home = 0;
  private key = new Key(0);
  private conversation = NaN;
  private chord: Chord = CHORDS.I![0]!;
  private hand: number[] = [];
  /** The harmony has just moved, so the next inner note is the left hand's. */
  private low = false;
  private bass = 41;
  /** Seconds the pedal takes over this change of harmony. */
  private foot = 0.9;
  private turned = -9;
  private walk: readonly string[] = OPENINGS[0]!;
  private at = 0;
  private house = 0;
  private aways: number[] = [];
  private tune: Tune = tune(rng(1));
  private dusk = false;
  /** For the lab: what was decided and why. */
  trace: ((at: number, what: string) => void) | null = null;

  constructor(private readonly seed: number) {
    this.r = rng(seed);
  }

  hear(e: ReplyEvent, scene: Scene): Gesture[] {
    if (e.type === "begin") {
      this.begin(e.stream, e.seed, scene);
      return [];
    }
    let p = this.players.get(e.stream);
    if (!p) p = this.begin(e.stream, 1, scene);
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

  // ---------------------------------------------------------------- the clock

  /** A note that was owed and had to wait for the one before it. */
  private release(p: Player, now: number): void {
    if (!p.held || now < p.due) return;
    const s = p.held;
    const at = p.due;
    const cause = p.cause;
    p.held = null;
    p.due = Infinity;
    this.play(p, s, at, cause);
  }

  private handOver(now: number): Gesture[] {
    if (this.later.length === 0) return [];
    const out: Gesture[] = [];
    const keep: Gesture[] = [];
    for (const g of this.later) (g.at <= now + AHEAD ? out : keep).push(g);
    this.later = keep;
    return out.sort((a, b) => a.at - b.at);
  }

  /** How long an ordinary piece of text waits its turn. Grows as it goes on. */
  private gap(p: Player, total: number): number {
    const x = total / 150;
    const age = 0.135 + 0.13 * (1 - Math.exp(-x / 22)) + 0.42 * (1 - Math.exp(-x / 170));
    return age * (p.place === "list" ? 1.25 : 1) * (1 + 2.4 * (1 - p.scene.near)) * (1 + 2.2 * p.scene.tired) * (1 + 0.35 * (p.scene.voices - 1));
  }

  private stroke(p: Player, s: Stroke): void {
    const now = s.at;
    const quiet = now - p.heard;
    p.heard = now;
    p.usual += (Math.min(200, s.chars) - p.usual) * 0.08;
    p.pace += (Math.min(0.4, quiet) - p.pace) * 0.15;
    const asking = s.asking && (s.place === "prose" || s.place === "list" || s.place === "quote");
    if (asking && !p.asking) p.leans = true;
    if (!asking) p.climbs = false;
    p.asking = asking;

    // A full stop still owed its note when the next paragraph opens: it was the
    // end of one, and it's played as an end, not folded into what follows. So is
    // the colon before a list.
    if (p.held && s.opens && p.place === "prose" && (ends(p.held) || (p.held.stop === "clause" && p.held.past <= 2))) {
      const h = p.held;
      // If it had been let go to wait for the next words, these are they.
      const cause = p.due < Infinity ? p.cause : now;
      p.held = null;
      p.due = Infinity;
      p.closes = true;
      if (s.place !== "prose") this.upbeat(p, now, cause);
      else this.play(p, h, Math.max(now, Math.min(now + LATE, Math.max(p.lastOnset + 0.1, p.busy))), cause);
    }

    const m: Stroke = p.held ? { ...join(p.held, s), at: now } : s;
    const since = now - p.lastOnset;

    // A piece that ends one paragraph, or a title, and opens the next is one note, not two.
    if (p.begun && since < SAME && s.opens && s.place === "prose" && (p.place === "prose" || p.place === "heading") && s.chars < 120) {
      p.place = "prose";
      p.fresh = true;
      p.held = null;
      p.due = Infinity;
      return;
    }

    const matters = this.matters(p, m);
    // A question has somewhere to get to. It doesn't sit through the whole rest.
    const breath = p.breath * (p.asking ? 0.5 : 1);
    const must = matters && (m.opens || m.stop === "question" || m.chars >= 110);
    let need = must ? TIGHT : matters ? TIGHT * (1 + 1.6 * (1 - p.scene.near) + p.scene.tired) : Math.max(this.gap(p, s.total), breath);
    // The breath after a phrase belongs to the phrase, however fast the site is.
    if (matters) need = Math.max(need, breath * (m.opens || m.stop === "question" ? 0.45 : 0.85));
    if (m.place === "heading" && m.opens) need = Math.max(need, 0.2);
    if (m.place === "thinking") need = 0.95 + 0.5 * p.scene.tired + 0.45 * ((s.grain * 7) % 1) + 0.5 * (1 - p.scene.near);
    if (m.place === "tool") need = 0.55 + 0.4 * (1 - p.scene.near);
    if (m.place === "code") need = this.codeGap(p, m, s.total);
    // Ordinary words leave one place a second free for something that can't wait.
    let open = Math.max(p.lastOnset + need, p.busy, p.onsets[(p.beat + (must ? 0 : 1)) % BUSY]! + 1);
    if (must) open = Math.max(p.lastOnset + SAME, Math.min(open, now + LATE));
    // Whoever isn't leading listens first, and plays into the gaps.
    else if (p.scene.voices > 1 && this.crowd(now) > 0.5 && !this.leads(p)) open = Math.max(open, now + 0.1);
    if (now >= open || p.lastOnset < 0) {
      if ((m.stop === "sentence" || m.stop === "clause") && m.past <= 2 && m.place === "prose" && p.begun) {
        p.held = m;
        p.cause = now;
        p.due = now + PAUSE;
        return;
      }
      p.held = null;
      p.due = Infinity;
      this.play(p, m, now, now, quiet);
      return;
    }
    if (!p.held || p.due === Infinity) p.cause = now;
    p.held = m;
    // A note that would come late is worse than one that comes with the next
    // words, unless it says something only it can say. On a fast site the next
    // words are a frame away, so it always goes with those.
    const soon = p.due < Infinity || (open - now < 0.09 && p.pace > 0.06);
    p.due = matters && (must || soon) ? Math.min(p.due, open) : Infinity;
  }

  /**
   * How full the last second has been, 0 empty to 1 full. Rolled chords count
   * for what they are, so a busy stretch gets thinner chords and not a pile.
   */
  private crowd(at: number): number {
    let n = 0;
    for (const t of this.struck) if (at - t < 1 && t <= at + 0.6) n++;
    return n / this.struck.length;
  }
  private readonly struck = new Float64Array(7).fill(-9);
  private stroked = 0;

  /** Text pouring in leaves less time to roll a chord. */
  private brisk(p: Player): number {
    return Math.max(0.65, Math.min(1, p.pace / 0.12));
  }

  /** Worth its own note even if hands are full. */
  private matters(p: Player, m: Stroke): boolean {
    if (m.place === "thinking" || m.place === "tool") return false;
    if (m.place === "code") return m.lines > 0 || m.begins;
    if (m.place === "table") return m.opens;
    return m.opens || m.stop === "sentence" || m.stop === "question" || m.chars >= 110 ||
      (m.stop === "clause" && m.at - p.lead > 0.5) || (m.begins && m.at - p.lead > 0.35);
  }

  private onset(p: Player, at: number, length = 0): void {
    if (p.lastOnset > 0) p.swing += (Math.min(1.2, at - p.lastOnset) - p.swing) * 0.15;
    p.lastOnset = at;
    p.busy = at + length;
    p.onsets[p.beat] = at;
    p.beat = (p.beat + 1) % BUSY;
    p.breath = 0;
  }

  // ------------------------------------------------------------- the ensemble

  private begin(id: string, seed: number, scene: Scene): Player {
    const alone = ![...this.players.values()].some((q) => !q.over);
    this.count += 1;
    const r = rng((Math.imul(this.seed, 2654435761) ^ Math.imul(seed | 0, 40503) ^ Math.imul(this.count, 69621)) >>> 0);
    const p = new Player(id, scene, r);
    this.players.delete(id);
    this.players.set(id, p);
    if (alone) {
      for (const [k, q] of this.players) if (q.over) this.players.delete(k);
      this.r = r;
      this.dusk = scene.hour >= 20 || scene.hour < 6;
      if (seed !== this.conversation) {
        // Sharp keys in the morning, flat ones at night: brighter, then warmer.
        const bright = Math.cos(((scene.hour - 10) / 24) * 2 * Math.PI);
        const fifths = Math.round(bright * 2.2 - 1 + ((Math.imul(seed | 0, 48271) >>> 3) % 4) - 1.5);
        this.home = (((fifths * 7) % 12) + 12) % 12;
        this.conversation = seed;
      }
      this.key = new Key(this.home);
      this.house = 0;
      this.aways = [3, -4, 5, -3, 2].sort(() => r() - 0.5);
      this.tune = tune(r);
      this.walk = pick(r, OPENINGS);
      this.at = 0;
      this.turned = -9;
      this.trace?.(0, `key ${this.home} tune on ${this.tune.on}: ${this.tune.ask.steps.join(" ")} / ${this.tune.answer.steps.join(" ")} in ${this.tune.ask.beats.join(" ")}`);
    }
    p.pattern = pick(r, PATTERNS);
    return p;
  }

  /** The nearest stream leads; the rest play inside its harmony. */
  private leads(p: Player): boolean {
    let first = p;
    for (const q of this.players.values()) {
      if (q.over || !q.begun || p.heard - q.heard > 20) continue;
      if (q.scene.near > first.scene.near + 0.05 || (Math.abs(q.scene.near - first.scene.near) <= 0.05 && q.scene.seat < first.scene.seat)) first = q;
    }
    return first === p;
  }

  private others(p: Player): boolean {
    for (const q of this.players.values()) if (q !== p && !q.over && p.heard - q.heard < 20) return true;
    return false;
  }

  /** Where the middle of this chair's tune sits, in steps. */
  private centre(p: Player): number {
    const seat = p.scene.seat % 3;
    const lift = Math.min(2, p.paragraph * 0.5) * (this.house % 2 ? 1 : 0.6);
    const low = p.place === "quote" ? -5 : 0;
    return this.key.step(72 + [0, 8, -8][seat]!) + Math.round(lift + low);
  }

  // ---------------------------------------------------------------- harmony

  private turnTo(name: string, at: number, tune: number, colour = this.r(), ahead: readonly number[] = []): number {
    const kinds = CHORDS[name]!;
    const prev = this.chord;
    let chord = kinds[Math.floor(colour * kinds.length) % kinds.length]!;
    // The colour that doesn't grate on the note being sung.
    const sour = (k: Chord): number => grates(this.key, k, tune) + ahead.reduce((v, s) => v + (rubs(this.key, k, s) ? 1.2 : 0), 0);
    for (const k of kinds) if (sour(k) < sour(chord)) chord = k;
    this.chord = chord;
    const was = this.bass;
    this.bass = ground(this.key, chord, this.bass);
    // Two low strings next to each other are mud, so the foot is quicker about those.
    this.foot = Math.abs(this.bass - was) < 3 && this.bass !== was ? 0.6 : 0.9;
    // The hand stays under the lowest note the tune is about to want.
    const high = Math.min(69, this.key.midi(Math.max(tune - 3, Math.min(tune, ...ahead)), chord) - 3);
    this.hand = voice(this.key, chord, this.hand, {
      bass: this.bass, tune: this.key.midi(tune, chord), low: Math.max(48, Math.min(52, high - 14)), high, count: 4, ahead: ahead.map((s) => this.key.midi(s, chord)),
    });
    this.low = true;
    this.turned = at;
    this.trace?.(at, `${prev.name} > ${chord.name}`);
    return mask(this.key, chord);
  }

  /** On the plain tonic with its root in the bass, where the reply will end. */
  private settled(): boolean {
    return root(this.chord) === "I" && this.chord.bass === 0;
  }

  /** The next chord of the walk. At a full stop, never the plain tonic. */
  private next(landing: boolean, grain = 0): string {
    const [name, skip] = this.coming(grain)[0]!;
    this.at += skip;
    return landing && name === "I" ? "I/3" : name;
  }

  /** What the walk could go to from here, nearest first, and how far along each is. */
  private coming(grain = 0): [string, number][] {
    const out: [string, number][] = [];
    const look = (): void => {
      for (let k = 1; k < 5 && out.length < 3 && this.at + k < this.walk.length; k++) {
        const name = this.walk[this.at + k]!;
        // A change onto the chord that's already down is no change.
        if (root(CHORDS[name]![0]!) !== root(this.chord)) out.push([name, k]);
      }
    };
    look();
    if (out.length) return out;
    const last = this.walk[this.walk.length - 1]!;
    const pool = (this.dusk || grain > 0.8 ? DUSK : WALKS).filter((w) => w !== this.walk && w[0] !== last);
    this.walk = pick(this.r, pool);
    this.at = -1;
    look();
    return out;
  }

  /** The chord that suits the note, out of the next few. The tune doesn't bend to it. */
  private under(notes: readonly number[], grain: number): string {
    let best = "";
    let skip = 1;
    let cost = Infinity;
    for (const [plain, k] of this.coming(grain)) {
      const name = plain === "I" ? "I/3" : plain;
      const v = this.suits(name, notes) + (k - 1) * 0.5;
      if (v < cost) [cost, best, skip] = [v, name, k];
    }
    this.at += skip;
    return best;
  }

  /** How badly these notes would sit on a chord, the first of them most of all. 0 is not at all. */
  private suits(name: string, notes: readonly number[]): number {
    let best = Infinity;
    for (const k of CHORDS[name]!) {
      let v = 0;
      notes.forEach((s, i) => {
        if (rubs(this.key, k, s)) v += i ? 1.1 : 4;
        else if (!k.rest.includes(mod7(s))) v += i ? 0.2 : 1.2;
      });
      best = Math.min(best, v);
    }
    return best;
  }

  /** Under a sentence that reads like a question: towards the fifth, and round again. */
  private unsettled(): string {
    const now = root(this.chord);
    return now === "ii" || now === "IV" ? "V" : now === "V" ? "vi" : now === "vi" ? "IV" : "ii";
  }

  private newHouse(p: Player, level: number): void {
    this.house += 1;
    const shift = this.house % 2 === 0 ? 0 : level > 2 ? pick(this.r, [5, -5]) : this.aways[(this.house >> 1) % this.aways.length]!;
    this.key = new Key(this.home + shift);
    this.walk = pick(this.r, OPENINGS);
    this.at = 0;
    this.trace?.(p.heard, `house ${this.house}: ${this.home + shift}`);
  }

  // ---------------------------------------------------------------- the tune

  /** Where the tune's first note lives. The same place all through a reply, so it's known when it comes back. */
  private where(p: Player): number {
    const { on, ask } = this.tune;
    const high = Math.max(...ask.steps);
    const low = Math.min(...ask.steps);
    const want = this.key.step(74 + [0, 8, -8][p.scene.seat % 3]!) - (p.place === "quote" ? 4 : 0) - (high + low) / 2;
    let s = on + 7 * Math.round((want - on) / 7);
    while (this.key.midi(s + high) > 82) s -= 7;
    while (this.key.midi(s + low) < 64) s += 7;
    return s;
  }

  /** What comes next: the tune, its answer, or its front half going up a stair. */
  private plan(p: Player): void {
    if (p.away) while (FORM[p.form % FORM.length] !== "ask") p.form++;
    p.away = false;
    // All the way round: it goes on being that tune, a little changed.
    if (p.form >= FORM.length) {
      p.form = 0;
      this.tune = older(this.tune, p.r);
    }
    const kind = FORM[p.form++]!;
    let l: Line = kind === "answer" ? this.tune.answer : this.tune.ask;
    if (kind === "climb") l = climb(l, p.r() < 0.5 ? 1 : 2);
    else if (kind === "ask" && p.asks++ > 0) {
      const v = vary(l, p.r, p.varied, p.asks === 2);
      l = v.line;
      p.varied = v.how;
    }
    p.kind = kind;
    p.line = l.steps;
    p.beats = l.beats;
    p.said = 0;
    p.since = -9;
    p.placed = false;
  }

  /**
   * Onto the keys. The whole phrase moves until it suits what's ringing, so it
   * keeps its shape. The tune hardly moves at all; its answer starts a step from
   * wherever the last phrase stopped.
   */
  private place(p: Player): void {
    const home = this.where(p);
    const from = p.kind === "ask" ? home : p.kind === "climb" ? home + 2 : p.step;
    let best = from;
    let cost = Infinity;
    for (const by of p.kind === "ask" ? [0, -1, 1, -2, 2] : p.kind === "climb" ? [0, 1, -1, 2, -2] : [1, -1, 0, 2, -2, 3, -3]) {
      const s = from + by;
      let v = Math.abs(by) * (p.kind === "ask" ? 1.1 : 0.5) + (by === 0 && p.kind === "answer" ? 1 : 0);
      p.line.forEach((x, i) => {
        const midi = this.key.midi(s + x, this.chord);
        if (midi < 65) v += (65 - midi) * 1.5;
        if (midi > 82) v += (midi - 82) * 1.5;
        if (i > 2) return;
        if (rubs(this.key, this.chord, s + x)) v += p.beats[i]! > 1 || i === 0 ? 2.4 : 1.4;
        else if (p.beats[i]! > 1 && !this.chord.rest.includes(mod7(s + x))) v += 0.4;
      });
      if (p.kind === "answer") v += Math.abs(s - home - 2) * 0.12;
      if (v < cost) [cost, best] = [v, s];
    }
    p.line = p.line.map((x) => x + best);
    p.placed = true;
    // If the sentence outlasts it, it circles its last note until it can have it.
    p.goal = p.line[p.line.length - 1]!;
    this.trace?.(p.heard, `phrase ${p.kind}: ${p.line.join(" ")}`);
  }

  /** The nth note of the phrase from here, 0 the next. Past the end it circles the goal, a step at a time. */
  private ahead(p: Player, n: number): number {
    const i = p.said + n;
    if (i < p.line.length) return p.line[i]!;
    let s = p.said >= p.line.length ? p.step : p.line[p.line.length - 1]!;
    for (let k = Math.max(p.said, p.line.length); k <= i; k++) {
      const off = s - p.goal;
      s += Math.abs(off) === 1 ? off : off === 0 ? 1 : -Math.sign(off);
    }
    return s;
  }

  /** How long the note that's sounding has: its place in the lilt, and longer the longer it waits. */
  private hold(p: Player): number {
    const i = p.said - 1;
    const beats = i < 0 ? 0 : i < p.line.length ? p.beats[i]! : Math.min(7, 4 + (i - p.line.length) * 1.5);
    return Math.max(0.25, Math.min(1, p.swing)) * Math.max(0.5, beats - 0.25);
  }

  /** Asking: up from here, a step or two at a time, and never back. Null when there's no more up. */
  private rise(p: Player, strong: boolean): number | null {
    const c = this.centre(p);
    // It starts from under where the tune was, so there's somewhere to go.
    const s = p.climbs ? p.step + 1 : Math.min(p.step, c) - 1;
    // By thirds while it's low. It may only be a few words long.
    for (const by of p.climbs && s < c + 1 ? [1, 0, 2] : [0, 1, 2, 3]) {
      const midi = this.key.midi(s + by, this.chord);
      if (midi < 64 || midi > 78 || rubs(this.key, this.chord, s + by) || this.clear(s + by, 1) !== s + by) continue;
      if (strong && !this.chord.rest.includes(mod7(s + by)) && !this.chord.want.includes(mod7(s + by))) continue;
      return s + by;
    }
    return null;
  }

  /** Not a semitone from a finger that's down, or a ninth that grinds on one. */
  private clear(step: number, way: number): number {
    for (const by of [0, way, -way, 2 * way, -2 * way]) {
      const midi = this.key.midi(step + by, this.chord);
      if (midi < 64 || midi > 85) continue;
      if (![this.bass, ...this.hand].some((h) => Math.abs(midi - h) === 1 || pc(midi - h) === 1)) return step + by;
    }
    return step;
  }

  // ------------------------------------------------------------------ playing

  private play(p: Player, m: Stroke, at: number, cause: number, quiet = 0): void {
    // Something new begins before the last chord has finished rolling: let go
    // of the fingers that hadn't come down, and hurry its top note in.
    if (p.busy > at + 0.02) {
      this.later = this.later.filter((g) => g.stream !== p.id || g.type !== "note" || g.at < at || g.role === "lead");
      for (const g of this.later) if (g.stream === p.id && g.type === "note" && g.at > at - 0.03) (g as { at: number }).at = Math.max(g.cause, at - 0.03);
    }
    const from = p.place;
    p.place = m.place;
    if (m.place === "thinking" || m.place === "tool") return this.think(p, m, at, cause, from);
    if (!p.begun || from === "thinking" || from === "tool") {
      const first = !p.begun;
      p.begun = true;
      return this.open(p, m, at, cause, !first);
    }
    if (m.place === "code") return this.code(p, m, at, cause, from);
    if (m.place === "table") return this.table(p, m, at, cause, from);
    if (m.opens) {
      p.fresh = true;
      p.item = m.place === "list" ? p.item : 0;
      if (from !== "prose" && from !== "quote") p.away = true;
    }
    if (!this.leads(p)) return this.accompany(p, m, at, cause);
    if (m.chars >= 110 && m.chars > p.usual * 2.2) return this.lump(p, m, at, cause);
    if (m.place === "heading") return this.heading(p, m, at, cause);
    if (m.place === "list" && m.opens) return this.itemStarts(p, m, at, cause, from);
    if (quiet > 2.2) return this.pickUp(p, m, at, cause);
    if (m.place === "list" && !m.asking && m.stop !== "question") return this.inItem(p, m, at, cause);
    this.prose(p, m, at, cause);
  }

  private prose(p: Player, m: Stroke, at: number, cause: number): void {
    const asks = m.stop === "question";
    const full = !asks && m.stop === "sentence" && !(m.asking && m.begins);
    const clause = m.stop === "clause";
    const closes = p.closes;
    p.closes = false;
    const age = at - this.turned;
    const rested = at - p.lead;
    const slow = this.gap(p, m.total);
    const thin = 1 + 0.7 * (1 - p.scene.near) + 0.5 * p.scene.tired;
    // The paragraph went by before the phrase had come down. Its last words are in here too.
    const turned = p.fresh && !p.paused;
    p.paused = false;
    if (p.fresh) {
      p.fresh = false;
      p.paragraph += 1;
      p.pattern = pick(p.r, PATTERNS);
      // A phrase that has hardly begun will still do.
      if (p.away) this.plan(p);
    }
    if (p.line.length === 0 && p.said === 0) this.plan(p);
    if (asks) return this.wonder(p, m, at, cause, slow);
    // Plenty of sentences open with "when". One that's still going after two lines wasn't asking.
    // And a tune with one note to go finishes first.
    if (m.asking && m.sofar < 100 && !(p.leans && p.said === 3 && p.line.length > 3)) return this.lean(p, m, at, cause, slow, rested, age, thin);

    // Enough of it is out to be known again, or there's no more paragraph: come down.
    const going = p.since < 0 ? 0 : at - p.since;
    if (turned && p.said >= 3) return this.land(p, m, at, cause, slow, "closes");
    if (closes || (full && ((p.said >= 3 && going > 0.7) || (p.said === 2 && going > 1.1)))) return this.land(p, m, at, cause, slow, closes ? "closes" : "lands");
    if (clause && going > 1 && p.said >= (m.past <= 2 ? 3 : 4)) return this.land(p, m, at, cause, slow, "rests");

    const heavy = m.chars > p.usual * 1.45;
    if (p.away) p.air = 0;
    const sings = p.said === 0 ? rested > p.air : rested > this.hold(p) * (m.begins ? 0.7 : 1);
    // The first chord is the last one too. A sentence that stopped on it would sound finished.
    const done = full && this.settled();
    let lift: number | null = null;
    if (!sings) {
      // The bass may move under a held note, if the note still belongs.
      if (age > (full ? (done ? 0.4 : 1.2) : 2.6 + slow * 2) * thin) {
        const name = this.under([p.step], m.grain);
        if (this.suits(name, [p.step]) < 1) return this.shift(p, at, cause, this.turnTo(name, at, p.step, m.grain));
      }
      this.inner(p, m, at, cause);
      if (full || clause) p.breath = slow * 1.4;
      return;
    }
    if (!p.placed) this.place(p);
    if (p.said === 0) p.since = at;
    const to = this.ahead(p, 0);
    const next = [to, this.ahead(p, 1), this.ahead(p, 2)];
    const long = p.said >= p.line.length || p.beats[p.said]! > 1;
    const grinds = rubs(this.key, this.chord, to);
    if (age > (grinds ? 0.6 : done ? 0.3 : long ? 1.5 + slow : 2.6 + slow * 2) * thin) lift = this.turnTo(this.under(next, m.grain), at, to, m.grain, next.slice(1));
    const spent = p.said >= p.line.length;
    const peak = !spent && to >= Math.max(...p.line);
    p.said += 1;
    const vel = (spent ? 0.49 : 0.54) + (peak ? 0.05 : 0) + (heavy ? 0.03 : 0) + (long ? 0.02 : -0.03) + (p.said === 1 ? 0.03 : 0);
    this.sound(p, at, cause, to, vel, {
      lift, bass: lift !== null, under: lift !== null ? 2 : heavy || long ? 1 : 0, spread: 0.034, sixth: peak && long && at - p.sparkle > 3,
    });
    if (full || clause) p.breath = slow * 1.4;
  }

  /**
   * The comma or the full stop. The tune takes the step it was leaning towards,
   * onto a note that can stay there, and the left hand finds a chord for it. Then
   * nobody plays for a moment.
   */
  private land(p: Player, m: Stroke, at: number, cause: number, slow: number, how: "closes" | "lands" | "rests"): void {
    const age = at - this.turned;
    const soft = how === "rests";
    const chords: [string | null, number][] = age > (this.settled() ? 0.2 : soft ? 1.3 : 0.55) ? this.coming(m.grain).map(([n, k]) => [n === "I" ? "I/3" : n, k]) : [];
    if (soft || !chords.length) chords.push([null, 1]);
    const { to, name, skip, soon } = this.rest(p, chords, how);
    let lift: number | null = null;
    if (name) {
      this.at += skip;
      lift = this.turnTo(name, at, to, m.grain, soon);
    }
    // Two notes aren't a phrase yet, whatever the paragraph thinks. It waits here, and goes on in the next.
    p.paused = how === "closes" && p.said > 0 && p.said < 3 && to === p.line[p.said];
    this.trace?.(at, p.paused ? "waits" : how);
    const echo = p.said === 0;
    this.sound(p, at, cause, to, (echo ? 0.42 : soft ? 0.5 : 0.53) + 0.03 * m.grain, {
      lift, bass: lift !== null, under: lift !== null ? 3 : 2, spread: 0.05,
    });
    if (p.paused) p.said += 1;
    else this.plan(p);
    p.air = (how === "closes" ? 0.5 : soft ? 0.5 : 0.7 + 0.4 * p.r());
    p.breath = Math.min(0.9, (soft ? 0.24 : how === "closes" ? 0.42 : 0.38) + slow * 0.9);
  }

  /** A note to stop on, a step away if there is one, and a chord it can stop on. */
  private rest(p: Player, chords: readonly [string | null, number][], how: string): { to: number; name: string | null; skip: number; soon: number[] } {
    // The next thing sung may be the tune, and it wants a chord it can start on.
    const home = this.where(p);
    const soon = FORM[p.form % FORM.length] === "ask" ? this.tune.ask.steps.slice(0, 3).map((x) => x + home) : [];
    // Its own last note, if there's any chord at all that will have it.
    const wish = p.said === 0 ? p.step : p.said < p.line.length ? p.line[p.said]! : p.goal;
    let best = { to: this.fall(this.chord, p.step, false), name: null as string | null, skip: 0, soon };
    let cost = Infinity;
    for (const [name, skip] of chords) for (const chord of name ? CHORDS[name]! : [this.chord]) for (let s = p.step - 3; s <= p.step + 3; s++) {
      const rank = chord.rest.indexOf(mod7(s));
      const midi = this.key.midi(s, chord);
      if (rank < 0 || midi < 64 || midi > 82 || rubs(this.key, chord, s)) continue;
      const by = Math.abs(s - p.step);
      let v = (by === 1 ? 0 : by === 0 ? (p.said === 0 ? 0 : 1.4) : by * 0.8) + rank * 0.22 + (skip - 1) * 0.4;
      // Except at a comma, which goes up a step and waits there.
      if (how === "rests") v += s > p.step ? 0 : 0.6;
      else if (s === wish && (by || p.said === 0)) v -= p.said >= 3 ? 2 : how === "closes" && p.said > 0 ? 3 : 0.7;
      if (how !== "rests" && s > p.step) v += 0.3;
      if (s === soon[0]) v += 0.5;
      if (GOALS[p.kind].includes(mod7(s))) v -= 0.25;
      // A paragraph doesn't end on the note that's being kept for the end.
      if (how === "closes" && mod7(s) === 0) v += 0.4;
      if (name) v += this.suits(name, soon) * 0.12;
      if (v < cost) [cost, best] = [v, { to: s, name, skip, soon }];
    }
    return best;
  }

  /** From the moment it reads like a question, everything looks up. */
  private lean(p: Player, m: Stroke, at: number, cause: number, slow: number, rested: number, age: number, thin: number): void {
    let lift: number | null = null;
    if (p.leans) {
      // The tune will have to wait its turn, if it had hardly begun.
      if (p.said > 0 && p.said < 3) p.form = Math.max(0, p.form - 1);
      p.line = p.beats = [];
      p.said = 0;
      p.since = at;
      p.placed = true;
      p.kind = "climb";
      this.trace?.(at, "leans");
    }
    if (age > (p.leans ? 0.6 : 2.2 + slow * 2) * thin) lift = this.turnTo(this.unsettled(), at, p.step + 1, m.grain);
    p.leans = false;
    const to = rested > 0.2 + slow * 0.6 ? this.rise(p, lift !== null || m.begins) : null;
    if (to !== null) {
      p.climbs = true;
      p.said += 1;
      p.goal = to;
      this.sound(p, at, cause, to, 0.55, { lift, bass: lift !== null, under: lift !== null ? 2 : 0, spread: 0.034 });
    } else if (lift !== null) this.shift(p, at, cause, lift);
    else this.inner(p, m, at, cause);
    if (m.stop === "clause") p.breath = slow * 1.4;
  }

  /** The question mark: one more up, onto something open, and left there. */
  private wonder(p: Player, m: Stroke, at: number, cause: number, slow: number): void {
    let lift: number | null = null;
    if (!/^V(9|13)/.test(this.chord.name)) lift = this.turnTo("V", at, this.fall(CHORDS.V![0]!, p.step, true), m.grain);
    const to = this.fall(this.chord, p.step, true);
    this.trace?.(at, "asks");
    this.sound(p, at, cause, to, 0.55, { lift, bass: lift !== null, under: lift !== null ? 3 : 1, spread: 0.05 });
    p.climbs = false;
    this.plan(p);
    p.air = 0.9;
    p.breath = Math.min(0.9, 0.42 + slow * 0.9);
  }

  /** Where a phrase comes to rest: a small fall, or a small rise if it asks. */
  private fall(chord: Chord, from: number, asks: boolean): number {
    let best = from;
    let cost = Infinity;
    for (let s = from - 4; s <= from + 4; s++) {
      const rank = chord.rest.indexOf(mod7(s));
      const midi = this.key.midi(s, chord);
      if (rank < 0 || midi < 64 || midi > (asks ? 81 : 84)) continue;
      const by = (asks ? 1 : -1) * (s - from);
      const v = Math.abs(by - (asks ? 2.2 : 1.3)) + (by <= 0 ? 2.2 : 0) + rank * 0.4 + (rubs(this.key, chord, s) ? 4 : 0);
      if (v < cost) [cost, best] = [v, s];
    }
    return best;
  }

  /** The bass moves and the hand with it, under a note that's still singing. */
  private shift(p: Player, at: number, cause: number, lift: number): void {
    this.note(p, at, cause, this.bass, 0.4, "bass", { lift: this.foot, keep: lift | (1 << pc(this.key.midi(p.step, this.chord))) });
    let t = at;
    for (const i of this.crowd(at) > 0.5 ? [1] : [0, 2]) {
      t += 0.038 + 0.012 * p.r();
      if (this.hand[i] !== undefined) this.note(p, t, cause, this.hand[i]!, 0.26, "inner");
    }
    p.turn = 1;
    this.onset(p, at, t - at + 0.03);
  }

  /** The tune, and what the other hand does under it. */
  private sound(
    p: Player, at: number, cause: number, step: number, vel: number,
    o: { lift: number | null; bass: boolean; under: number; spread: number; sixth?: boolean },
  ): void {
    const r = p.r;
    const quiet = at - p.lastOnset;
    const midi = this.key.midi(step, this.chord);
    // A note after a silence leans; one on another's heels doesn't.
    const agogic = Math.max(-0.05, Math.min(0.06, (quiet - 0.25) * 0.16));
    const hint: Record<string, number> = o.lift !== null ? { lift: this.foot, keep: o.lift } : {};
    this.note(p, at, cause, midi, vel + agogic + (step - this.centre(p)) * 0.008, "lead", hint);
    let t = at + 0.012 + 0.012 * r();
    if (o.bass) {
      this.note(p, t, cause, this.bass, 0.4 + 0.05 * r(), "bass");
      t += o.spread * this.brisk(p) * (0.8 + 0.4 * r());
    }
    // Not the whole hand: what's left is what the next words play.
    const full = this.crowd(at);
    const spare = p.scene.near < 0.35 || p.scene.tired > 0.7;
    const fingers = Math.min(o.under, full > 0.8 ? 0 : full > 0.5 || spare ? 1 : 3);
    const under = fingers >= 3 ? [0, 1, 2] : fingers === 2 ? [0, 2] : fingers === 1 ? [o.bass ? 1 : p.pattern[0]!] : [];
    for (const i of under) {
      // On its own it's the left hand's, down where the tune has room over it.
      const n = fingers === 1 && !o.bass ? this.tenth() ?? this.hand[0] : this.hand[i];
      if (n === undefined || midi - n < 2) continue;
      t += o.bass || i !== under[0] ? o.spread * (0.75 + 0.5 * r()) : 0.008;
      this.note(p, t, cause, n, 0.24 + 0.05 * r(), "inner");
    }
    if (o.sixth) {
      const below = this.key.midi(step - 5, this.chord);
      if (below > (this.hand[3] ?? 0)) {
        this.note(p, at + 0.02, cause, below, vel - 0.25, "color");
        p.sparkle = at;
      }
    }
    p.turn = under.length ? under[under.length - 1]! + 1 : p.turn;
    p.step = step;
    p.lead = at;
    this.onset(p, at, Math.max(0, t - at) + 0.03);
  }

  /** The next finger of the pattern that doesn't grate on the note being sung. */
  private finger(p: Player): number {
    let n = 60;
    for (let k = 0; k < 3; k++) {
      const i = p.pattern[p.turn++ % p.pattern.length]!;
      n = this.hand[Math.min(i, this.hand.length - 1)] ?? 60;
      if (Math.abs(p.sung - n) !== 1 && pc(p.sung - n) !== 1) break;
    }
    return n;
  }

  /** The left hand's own note: the chord's, in the octave over the bass, clear of the fingers. */
  private tenth(): number | undefined {
    for (const by of [12, 16, 15, 7, 14]) {
      const n = this.bass + by;
      if (n < 43 || n > 57 || !((mask(this.key, this.chord) >> pc(n)) & 1)) continue;
      if (this.hand.every((h) => Math.abs(h - n) > 2)) return n;
    }
    return undefined;
  }

  /** What most of the words are: one more finger of the chord. */
  private inner(p: Player, m: Stroke, at: number, cause: number): void {
    // The harmony has moved: the left hand says where to, once, an octave or so over the bass.
    const left = this.low && this.leads(p) ? this.tenth() : undefined;
    this.low = false;
    const n = left ?? this.finger(p);
    const quiet = at - p.lastOnset;
    const accent = (p.turn % p.pattern.length === 1 ? 0.04 : 0) + Math.max(-0.05, Math.min(0.06, (quiet - 0.22) * 0.2));
    const vel = 0.25 + accent + Math.min(0.06, (m.chars / p.usual - 1) * 0.03);
    this.note(p, at, cause, n, vel, "inner");
    if (m.chars > p.usual * 1.7 && this.crowd(at) < 0.6) {
      const o = this.finger(p);
      if (o !== n) this.note(p, at + 0.024 + 0.014 * p.r(), cause, o, vel - 0.03, "inner");
    } else if (m.grain > 0.86 && at - p.sparkle > 4 && p.scene.near > 0.6) {
      // Now and then, high up, the colour of the chord.
      const s = settle(this.chord, this.key.step(84), 0, this.chord.want.slice(1));
      this.note(p, at + 0.02, cause, this.key.midi(s, this.chord), 0.16, "color");
      p.sparkle = at;
    }
    this.onset(p, at);
  }

  /** The lid. */
  private open(p: Player, m: Stroke, at: number, cause: number, after: boolean): void {
    if (m.place === "code" || m.place === "table") {
      this.turnTo("I", at, this.centre(p));
      if (m.place === "code") return this.code(p, m, at, cause, "");
      return this.table(p, m, at, cause, "");
    }
    p.paragraph = 1;
    p.fresh = false;
    p.step = this.where(p);
    if (!this.leads(p)) return this.accompany(p, m, at, cause);
    this.at = 0;
    this.plan(p);
    const notes = p.line.map((x) => x + this.where(p));
    const lift = this.turnTo(this.walk[0]!, at, notes[0]!, m.grain, notes.slice(1, 3));
    this.place(p);
    const to = this.ahead(p, 0);
    p.said = 1;
    this.trace?.(at, "opens");
    this.roll(p, at, cause, [this.bass, ...this.hand.slice(0, 3)], this.key.midi(to, this.chord), after ? 0.6 : 0.56, 0.046, lift, after ? 1.4 : 0.9);
    p.step = to;
    p.since = at;
    p.sparkle = at;
    if (m.place === "heading") {
      // The title only names the tune. The first sentence says it.
      p.fresh = p.away = true;
      p.asks = 0;
    }
    if (m.place === "list") {
      p.item = 1;
      p.top = to;
    }
    p.breath = 0.16;
  }

  /** Bottom to top, slowing as it goes, the tune arriving last. */
  private roll(p: Player, at: number, cause: number, low: readonly number[], top: number, vel: number, gap: number, lift: number | null, over = 0.9): void {
    let t = at;
    const n = low.length;
    gap *= this.brisk(p);
    low.forEach((midi, i) => {
      const hint: Record<string, number> = i === 0 && lift !== null ? { lift: over, keep: lift } : {};
      this.note(p, t, cause, midi, i === 0 ? vel - 0.13 : vel - 0.27 + 0.03 * i, i === 0 ? "bass" : "inner", hint);
      t += gap * (0.8 + (0.45 * i) / n) * (0.88 + 0.24 * p.r());
    });
    this.note(p, t, cause, top, vel + 0.05, "lead");
    p.lead = t;
    p.turn = 1;
    this.onset(p, at, t - at + 0.05);
  }

  /** The last word of a paragraph, when a title comes on its heels: a breath in. */
  private upbeat(p: Player, now: number, cause: number): void {
    const at = Math.max(now, Math.min(now + LATE, p.lastOnset + 0.08));
    const { to } = this.rest(p, [[null, 1]], "closes");
    p.closes = false;
    this.trace?.(at, "closes");
    this.note(p, at, cause, this.key.midi(to, this.chord), 0.46, "lead");
    p.away = true;
    p.step = to;
    p.lead = at;
    this.onset(p, at);
  }

  /** A great deal of text at once: one gesture with weight in the arms. */
  private lump(p: Player, m: Stroke, at: number, cause: number): void {
    if (m.place === "heading" || (m.opens && p.fresh)) p.fresh = false;
    const asks = m.stop === "question";
    const size = Math.min(1, Math.log2(m.chars / 110) / 4);
    const name = asks ? "V" : this.next(true, m.grain);
    let to = settle(CHORDS[name]![0]!, p.step + (asks ? 2 : m.grain > 0.5 ? 2 : -2), 0);
    while (this.key.midi(to) > 86) to -= 7;
    while (this.key.midi(to) < 67) to += 7;
    const lift = this.turnTo(name, at, to, m.grain);
    const deep = this.bass - 12 >= 26 ? [this.bass - 12, this.bass] : [this.bass, this.bass + 12];
    const low = p.scene.near < 0.35 ? [this.bass, this.hand[0]!, this.hand[2]!] : size > 0.3 ? [...deep, ...this.hand] : [this.bass, ...this.hand];
    this.trace?.(at, `lump ${m.chars}`);
    this.roll(p, at, cause, low, this.key.midi(to, this.chord), 0.6 + 0.14 * size, 0.052, lift);
    p.step = to;
    this.plan(p);
    p.breath = 0.55 + 0.3 * size;
  }

  private heading(p: Player, m: Stroke, at: number, cause: number): void {
    if (m.opens) {
      this.newHouse(p, m.level);
      p.paragraph = 0;
      p.away = true;
      const name = this.walk[0]!;
      // The new key, from a step over where the tune is about to start.
      const first = this.where(p);
      let to = settle(CHORDS[name]![0]!, first + 1, 0.5);
      if (to === first) to = settle(CHORDS[name]![0]!, first + 2, 1);
      const lift = this.turnTo(name, at, to, m.grain);
      this.roll(p, at, cause, [this.bass, this.hand[0]!, this.hand[1]!, this.hand[2]!], this.key.midi(to, this.chord), 0.6, 0.05, lift, 0.7);
      p.step = to;
      p.fresh = true;
      p.breath = 0.32;
      return;
    }
    p.fresh = true;
    // The rest of the title is the chord again, plainly.
    if (at - p.lead < 0.4) return this.inner(p, m, at, cause);
    const to = settle(this.chord, p.step + (p.step > this.where(p) + 1 ? -1 : 1), 0, this.chord.rest, 0.1);
    this.sound(p, at, cause, to, 0.48, { lift: null, bass: false, under: 1, spread: 0.03 });
  }

  /** One small figure an item, the same one every time, a step along: a tenth, a leap, and back. */
  private itemStarts(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    if (from !== "list") {
      p.item = 0;
      p.stairs = p.r() < 0.6 ? "down" : "up";
      // Room above for going down, room below for going up.
      const down = p.stairs === "down";
      p.top = this.centre(p) + (down ? 5 : 0);
      while (mod7(p.top) !== (down ? 2 : 4) || this.key.midi(p.top) > (down ? 82 : 74)) p.top -= 1;
      if (this.key.midi(p.top) < 65) p.top += 7;
      p.figure = pick(p.r, FIGURES);
    }
    p.fresh = false;
    p.told = 0;
    if (m.level > 1) {
      // An item inside an item: the same figure, small, without the left hand.
      const to = settle(this.chord, p.step + 2, 0.5);
      this.sound(p, at, cause, to, 0.46, { lift: null, bass: false, under: 1, spread: 0.05 });
      p.told = 9;
      return;
    }
    const stairs = STAIRS[p.stairs];
    const n = p.item++;
    const name = stairs[n % stairs.length]!;
    const to = p.top + (p.stairs === "down" ? -(n % 7) : n % 7);
    const lift = this.turnTo(name, at, to, 0);
    const midi = this.key.midi(to, this.chord);
    this.trace?.(at, `item ${n + 1} (${m.ordinal})`);
    const vel = 0.55 + (n < 3 ? 0.03 * n : 0.05 - Math.min(0.08, (n - 3) * 0.01));
    const quick = at - p.lastOnset < 0.24;
    const gap = (quick ? 0.042 : 0.072) * this.brisk(p);
    this.note(p, at, cause, this.bass, vel - 0.12, "bass", { lift: 0.7, keep: lift });
    let t = at;
    if (!quick) {
      const mid = this.hand.find((h) => h - this.bass >= 7) ?? this.hand[1]!;
      t += gap * (0.95 + 0.1 * p.r());
      this.note(p, t, cause, mid, vel - 0.24, "inner");
    }
    t += gap * (0.97 + 0.08 * p.r());
    this.note(p, t, cause, midi, vel + 0.02, "lead");
    p.step = to;
    p.lead = t;
    p.turn = 2;
    this.onset(p, at, t - at + 0.05);
  }

  /**
   * The rest of the item: the rest of the figure, and then the hand rocks on two
   * notes and waits for the next one. Nothing here sings, so nobody takes it for
   * a paragraph.
   */
  private inItem(p: Player, m: Stroke, at: number, cause: number): void {
    const ends = m.stop === "sentence";
    const item = p.top + (p.stairs === "down" ? -1 : 1) * ((p.item - 1) % 7);
    if (p.told < p.figure.length && at - p.lead > Math.max(0.2, p.swing * 0.6)) {
      // The last note of the figure is the end of the item, if it's in time for it.
      const to = item + p.figure[p.told++]!;
      this.sound(p, at, cause, to, p.told === p.figure.length ? 0.5 : 0.44, { lift: null, bass: false, under: 0, spread: 0.03 });
    } else {
      const n = (p.turn++ % 2 ? this.finger(p) : this.tenth()) ?? this.hand[0] ?? 55;
      this.note(p, at, cause, n, 0.24 + 0.03 * m.grain, "inner");
      this.onset(p, at);
    }
    p.breath = this.gap(p, m.total) * (ends ? 1.6 : 1.2);
  }

  /** After a long silence: the same chord, as if it had taken a breath, and the tune from the top. */
  private pickUp(p: Player, m: Stroke, at: number, cause: number): void {
    const lift = mask(this.key, this.chord);
    this.trace?.(at, "picks up");
    this.turned = at;
    let top = p.step;
    if (m.place !== "list") {
      p.fresh = false;
      p.away = true;
      this.plan(p);
      this.place(p);
      top = this.ahead(p, 0);
      p.said = 1;
      p.since = at;
    }
    this.roll(p, at, cause, [this.bass, this.hand[1]!, this.hand[2]!], this.key.midi(top, this.chord), 0.5, 0.06, lift, 1.2);
    p.step = top;
  }

  /** The other chairs: inside the leader's chord, in their own octave. */
  private accompany(p: Player, m: Stroke, at: number, cause: number): void {
    const c = this.centre(p);
    const strong = m.opens || m.stop === "sentence" || m.stop === "question";
    const resting = settle(this.chord, strong ? p.step + (m.stop === "question" ? 2 : -1) : p.step + (m.grain > 0.5 ? 2 : -2));
    let to = resting;
    while (to > c + 4) to -= 3;
    while (to < c - 4) to += 3;
    to = settle(this.chord, to);
    this.note(p, at, cause, this.key.midi(to, this.chord), strong ? 0.42 : 0.24, strong ? "lead" : "inner");
    p.step = to;
    p.lead = strong ? at : p.lead;
    this.onset(p, at);
    p.breath = strong ? 0.45 : 0;
  }

  // ------------------------------------------------------- code, tables, thought

  private codeGap(p: Player, m: Stroke, total: number): number {
    const lines = Math.min(1, p.lines / 120);
    const base = m.lines > 0 || m.begins ? 0.13 + 0.32 * lines : 0.5 + 0.8 * lines;
    return Math.max(base, this.gap(p, total) * 0.8);
  }

  private code(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    // Five notes that agree with everything. The indent picks one.
    const ladder = [2, 4, 5, 7, 8, 9];
    const enters = from !== "code";
    if (enters) p.lines = 0;
    if (enters || (p.lines % 8 === 7 && at - this.turned > 1.8)) {
      const name = enters ? "I/3" : this.chord.name.startsWith("IV") ? "vi" : this.chord.name.startsWith("vi") ? "I/5" : "IV";
      const lift = this.turnTo(name, at, 7, 0);
      const tenor = this.bass < 45 ? this.bass + 12 : this.bass;
      this.note(p, at + 0.02, cause, tenor, 0.3, "bass", { dry: 1, lift: 0.35, keep: enters ? 0 : lift }, 0.42);
    }
    p.lines += Math.max(1, m.lines);
    const deep = Math.min(ladder.length - 1, m.indent);
    const midi = this.key.midi(ladder[deep]!, this.chord) + (this.key.do < 58 ? 12 : 0);
    const whole = m.lines > 0 || m.begins;
    this.note(p, at, cause, midi, whole ? 0.36 : 0.2, whole ? "lead" : "inner", { dry: 1 }, whole ? 0.17 : 0.09);
    // Coming back out of a block closes it: a fifth below, once.
    if (whole && deep < p.indent) this.note(p, at + 0.014, cause, midi - 7 - (rubs(this.key, this.chord, this.key.step(midi - 7)) ? 1 : 0), 0.26, "inner", { dry: 1 }, 0.2);
    p.indent = deep;
    p.step = this.key.step(midi);
    p.fresh = true;
    this.onset(p, at);
  }

  private table(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    if (from !== "table") p.row = 0;
    if (!m.opens) {
      this.note(p, at, cause, this.key.midi(p.step, this.chord), 0.3, "inner", {}, 0.7);
      this.onset(p, at);
      return;
    }
    const name = ["IV", "I/3", "ii", "V"][p.row % 4]!;
    const to = settle(CHORDS[name]![0]!, p.row === 0 ? this.centre(p) + 1 : p.step - 1, -0.3);
    const lift = this.turnTo(name, at, to, m.grain);
    const strings = [...this.hand.slice(0, 4), this.key.midi(to, this.chord)];
    const tune = p.row % 2 ? 0 : strings.length - 1;
    if (p.row % 2) strings.reverse();
    let t = at;
    strings.forEach((midi, i) => {
      const top = i === tune;
      this.note(p, t, cause, midi, top ? 0.5 : 0.36, top ? "lead" : "inner", i === 0 ? { lift: 0.5, keep: lift } : {});
      t += 0.027 + 0.008 * p.r();
    });
    p.row += 1;
    p.step = to;
    p.fresh = true;
    p.lead = at;
    this.onset(p, at, t - at + 0.04);
    p.breath = 0.35;
  }

  /** Low, under a blanket, turning the same idea over at quarter speed. */
  private think(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    if (p.begun && from !== m.place) p.fresh = true;
    if (!this.leads(p) || this.others(p)) {
      const n = this.hand[p.muse++ % Math.max(1, this.hand.length)] ?? 55;
      this.note(p, at, cause, n - 12, 0.22, "inner", { veil: 1 });
      this.onset(p, at);
      return;
    }
    const k = p.muse++;
    const low = this.key.step(53);
    let lift: number | null = null;
    if (k % 5 === 0) {
      const name = ["IV/1", "vi", "ii", "I/5"][((k / 5) | 0) % 4]!;
      lift = this.turnTo(name, at, low + 7, m.grain);
      this.bass = ground(this.key, this.chord, 38, 31, 45);
    }
    const hint: Record<string, number> = lift !== null ? { veil: 1, lift: 1.8, keep: lift } : { veil: 1 };
    if (m.place === "tool") {
      this.note(p, at, cause, this.key.midi(k % 2 ? 4 : 0, this.chord) - 12, 0.28, "inner", { ...hint, dry: 1 }, 0.16);
      this.onset(p, at);
      return;
    }
    if (k % 5 === 0) this.note(p, at, cause, this.bass, 0.32 + 0.04 * m.grain, "bass", hint);
    else {
      const to = settle(this.chord, low + this.tune.ask.steps[(k - 1) % 5 % 4]!, 0, [this.chord.bass, ...this.chord.want]);
      this.note(p, at, cause, this.key.midi(to, this.chord), 0.27 + 0.06 * m.grain, "inner", hint);
    }
    this.onset(p, at);
  }

  // ---------------------------------------------------------------- the end

  private finish(p: Player, e: End): void {
    const { at } = e;
    p.heard = at;
    p.held = null;
    p.due = Infinity;
    p.over = true;
    if (e.how !== "done" || !p.begun) {
      this.later = this.later.filter((g) => g.stream !== p.id);
      this.later.push(this.damp(p, at, e.how === "stopped" ? 0.12 : 1.2, at));
      return;
    }
    const carry = 0.12 * (1 - p.scene.near);
    if (this.others(p)) return this.nod(p, e, carry);
    if (e.asked) this.doorstep(p, at, carry);
    else this.homecoming(p, at, carry);
  }

  /** Down to the tonic, with its root in the bass, for the first time. */
  private homecoming(p: Player, at: number, carry: number): void {
    const ready = /^(V|IV|ii|iv)/.test(this.chord.name) && !this.chord.name.startsWith("V/7") && at - this.turned > 0.2;
    let t = at;
    if (!ready) {
      // Fa over the fourth or re over the fifth, whichever is nearer. Either
      // way the last note is one step down from here.
      const near = (deg: number): number => {
        let best = p.step;
        for (let k = 4; k > 0; k--) for (const q of [p.step - k, p.step + k]) if (mod7(q) === deg && this.key.midi(q) >= 65 && this.key.midi(q) <= 82) best = q;
        return best;
      };
      const [fa, re] = [near(3), near(1)];
      const plagal = fa !== p.step && (re === p.step || Math.abs(fa - p.step) < Math.abs(re - p.step) || (Math.abs(fa - p.step) === Math.abs(re - p.step) && p.r() < 0.5));
      const name = plagal ? "IV" : "V";
      const to = plagal ? fa : re;
      const lift = this.turnTo(name, at, to, 0);
      this.sound(p, at, at, to, 0.5 + carry, { lift, bass: true, under: 2, spread: 0.035 });
      p.step = to;
      t = at + 0.36;
    }
    this.trace?.(t, "home");
    // The nearest do or mi below; a small fall, not a flourish.
    let to = p.step - 1;
    while (mod7(to) !== 0 && mod7(to) !== 2) to -= 1;
    if (p.step - to > 3) to = settle(CHORDS.I![0]!, p.step, 0, [0, 2]);
    while (this.key.midi(to) > 81) to -= 7;
    while (this.key.midi(to) < 63) to += 7;
    // Straight from the last words: the note above first, then down into place.
    // The hand leaves that place empty, so the note above has nothing to rub on.
    const sigh = t === at;
    const mi = mod7(to) === 2;
    // Always the same place, never quite the same way in.
    const way = p.r();
    const chord = { ...CHORDS.I![0]!, name: "I", want: sigh ? (mi ? [4, 0, 1] : [2, 4]) : mi ? [4, 0, 2] : [2, 4, 0] };
    const root = this.key.midi(0) - (this.key.midi(0) - 24 > 41 ? 36 : 24);
    this.chord = chord;
    this.hand = voice(this.key, chord, this.hand, { bass: root, tune: this.key.midi(to), low: 48, high: Math.min(67, this.key.midi(to) - 3), count: Math.min(3, chord.want.length) });
    const lift = mask(this.key, chord);
    const hand = way < 0.3 ? [root, this.hand[this.hand.length - 1]!, ...this.hand.slice(0, -1)] : way < 0.45 ? [root, ...this.hand.slice(0, 2)] : [root, ...this.hand];
    const slow = 0.04 + 0.022 * p.r();
    this.roll(p, t, at, hand, this.key.midi(sigh ? to + 1 : to), 0.5 + carry, slow, lift, 1.1);
    // One leans on the other, so one has to go when the other comes.
    if (sigh) this.note(p, p.lead + 0.26 + 0.1 * p.r(), at, this.key.midi(to), 0.46 + carry, "lead", { off: this.key.midi(to + 1) });
    // Sometimes the tune looks back once before it lets go: its first two notes, high and small.
    if (way > 0.55) {
      const up = this.key.midi(to) > 74 ? 0 : 7;
      const head = this.tune.ask.steps[1]! > 0 ? [to + up, to + up + (mi ? 2 : 4)] : [to + up + (mi ? 2 : 4), to + up];
      const from = p.lead + (sigh ? 0.62 : 0.34);
      head.slice(way > 0.8 ? 1 : 0).forEach((q, i) => this.note(p, from + i * (0.17 + 0.05 * p.r()), at, this.key.midi(q), 0.24 + carry, "color"));
    }
    this.bass = root + 12 <= 49 ? root + 12 : root;
    this.later.push(this.damp(p, t + 3.4, 2.2, at));
  }

  /** One foot over the step: the fourth comes down, the tune goes up, and waits. */
  private doorstep(p: Player, at: number, carry: number): void {
    let t = at;
    if (!this.chord.name.startsWith("V9") && !this.chord.name.startsWith("V13")) {
      const to = settle(CHORDS.V![0]!, p.step + 1, 1);
      const lift = this.turnTo("V", at, to, 0);
      this.sound(p, at, at, to, 0.52 + carry, { lift, bass: true, under: 2, spread: 0.035 });
      p.step = to;
      t = at + 0.36;
    }
    this.trace?.(t, "doorstep");
    const chord = CHORDS["V!"]![0]!;
    let to = p.step + 1;
    while (mod7(to) !== 1 && mod7(to) !== 4) to += 1;
    while (this.key.midi(to) > 86) to -= 7;
    const lift = this.turnTo("V!", t, to, 0);
    const lead = this.hand.filter((n) => [6, 1].includes(mod7(this.key.step(n)))).slice(0, 2);
    let u = t;
    lead.forEach((n, i) => {
      this.note(p, u, at, n, 0.32 + carry, "inner", i === 0 ? { lift: 1.6, keep: lift | (1 << (((this.key.midi(4) % 12) + 12) % 12)) } : {});
      u += 0.075;
    });
    this.note(p, u, at, this.key.midi(to, chord), 0.54 + carry, "lead");
    p.step = to;
    this.later.push(this.damp(p, t + 5.2, 2.6, at));
  }

  /** Done while others are still going: a small close in its own octave. */
  private nod(p: Player, e: End, carry: number): void {
    const name = e.asked ? "V" : "I/3";
    const c = this.centre(p);
    const to = settle(CHORDS[name]![0]!, c, e.asked ? 1 : -1, e.asked ? [1, 4] : [0, 4]);
    const lift = this.turnTo(name, e.at, to, 0);
    const two = e.asked ? [to - 2, to] : [to + 1, to];
    this.note(p, e.at, e.at, this.key.midi(two[0]!, this.chord), 0.42 + carry, "lead", { lift: 1, keep: lift });
    this.note(p, e.at + 0.2, e.at, this.key.midi(two[1]!, this.chord), 0.5 + carry, "lead");
    this.note(p, e.at + 0.22, e.at, this.key.midi(two[1]! - 2, this.chord), 0.3 + carry, "inner");
    this.later.push(this.damp(p, e.at + 3, 2, e.at));
  }

  // ------------------------------------------------------------------- output

  private note(p: Player, at: number, cause: number, midi: number, vel: number, role: Role, hint?: Record<string, number>, hold = Infinity): void {
    const { near, tired, seat } = p.scene;
    const side = [0, 0.32, -0.32][seat % 3]!;
    // As the player hears it: low strings to the left, high to the right.
    const pan = Math.max(-0.5, Math.min(0.5, ((midi - 62) / 40) * 0.55 + side));
    if (at - this.struck[(this.stroked + 6) % 7]! > 0.045) {
      this.struck[this.stroked] = at;
      this.stroked = (this.stroked + 1) % 7;
    }
    const v = vel * this.swell(p, at) * (0.86 + 0.14 * near) * (1 - 0.14 * tired) + 0.026 * wobble(p.r);
    if (role === "lead") {
      // The pedal would hold both ends of a half step. The finger doesn't.
      if (Math.abs(midi - p.sung) === 1 && hint?.off === undefined) hint = { ...hint, off: p.sung };
      p.sung = midi;
    }
    const full = hint && Object.keys(hint).length > 0;
    const note: Note = {
      type: "note", stream: p.id, at, midi, vel: Math.max(0.05, Math.min(0.95, v)), hold, role, pan, near, cause,
      ...(full ? { hint } : {}),
    };
    this.later.push(note);
  }

  /** A phrase leans into its middle and lets go of its end. */
  private swell(p: Player, at: number): number {
    if (p.since < 0) return 0.95;
    const x = Math.max(0, Math.min(1, (at - p.since) / 3.4));
    return 0.88 + 0.26 * Math.sin(Math.PI * Math.pow(x, 0.85));
  }

  private damp(p: Player, at: number, over: number, cause: number): Damp {
    return { type: "damp", stream: p.id, at, over, cause };
  }
}

/** What a chord is called without its colour: "IVmaj9" and "IV/1" are both "IV". */
const root = (chord: Chord): string => /^b?[ivIV]+/.exec(chord.name)![0];
const ends = (s: Stroke): boolean => s.stop === "sentence" || s.stop === "question";
const pc = (n: number): number => ((n % 12) + 12) % 12;

/** Semitone rubs between a sung step and what a chord would put under it. */
function grates(key: Key, chord: Chord, step: number): number {
  const m = pc(key.midi(step, chord));
  let v = chord.rest.includes(mod7(step)) ? 0 : 1;
  for (const s of chord.want.slice(0, 3)) {
    const d = pc(m - pc(key.midi(s, chord)));
    if (d === 1) v += 3;
    if (d === 11) v += 1;
  }
  return v;
}

/** A step that would sit a semitone above something already ringing. */
function rubs(key: Key, chord: Chord, step: number): boolean {
  const m = pc(key.midi(step, chord));
  for (const s of [chord.bass, ...chord.want]) if (pc(m - pc(key.midi(s, chord))) === 1) return true;
  return false;
}
