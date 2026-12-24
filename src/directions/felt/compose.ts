import type { Composer, Damp, End, Gesture, Note, ReplyEvent, Role, Scene, Stroke } from "../../core/types";
import { join } from "../../music/gather";
import { pick, rng, wobble, type Rng } from "../../music/rng";
import {
  CHORDS, DUSK, ground, IDEAS, Key, mask, mod7, OPENINGS, settle, STAIRS, voice, WALKS, type Chord,
} from "./theory";

/**
 * Someone good, playing softly, late, reading the reply over your shoulder.
 *
 * Most of what lands is an inner note of a broken chord. What matters sings on
 * top: where a sentence opens, where it leans, where it stops. Under both, a
 * bass that moves when the harmony does. The tune is one four-note idea per
 * reply, said, moved, climbed with, answered, and brought back.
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
  // The tune.
  step = 9;
  lead = -9;
  start = 9;
  tune: number[] = [];
  said = 0;
  since = -9;
  phrase = 0;
  paragraph = 0;
  fresh = true;
  way = 1;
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
  indent = 0;
  line = 0;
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
  private bass = 41;
  private turned = -9;
  private walk: readonly string[] = OPENINGS[0]!;
  private at = 0;
  private house = 0;
  private aways: number[] = [];
  private idea: readonly number[] = IDEAS[0]!;
  private other: readonly number[] = IDEAS[1]!;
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
    return age * (1 + 2.4 * (1 - p.scene.near)) * (1 + 2.2 * p.scene.tired) * (1 + 0.35 * (p.scene.voices - 1));
  }

  private stroke(p: Player, s: Stroke): void {
    const now = s.at;
    const quiet = now - p.heard;
    p.heard = now;
    p.usual += (Math.min(200, s.chars) - p.usual) * 0.08;
    p.pace += (Math.min(0.4, quiet) - p.pace) * 0.15;
    const asking = s.asking && (s.place === "prose" || s.place === "list" || s.place === "quote");
    if (asking && !p.asking) this.lean(p);
    p.asking = asking;

    // A full stop still owed its note when the next paragraph opens: it was the
    // end of one, and it's played as an end, not folded into what follows.
    if (p.held && s.opens && p.place === "prose" && ends(p.held)) {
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
      if (m.stop === "sentence" && m.past <= 2 && m.place === "prose" && p.begun) {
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
      this.idea = pick(r, IDEAS);
      this.other = this.idea.map((s) => -s);
      this.walk = pick(r, OPENINGS);
      this.at = 0;
      this.turned = -9;
      this.trace?.(0, `key ${this.home} idea ${this.idea.join(" ")}`);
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

  private turnTo(name: string, at: number, tune: number, colour = this.r()): number {
    const kinds = CHORDS[name]!;
    const prev = this.chord;
    let chord = kinds[Math.floor(colour * kinds.length) % kinds.length]!;
    // The colour that doesn't grate on the note being sung.
    for (const k of kinds) if (grates(this.key, k, tune) < grates(this.key, chord, tune)) chord = k;
    this.chord = chord;
    this.bass = ground(this.key, chord, this.bass);
    const high = Math.min(69, this.key.midi(tune, chord) - 3);
    this.hand = voice(this.key, chord, this.hand, { bass: this.bass, tune: this.key.midi(tune, chord), low: Math.max(48, Math.min(52, high - 14)), high, count: 4 });
    this.turned = at;
    this.trace?.(at, `${prev.name} > ${chord.name}`);
    return mask(this.key, chord);
  }

  /** The next chord of the walk. At a full stop, never the plain tonic. */
  private next(landing: boolean, grain = 0): string {
    this.at += 1;
    if (this.at >= this.walk.length) {
      const last = this.walk[this.walk.length - 1]!;
      const pool = (this.dusk || grain > 0.8 ? DUSK : WALKS).filter((w) => w !== this.walk && w[0] !== last);
      this.walk = pick(this.r, pool);
      this.at = 0;
    }
    const name = this.walk[this.at]!;
    // A change onto the chord that's already down is no change. Take the one after.
    if (root(CHORDS[name]![0]!) === root(this.chord) && this.at + 1 < this.walk.length) return this.next(landing, grain);
    return landing && name === "I" ? "I/3" : name;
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
    p.step = this.key.step(74);
    this.trace?.(p.heard, `house ${this.house}: ${this.home + shift}`);
  }

  // ---------------------------------------------------------------- the tune

  /** The idea again, but not the same way again. */
  private plan(p: Player): void {
    const c = this.centre(p);
    const idea = this.house % 2 ? this.other : this.idea;
    const k = p.phrase++;
    // Pick up near where the last phrase was left, if that leaves room for it.
    const mid = c - Math.round((Math.max(...idea) + Math.min(...idea)) / 2);
    const near = Math.max(mid - 2, Math.min(mid + 3, p.step + (p.r() < 0.5 ? 1 : -1)));
    const from = k === 0 ? settle(this.chord, near) : Math.abs(p.start - near) > 3 ? near : p.start;
    let line: number[];
    if (p.asking) {
      const low = Math.min(p.step, c + 1) - 1;
      line = [low, low + 1, low + 3, low + 4];
    } else if (k % 4 === 0) {
      line = idea.map((s) => from + s);
      if (p.paragraph > 0 && p.r() < 0.6) line = p.r() < 0.5 ? [line[0]!, line[1]!, line[2]!, line[2]! + 1, line[3]!] : [line[0]!, line[2]!, line[3]!];
    } else if (k % 4 === 1) {
      const by = from > c ? -1 : p.r() < 0.6 ? 1 : 2;
      line = idea.map((s) => from + by + s);
    } else if (k % 4 === 2) {
      const head = idea.slice(0, 2);
      line = [...head.map((s) => c + s), ...head.map((s) => c + 1 + s), c + 3, c + 4, c + 3];
    } else {
      const top = Math.max(p.step, c + 2);
      line = idea.map((s) => top - Math.abs(s)).concat(top - 4);
    }
    // The whole of it moves if part of it would be out of the warm part of the piano.
    let by = 0;
    while (this.key.midi(Math.max(...line) + by) > 82) by -= 1;
    while (this.key.midi(Math.min(...line) + by) < 65) by += 1;
    line = line.map((s) => s + by);
    p.start = line[0]!;
    p.tune = line;
    p.said = 0;
    p.since = -9;
    this.trace?.(p.heard, `phrase ${["said", "moved", "climbs", "answers"][k % 4]}: ${line.join(" ")}`);
  }

  /** From the moment it reads like a question, everything looks up. */
  private lean(p: Player): void {
    const rest = p.tune.slice(p.said, p.said + 3);
    p.tune = rest.length > 1 ? rest.map((s, i) => s + i) : [p.step, p.step + 1, p.step + 3];
    p.said = 0;
    p.leans = true;
  }

  /** Where the tune goes now. Strong notes rest on the chord. */
  private sing(p: Player, strong: boolean, up = 0): number {
    const c = this.centre(p);
    let to: number;
    if (p.said < p.tune.length) to = p.tune[p.said++]!;
    else {
      // The idea is spent and the sentence isn't. Wander, by step, inward.
      if (p.step > c + 4) p.way = -1;
      else if (p.step < c - 3) p.way = 1;
      to = p.step + p.way * (p.r() < 0.25 ? 2 : 1);
      if (p.r() < 0.35) p.way = -p.way;
    }
    while (to - p.step > 5) to -= to - p.step > 7 ? 7 : 2;
    while (p.step - to > 5) to += p.step - to > 7 ? 7 : 2;
    while (this.key.midi(to) > 84) to -= 2;
    while (this.key.midi(to) < 65) to += 2;
    // Which way it meant to go. A tune that stays put needs a reason.
    const way = Math.sign(to - p.step) || up || (p.step > c ? -1 : 1);
    if (strong) {
      const tones = [...this.chord.rest, ...this.chord.want];
      to = settle(this.chord, to, up, tones, 0.12);
      if (to === p.step) do to += way; while (!tones.includes(mod7(to)));
    } else {
      if (to === p.step) to += way;
      if (rubs(this.key, this.chord, to)) to += to >= p.step ? 1 : -1;
      if (rubs(this.key, this.chord, to)) to = settle(this.chord, to, way);
    }
    to = this.clear(to, Math.sign(to - p.step) || 1);
    if (up > 0 && p.climbs && to <= p.step) {
      for (let s = p.step + 3; s > p.step; s--) if (this.key.midi(s) <= 81 && this.clear(s, 1) === s && (!strong || this.chord.want.includes(mod7(s)))) to = s;
    }
    p.climbs = up > 0;
    return to;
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
    }
    if (!this.leads(p)) return this.accompany(p, m, at, cause);
    if (m.chars >= 110 && m.chars > p.usual * 2.2) return this.lump(p, m, at, cause);
    if (m.place === "heading") return this.heading(p, m, at, cause);
    if (m.place === "list" && m.opens) return this.itemStarts(p, m, at, cause, from);
    if (quiet > 2.2) return this.pickUp(p, m, at, cause);
    this.prose(p, m, at, cause);
  }

  private prose(p: Player, m: Stroke, at: number, cause: number): void {
    const asks = m.stop === "question";
    const lands = asks || (m.stop === "sentence" && !(m.asking && m.begins));
    const closes = p.closes;
    p.closes = false;
    const age = at - this.turned;
    const rested = at - p.lead;
    const slow = this.gap(p, m.total);
    if (p.fresh) {
      p.fresh = false;
      p.paragraph += 1;
      p.phrase = p.paragraph % 3 === 0 ? 1 : 0;
      p.pattern = pick(p.r, PATTERNS);
      this.plan(p);
    } else if (p.said >= p.tune.length && m.begins) this.plan(p);
    if (p.since < 0) p.since = at;

    // The idea has been said, or the paragraph is over: come to rest.
    if (asks || (lands && (closes || (p.said >= 3 && at - p.since > 1.3)))) {
      let lift: number | null = null;
      let to = p.step + (asks ? 1 : -1);
      if (asks ? !/^V(9|13)/.test(this.chord.name) : age > 0.65) {
        const name = asks ? "V" : this.next(true, m.grain);
        to = this.fall(CHORDS[name]![0]!, p.step, asks);
        lift = this.turnTo(name, at, to, m.grain);
      }
      to = this.fall(this.chord, p.step, asks);
      this.trace?.(at, asks ? "asks" : closes ? "closes" : "lands");
      this.sound(p, at, cause, to, asks ? 0.55 : 0.52 + 0.04 * m.grain, {
        lift, bass: lift !== null, under: lift !== null ? 3 : 1, spread: 0.05,
      });
      this.plan(p);
      p.breath = Math.min(0.8, (closes ? 0.36 : 0.3) + slow * 0.9);
      return;
    }

    const heavy = m.chars > p.usual * 1.45;
    const clause = m.stop === "clause";
    // A question climbs, so it gets more of the tune and less of the hand.
    const wait = m.asking ? 0.2 : lands || m.begins ? 0.42 : clause || heavy ? 0.5 : 0.72 + 0.35 * m.grain;
    let sings = rested > wait + slow * 0.6;

    let lift: number | null = null;
    const thin = 1 + 0.7 * (1 - p.scene.near) + 0.5 * p.scene.tired;
    const due = (p.leans ? 0.6 : lands ? 1.05 : m.begins || clause ? 1.2 + slow : 2.6 + slow * 2) * thin;
    if (age > due) {
      p.leans = false;
      const name = m.asking ? this.unsettled() : this.next(true, m.grain);
      const sung = sings ? (p.tune[p.said] ?? p.step) : p.step;
      lift = this.turnTo(name, at, sung, m.grain);
      // The bass may move under a held note, if the note still belongs.
      if (!sings && rubs(this.key, this.chord, p.step)) sings = true;
    }
    if (sings) {
      const to = this.sing(p, lift !== null || m.begins || lands, m.asking ? 1 : 0);
      const peak = p.tune.length > 0 && to >= Math.max(...p.tune);
      this.sound(p, at, cause, to, 0.55 + (peak ? 0.06 : 0) + (heavy ? 0.04 : 0), {
        lift, bass: lift !== null, under: lift !== null ? 2 : m.begins || heavy ? 1 : 0, spread: 0.034, sixth: peak && at - p.sparkle > 3,
      });
    } else if (lift !== null) this.shift(p, at, cause, lift);
    else this.inner(p, m, at, cause);
    if (lands || clause) p.breath = slow * 1.4;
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
      const v = Math.abs(by - 1.3) + (by <= 0 ? 2.2 : 0) + rank * 0.4 + (rubs(this.key, chord, s) ? 4 : 0);
      if (v < cost) [cost, best] = [v, s];
    }
    return best;
  }

  /** The bass moves and the hand with it, under a note that's still singing. */
  private shift(p: Player, at: number, cause: number, lift: number): void {
    this.note(p, at, cause, this.bass, 0.4, "bass", { lift: 0.9, keep: lift | (1 << pc(this.key.midi(p.step, this.chord))) });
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
    const hint: Record<string, number> = o.lift !== null ? { lift: 0.9, keep: o.lift } : {};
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
      const n = this.hand[i];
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

  /** What most of the words are: one more finger of the chord. */
  private inner(p: Player, m: Stroke, at: number, cause: number): void {
    const i = p.pattern[p.turn++ % p.pattern.length]!;
    const n = this.hand[Math.min(i, this.hand.length - 1)] ?? 60;
    const quiet = at - p.lastOnset;
    const accent = (p.turn % p.pattern.length === 1 ? 0.04 : 0) + Math.max(-0.05, Math.min(0.06, (quiet - 0.22) * 0.2));
    const vel = 0.25 + accent + Math.min(0.06, (m.chars / p.usual - 1) * 0.03);
    this.note(p, at, cause, n, vel, "inner");
    if (m.chars > p.usual * 1.7 && this.crowd(at) < 0.6) {
      const j = p.pattern[p.turn++ % p.pattern.length]!;
      const o = this.hand[j];
      if (o !== undefined && o !== n) this.note(p, at + 0.024 + 0.014 * p.r(), cause, o, vel - 0.03, "inner");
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
    p.phrase = 0;
    p.step = this.centre(p);
    if (!this.leads(p)) return this.accompany(p, m, at, cause);
    this.at = 0;
    const c = this.centre(p);
    const first = settle(CHORDS.I![0]!, c - Math.round((Math.max(...this.idea) + Math.min(...this.idea)) / 2));
    const lift = this.turnTo(this.walk[0]!, at, first, m.grain);
    this.plan(p);
    const to = this.sing(p, true);
    this.trace?.(at, "opens");
    this.roll(p, at, cause, [this.bass, ...this.hand.slice(0, 3)], this.key.midi(to, this.chord), after ? 0.6 : 0.56, 0.046, lift, after ? 1.4 : 0.9);
    p.step = to;
    p.since = at;
    p.sparkle = at;
    if (m.place === "heading") p.fresh = true;
    if (m.place === "list") {
      p.item = 1;
      p.top = to;
    }
    p.breath = 0.2;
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
    const to = this.fall(this.chord, p.step, false);
    p.closes = false;
    this.note(p, at, cause, this.key.midi(to, this.chord), 0.46, "lead");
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
      const name = this.walk[0]!;
      const to = settle(CHORDS[name]![0]!, this.key.step(75), 0.5);
      const lift = this.turnTo(name, at, to, m.grain);
      this.roll(p, at, cause, [this.bass, this.hand[0]!, this.hand[1]!, this.hand[2]!], this.key.midi(to, this.chord), 0.6, 0.05, lift, 0.7);
      p.step = to;
      p.fresh = true;
      p.breath = 0.32;
      return;
    }
    // The rest of the title: the chord again, plainly, a note at a time.
    const to = settle(this.chord, p.step + (m.grain > 0.45 ? 2 : -2));
    this.sound(p, at, cause, to, 0.5, { lift: null, bass: false, under: 1, spread: 0.03 });
    p.fresh = true;
  }

  /** One small figure an item: down in the left hand, up in the right, a step along. */
  private itemStarts(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    if (from !== "list") {
      p.item = 0;
      p.stairs = p.r() < 0.6 ? "down" : "up";
      // Room above for going down, room below for going up.
      const down = p.stairs === "down";
      p.top = this.centre(p) + (down ? 5 : 0);
      while (mod7(p.top) !== (down ? 2 : 4) || this.key.midi(p.top) > (down ? 82 : 74)) p.top -= 1;
      if (this.key.midi(p.top) < 65) p.top += 7;
    }
    p.fresh = false;
    if (m.level > 1) {
      // An item inside an item: the same figure, small, without the left hand.
      const to = settle(this.chord, p.step + 2, 0.5);
      this.sound(p, at, cause, to, 0.46, { lift: null, bass: false, under: 1, spread: 0.05 });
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

  /** After a long silence mid-thought: the same note again, then on. */
  private pickUp(p: Player, m: Stroke, at: number, cause: number): void {
    const lift = mask(this.key, this.chord);
    this.trace?.(at, "picks up");
    this.turned = at;
    p.since = Math.max(p.since, at - 1);
    this.roll(p, at, cause, [this.bass, this.hand[1]!, this.hand[2]!], this.key.midi(p.step, this.chord), 0.5, 0.06, lift, 1.2);
    if (m.opens) p.fresh = true;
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
    const lines = Math.min(1, p.line / 120);
    const base = m.lines > 0 || m.begins ? 0.13 + 0.32 * lines : 0.5 + 0.8 * lines;
    return Math.max(base, this.gap(p, total) * 0.8);
  }

  private code(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    // Five notes that agree with everything. The indent picks one.
    const ladder = [2, 4, 5, 7, 8, 9];
    const enters = from !== "code";
    if (enters) p.line = 0;
    if (enters || (p.line % 8 === 7 && at - this.turned > 1.8)) {
      const name = enters ? "I/3" : this.chord.name.startsWith("IV") ? "vi" : this.chord.name.startsWith("vi") ? "I/5" : "IV";
      const lift = this.turnTo(name, at, 7, 0);
      const tenor = this.bass < 45 ? this.bass + 12 : this.bass;
      this.note(p, at + 0.02, cause, tenor, 0.3, "bass", { dry: 1, lift: 0.35, keep: enters ? 0 : lift }, 0.42);
    }
    p.line += Math.max(1, m.lines);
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
    if (k % 5 === 0) this.note(p, at, cause, this.bass, 0.33 + 0.04 * m.grain, "bass", hint);
    else {
      const to = settle(this.chord, low + this.idea[(k - 1) % 5 % 4]!, 0, [this.chord.bass, ...this.chord.want]);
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
      const head = this.idea[1]! > 0 ? [to + up, to + up + (mi ? 2 : 4)] : [to + up + (mi ? 2 : 4), to + up];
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
