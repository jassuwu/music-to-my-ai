import type { Composer, Damp, End, Gesture, Note, ReplyEvent, Role, Scene, Stroke } from "../../core/types";
import { join } from "../../music/gather";
import { pick, rng, wobble, type Rng } from "../../music/rng";
import { A, B, S, T, X } from "./reeds";
import { CHORDS, GOES, IDEAS, Key, leans, mod12, mod7, pure, RANGES, RESTS, tuning, voice, type Chord } from "./theory";

/**
 * Four clarinets reading a reply together off one stand.
 *
 * Every piece of text is one breath, and a breath does one thing: somebody
 * moves. When the harmony turns, whoever can be late is late: they hang on to
 * their old note, which now leans on the others, and the next breath lets them
 * down by a step. So there's nearly always something that has to happen next,
 * and it's the text that makes it happen.
 *
 * Plain tonic with its root in the bass is kept for the end of the reply.
 */

const TIGHT = 0.14;
const SAME = 0.045;
const PAUSE = 0.014;
const LATE = 0.1;
const BUSY = 6;
const AHEAD = 0.011;

/** The last chord: held up on what's left in the lungs, and let go one at a time. */
const LAST = { keep: 0.64, over: 1.5 };
const STAY = [3.5, 2.3, 2.7, 3.1];

interface Owed {
  readonly chair: number;
  readonly to: number;
  readonly since: number;
}

class Player {
  scene: Scene;
  begun = false;
  over = false;
  held: Stroke | null = null;
  due = Infinity;
  cause = 0;
  lastOnset = -9;
  heard = -9;
  busy = -9;
  breath = 0;
  closes = false;
  readonly onsets = new Float64Array(BUSY).fill(-9);
  beat = 0;
  place: Stroke["place"] | "" = "";
  usual = 24;
  /** The largest single piece in what's about to be played. Ten small ones aren't a lump. */
  piece = 0;
  landed = -9;
  pace = 0.15;
  // The tune.
  step = 3;
  lead = -9;
  start = 3;
  tune: number[] = [];
  said = 0;
  since = -9;
  phrase = 0;
  paragraph = 0;
  fresh = true;
  way = 1;
  asking = false;
  leansUp = false;
  // Lists, code, tables, thinking.
  item = 0;
  up = false;
  floor = 0;
  line = 0;
  row = 0;
  muse = 0;
  mine = 0;
  /** How many are playing, and whether the tenor came in before the alto. */
  size = 2;
  low = false;
  /** The tune is down in the chalumeau, and nobody's above it. */
  dark = false;
  constructor(readonly id: string, scene: Scene, readonly r: Rng) {
    this.scene = scene;
  }
}

export class BreathComposer implements Composer {
  private readonly players = new Map<string, Player>();
  private later: Gesture[] = [];
  private count = 0;
  private r: Rng;
  // What everyone shares.
  private home = 0;
  private key = new Key(0);
  private conversation = NaN;
  private house = 0;
  private chord: Chord = CHORDS.I!;
  private readonly past: string[] = [];
  private turned = -9;
  private idea: readonly number[] = IDEAS[0]!;
  /** Whose choir the four parts are in. */
  private owner = "";
  private readonly hand: (number | null)[] = [null, null, null, null];
  private readonly cents = [0, 0, 0, 0];
  /** What each is really playing, as a piano would name it. A step means something else after a change of key. */
  private readonly pitch = [0, 0, 0, 0];
  private readonly moved = [-9, -9, -9, -9];
  private lean = 0;
  private owed: Owed[] = [];
  /** An inner part half way through a third. */
  private through: { chair: number; to: number } | null = null;
  private echo = 0;
  /** The fifth chair, the one that reads code, is still holding something. */
  private extra = false;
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

  private release(p: Player, now: number): void {
    if (!p.held || now < p.due) return;
    const s = p.held;
    const at = p.due;
    p.held = null;
    p.due = Infinity;
    this.play(p, s, at, p.cause);
  }

  private handOver(now: number): Gesture[] {
    if (this.later.length === 0) return [];
    const out: Gesture[] = [];
    const keep: Gesture[] = [];
    for (const g of this.later) (g.at <= now + AHEAD ? out : keep).push(g);
    this.later = keep;
    return out.sort((a, b) => a.at - b.at);
  }

  /** Seconds between breaths. They get longer as the reply does. */
  private gap(p: Player, total: number): number {
    const x = total / 150;
    const age = 0.19 + 0.15 * (1 - Math.exp(-x / 18)) + 0.6 * (1 - Math.exp(-x / 150));
    return age * (1 + 2.1 * (1 - p.scene.near)) * (1 + 1.2 * p.scene.tired) * (1 + 0.35 * (p.scene.voices - 1));
  }

  private stroke(p: Player, s: Stroke): void {
    const now = s.at;
    const quiet = now - p.heard;
    p.heard = now;
    p.usual += (Math.min(200, s.chars) - p.usual) * 0.08;
    p.pace += (Math.min(0.4, quiet) - p.pace) * 0.15;
    const asking = s.asking && (s.place === "prose" || s.place === "list" || s.place === "quote");
    if (asking && !p.asking) this.lift(p);
    p.asking = asking;

    // Whatever lands in the same instant is one thing, and if it's a lot, a lump.
    const together = p.held !== null && now - p.landed < 0.005;
    const crowd = together && p.piece + s.chars >= 75;
    // The end of a paragraph still waiting for its breath when the next opens.
    if (p.held && !crowd && s.opens && p.place === "prose" && ends(p.held)) {
      const h = p.held;
      const cause = p.due < Infinity ? p.cause : now;
      p.held = null;
      p.due = Infinity;
      p.closes = true;
      this.play(p, h, Math.max(now, Math.min(now + LATE, p.lastOnset + 0.1)), cause);
    }
    p.piece = together ? p.piece + s.chars : Math.max(p.held ? p.piece : 0, s.chars);
    p.landed = now;
    const m: Stroke = p.held ? { ...join(p.held, s), at: now } : s;

    // One piece that ends a paragraph and opens another is one breath.
    if (p.begun && !crowd && now - p.lastOnset < SAME && s.opens && s.place === "prose" && (p.place === "prose" || p.place === "heading") && s.chars < 120) {
      p.place = "prose";
      p.fresh = true;
      p.held = null;
      p.due = Infinity;
      return;
    }

    const matters = this.matters(p, m);
    const must = matters && (m.opens || m.stop === "question" || s.chars >= 110 || crowd);
    let need = must ? TIGHT : matters ? TIGHT * (1.2 + 1.6 * (1 - p.scene.near) + p.scene.tired) : Math.max(this.gap(p, s.total), p.breath);
    if (matters) need = Math.max(need, p.breath * (must ? 0.45 : 0.85));
    if (m.place === "thinking") need = 1.05 + 0.6 * p.scene.tired + 0.5 * ((s.grain * 7) % 1) + 0.6 * (1 - p.scene.near);
    if (m.place === "tool") need = 0.6 + 0.4 * (1 - p.scene.near);
    if (m.place === "code") need = this.codeGap(p, m, s.total);
    let open = Math.max(p.lastOnset + need, p.busy, p.onsets[(p.beat + (must ? 0 : 1)) % BUSY]! + 1);
    if (must) open = Math.max(p.lastOnset + SAME, Math.min(open, now + LATE));
    if (now >= open || p.lastOnset < 0) {
      if (m.stop === "sentence" && m.past <= 2 && m.place === "prose" && p.begun) {
        // Is it the last of its paragraph? The next piece may say so at once.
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
    const soon = p.due < Infinity || (open - now < 0.09 && p.pace > 0.06);
    p.due = matters && (must || soon) ? Math.min(p.due, open) : Infinity;
  }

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
      if (seed !== this.conversation) {
        const bright = Math.cos(((scene.hour - 10) / 24) * 2 * Math.PI);
        const fifths = Math.round(bright * 2 - 1 + ((Math.imul(seed | 0, 48271) >>> 3) % 4) - 1.5);
        this.home = mod12(fifths * 7);
        this.conversation = seed;
      }
      this.key = new Key(this.home);
      this.house = 0;
      this.idea = pick(r, IDEAS);
      this.chord = CHORDS.I!;
      this.past.length = 0;
      this.turned = -9;
      this.lean = 0;
      this.empty();
      this.trace?.(0, `key ${this.home} idea ${this.idea.join(" ")}`);
    }
    return p;
  }

  private empty(): void {
    this.owner = "";
    this.hand.fill(null);
    this.owed = [];
    this.through = null;
  }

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

  /** The four parts change hands. The new choir comes in on what the old one was holding. */
  private take(p: Player, at: number, cause: number): void {
    if (this.owner === p.id) return;
    if (this.owner !== "") this.later.push({ type: "damp", stream: this.owner, at, over: 1.1, cause });
    this.owner = p.id;
    this.hand.fill(null);
    this.owed = [];
    this.through = null;
    this.extra = false;
  }

  private centre(p: Player): number {
    return this.key.step(71) + Math.round(Math.min(2, p.paragraph * 0.4) * (this.house % 2 ? 1 : 0.5)) + (p.dark ? -5 : 0);
  }

  // ---------------------------------------------------------------- harmony

  /** Where to go from here, with this note on top. */
  private next(p: Player, tune: number, landing: boolean, asking = false, holds = false): Chord {
    const from = GOES[this.chord.name] ?? GOES.vi!;
    const names: string[] = [];
    const odds: number[] = [];
    const last = this.past[this.past.length - 1];
    for (const name of new Set([...Object.keys(from), ...(landing ? Object.keys(RESTS) : [])])) {
      const c = CHORDS[name]!;
      if (name === this.chord.name || (c.root === this.chord.root && !landing)) continue;
      let w = from[name] ?? 0.4;
      if (landing) w *= RESTS[name] ?? 0.05;
      if (asking) w *= c.root === 4 ? 2 : c.root === 3 || c.root === 1 ? 1.5 : 0.5;
      const k = c.tones.indexOf(mod7(tune));
      // A note that's being held may belong, or it may lean and come down.
      w *= holds && this.hangs(c, [S]) ? 1.6 : k < 0 ? 0.02 : k > 2 ? 0.45 : k === 1 ? 1.4 : 1;
      // Not the way it went last time.
      for (let i = 1; i < this.past.length; i++) if (this.past[i] === name && this.past[i - 1] === last) w *= 0.35;
      if (last === name) w *= 0.3;
      if (this.hangs(c)) w *= 3;
      names.push(name);
      odds.push(w);
    }
    return CHORDS[pick(p.r, names, odds)]!;
  }

  /** Is anybody holding a note that would lean over this chord's bass? */
  private hangs(chord: Chord, who: readonly number[] = [S, A, T]): boolean {
    const bass = this.key.midi(chord.bass, chord);
    return who.some((c) => {
      const h = this.hand[c];
      if (h === null || h === undefined || !chord.tones.slice(0, 3).includes(mod7(h - 1))) return false;
      return [2, 5, 10, 11].includes(mod12(this.pitch[c]! - bass));
    });
  }

  /**
   * Turn the harmony. The bass goes first, whoever has to move goes with it,
   * and one part may stay behind to lean. Returns how long that takes.
   */
  private turn(p: Player, at: number, cause: number, chord: Chord, tune: number, o: { vel: number; parts: readonly boolean[]; late?: number; spread?: number; deep?: boolean; last?: number; final?: boolean; anew?: boolean }): number {
    this.take(p, at, cause);
    const { key } = this;
    // Whoever was still leaning is counted as having come down.
    const from = o.anew ? [null, null, null, null] : [...this.hand];
    if (!o.anew) for (const w of this.owed) from[w.chair] = w.to;
    // A tune this low has nobody between it and the tenor.
    const parts = o.parts.map((on, c) => on && !(c === A && key.midi(tune, chord) < 64));
    const to = voice(key, chord, from, tune, parts);
    if (o.deep && key.midi(to[B]! - 7) >= 33) to[B] = to[B]! - 7;
    this.trace?.(at, `${this.chord.name} > ${chord.name}`);
    this.past.push(this.chord.name);
    if (this.past.length > 6) this.past.shift();
    this.chord = chord;
    this.turned = at;
    this.owed = [];
    this.through = null;

    const goes: number[] = [];
    const stays: number[] = [];
    let leave = 0;
    const floor = parts[B] ? to[B]! : Math.min(...to.filter((_, i) => parts[i]));
    let late = -1;
    for (const c of [S, A, T]) {
      const was = this.hand[c];
      if (o.anew || late >= 0 || !parts[c] || was === null || was === undefined) continue;
      if (this.pitch[c] === key.midi(was) && leans(key, chord, was, to[c]!, floor, to.filter((_, i) => i !== c && parts[i]))) late = c;
    }
    for (const c of [B, T, A, S]) {
      const was = this.hand[c]!;
      if (!parts[c]) {
        if (was !== null) leave |= 1 << c;
        this.hand[c] = null;
      } else if (c === late) this.owed.push({ chair: c, to: to[c]!, since: at });
      else if (was === to[c] && this.pitch[c] === key.midi(was, chord)) stays.push(c);
      else goes.push(c);
    }
    // At the very end everybody breathes, so that everybody can stop.
    if (o.final || o.anew) goes.push(...stays.splice(0));
    // Nobody had to move: breathe on the bottom note.
    if (goes.length === 0) goes.push(stays.shift() ?? late);
    const held = [...stays, ...(late >= 0 ? [late] : [])].filter((c) => this.hand[c] !== null);
    this.lean = tuning(key, chord, held.map((c) => ({ step: this.hand[c]!, cents: this.cents[c]! })));
    if (this.extra) leave |= 1 << X;
    this.extra = false;
    const hint: Record<string, number> = leave ? { leave } : {};
    for (const c of held) {
      this.cents[c] = this.lean + pure(key, chord, this.hand[c]!);
      hint[`t${c}`] = key.midi(this.hand[c]!, chord) + this.cents[c]! / 100;
    }
    if (late >= 0) {
      hint.press = 1 << late;
      this.trace?.(at, `late ${"SATB"[late]}`);
    }
    let t = at;
    const spread = o.spread ?? 0.03;
    goes.forEach((c, i) => {
      const vel = c === S ? o.vel : c === B ? o.vel * 0.72 : o.vel * 0.6;
      if (o.final) this.blow(p, t, cause, c, to[c]!, vel, { ...(i === 0 ? hint : {}), ...LAST }, o.last, STAY[c]! - (t - at));
      else this.blow(p, t, cause, c, to[c]!, vel, i === 0 ? hint : {}, o.last);
      t += spread * (0.8 + 0.4 * p.r());
    });
    if (goes.includes(S)) {
      p.step = to[S]!;
      p.lead = at;
    }
    if (late >= 0 && o.late !== undefined) this.resolve(p, at + o.late, cause, o.final ? STAY[late]! - o.late : Infinity);
    this.onset(p, at, t - at);
    return t - at;
  }

  /** Down a step, softer than it leaned. */
  private resolve(p: Player, at: number, cause: number, stay = Infinity): void {
    const w = this.owed.shift()!;
    const vel = w.chair === S ? 0.5 : 0.42;
    if (stay < Infinity) this.blow(p, at, cause, w.chair, w.to, vel + 0.06, LAST, 5.5, stay);
    else this.blow(p, at, cause, w.chair, w.to, vel);
    if (w.chair === S) {
      p.step = w.to;
      p.lead = at;
    }
  }

  /** Somewhere new, turning on a note that stays where it is. */
  private newHouse(p: Player, at: number): void {
    this.house += 1;
    const top = this.hand[S] ?? this.hand[A] ?? p.step;
    const pivot = this.hand[S] !== null ? this.pitch[S]! : this.hand[A] !== null ? this.pitch[A]! : this.key.midi(top, this.chord);
    let tonic = this.home;
    if (this.house % 2 === 1) {
      // The note on top becomes the root, third or fifth of somewhere else.
      const away = (t: number): number => {
        const f = mod12((t - this.home) * 7);
        return Math.min(f, 12 - f);
      };
      const ways = [0, 4, 7].map((d) => mod12(pivot - d)).filter((t) => away(t) >= 1 && away(t) <= 4);
      tonic = ways.length ? pick(p.r, ways) : mod12(this.home + pick(p.r, [5, 7, 3]));
    }
    const old = this.hand.map((s, i) => (s === null ? null : this.pitch[i]!));
    this.key = new Key(tonic);
    old.forEach((m, i) => (this.hand[i] = m === null ? null : this.key.step(m)));
    p.step = this.key.step(pivot);
    this.trace?.(at, `house ${this.house}: ${tonic}`);
  }

  // ---------------------------------------------------------------- the tune

  private plan(p: Player): void {
    const c = this.centre(p);
    const { idea } = this;
    const k = p.phrase++;
    const mid = c - Math.round((Math.max(...idea) + Math.min(...idea)) / 2);
    const near = Math.max(mid - 2, Math.min(mid + 2, p.step));
    const from = k === 0 ? this.settle(near) : Math.abs(p.start - near) > 3 ? near : p.start;
    let line: number[];
    if (p.asking) {
      const low = Math.min(p.step, c + 1);
      line = [low, low + 1, low + 2, low + 3, low + 4];
    } else if (k % 4 === 0) {
      line = idea.map((s) => from + s);
      if (p.paragraph > 1 && p.r() < 0.5) line = line.slice(0, 4);
    } else if (k % 4 === 1) {
      const by = from > c ? -1 : p.r() < 0.6 ? 1 : 2;
      line = idea.map((s) => from + by + s);
      if (p.r() < 0.4) line = [...line, line[4]! - 1];
    } else if (k % 4 === 2) {
      const head = idea.slice(0, 3);
      line = [...head.map((s) => c - 1 + s), ...head.map((s) => c + s), c + 3, c + 2];
    } else {
      const top = Math.max(p.step, c + 2);
      line = [...idea.slice(0, 4).map((s) => top - s), top - 4];
    }
    let by = 0;
    while (this.key.midi(Math.max(...line) + by) > (p.dark ? 72 : 79)) by -= 1;
    while (this.key.midi(Math.min(...line) + by) < (p.dark ? 57 : 64)) by += 1;
    line = line.map((s) => s + by);
    p.start = line[0]!;
    p.tune = line;
    p.said = 0;
    p.since = -9;
    this.trace?.(p.heard, `phrase ${["said", "moved", "climbs", "answers"][k % 4]}: ${line.join(" ")}`);
  }

  private lift(p: Player): void {
    // It needs somewhere to climb to, so it may have to take a breath lower down.
    const from = Math.min(p.step + 1, this.key.step(p.dark ? 62 : 69));
    p.tune = [from, from + 1, from + 2, from + 3, from + 4];
    p.said = 0;
    p.leansUp = true;
  }

  /** Where the tune goes now, before the harmony has had its say. */
  private wants(p: Player): number {
    const c = this.centre(p);
    let to: number;
    if (p.said < p.tune.length) to = p.tune[p.said++]!;
    else {
      if (p.step > c + 3) p.way = -1;
      else if (p.step < c - 3) p.way = 1;
      to = p.step + p.way;
      if (p.r() < 0.3) p.way = -p.way;
    }
    if (to === p.step) to += p.asking ? 1 : p.step > c ? -1 : 1;
    if (Math.abs(to - p.step) > 4) to = p.step + Math.sign(to - p.step) * 3;
    while (this.key.midi(to) > (p.dark ? 73 : 80)) to -= 2;
    while (this.key.midi(to) < (p.dark ? 57 : 63)) to += 2;
    return to;
  }

  /** The nearest place in this chord. */
  private settle(near: number, way = 0, chord = this.chord, was = near): number {
    let best = near;
    let cost = Infinity;
    for (let s = near - 4; s <= near + 4; s++) {
      const k = chord.tones.indexOf(mod7(s));
      const m = this.key.midi(s, chord);
      if (k < 0 || m < 56 || m > 81) continue;
      const v = Math.abs(s - near) + (k > 2 ? 0.6 : 0) - 0.7 * way * Math.sign(s - near) + 0.35 * Math.abs(s - was) + (s === was ? 0.7 : 0);
      if (v < cost) [cost, best] = [v, s];
    }
    return best;
  }

  /** Would this note grind on somebody who's holding? */
  /** The nearest note to the one it wanted that nobody minds, up or down. */
  private beside(p: Player, want: number): number {
    let best = p.step;
    let cost = Infinity;
    for (let s = p.step - 4; s <= p.step + 4; s++) {
      const m = this.key.midi(s, this.chord);
      if (m < (p.dark ? 57 : 63) || m > 79 || this.grinds(S, s)) continue;
      const v = Math.abs(s - want) + 0.5 * Math.abs(s - p.step) + (s === p.step ? 1.5 : 0) + (this.chord.tones.includes(mod7(s)) ? 0 : 1);
      if (v < cost) [cost, best] = [v, s];
    }
    return best;
  }

  private grinds(chair: number, step: number): boolean {
    const m = this.key.midi(step, this.chord);
    return this.hand.some((h, c) => {
      if (h === null || c === chair) return false;
      const gap = Math.abs(m - this.pitch[c]!);
      return gap < 2 || gap === 13;
    });
  }

  // ------------------------------------------------------------------ playing

  private play(p: Player, m: Stroke, at: number, cause: number, quiet = 0): void {
    // Whatever was promised for a moment from now happens now, before this does.
    for (const g of this.later) if (g.stream === p.id && g.type === "note" && g.at > at) (g as { at: number }).at = Math.max(g.cause, at);
    const from = p.place;
    p.place = m.place;
    if (m.place === "thinking" || m.place === "tool") return this.think(p, m, at, cause, from);
    if (!p.begun || from === "thinking" || from === "tool") {
      const first = !p.begun;
      p.begun = true;
      return this.open(p, m, at, cause, first);
    }
    if (!this.leads(p)) return this.accompany(p, m, at, cause);
    if (m.place === "code") return this.code(p, m, at, cause, from);
    if (m.place === "table") return this.table(p, m, at, cause, from);
    if (m.opens) p.fresh = true;
    const chain = m.place === "list" && m.opens && m.chars < 260;
    const heavy = !chain && p.piece >= 110 && p.piece > p.usual * 2.2;
    if (this.owner !== p.id || ((this.hand[S] === null || from === "code") && !heavy)) return this.enter(p, m, at, cause);
    if (heavy) return this.lump(p, m, at, cause);
    if (m.place === "heading") return this.heading(p, m, at, cause);
    if (m.place === "list" && m.opens) return this.itemStarts(p, m, at, cause, from);
    if (quiet > 2.2) return this.pickUp(p, m, at, cause);
    this.prose(p, m, at, cause);
  }

  /**
   * Who's playing. A paragraph starts with two and the others come in one at a
   * time, a chord apart, so there's always been less a moment ago.
   */
  private parts(p: Player, more = 1): boolean[] {
    const most = p.scene.near < 0.35 || p.scene.tired > 0.75 ? 3 : 4;
    p.size = Math.min(most, p.size + more);
    if (p.dark) return [true, false, true, p.size > 2];
    const [first, then] = p.low ? [T, A] : [A, T];
    const out = [true, false, false, false];
    out[first!] = true;
    if (p.size > 2) out[p.low || most === 3 ? B : then!] = true;
    if (p.size > 3) out[A] = out[T] = out[B] = true;
    return out;
  }

  private prose(p: Player, m: Stroke, at: number, cause: number): void {
    const asks = m.stop === "question";
    const lands = asks || (m.stop === "sentence" && !(m.asking && m.begins));
    const closes = p.closes;
    p.closes = false;
    const age = at - this.turned;
    const slow = this.gap(p, m.total);
    const last = 1 + slow * 2;
    let thins = false;
    if (p.fresh) {
      p.fresh = false;
      p.paragraph += 1;
      p.phrase = p.paragraph % 3 === 0 ? 1 : 0;
      thins = p.paragraph > 1;
      p.size = 2;
      p.low = p.r() < 0.45;
      p.dark = m.place === "quote" || (!p.dark && p.paragraph > 1 && p.r() < 0.34);
      this.plan(p);
    } else if (p.said >= p.tune.length && m.begins) this.plan(p);
    if (p.since < 0) p.since = at;

    if (asks || (lands && (closes || (p.said >= 3 && at - p.since > 1.4)))) {
      let to = p.step + (asks ? 1 : -1);
      if (asks) while (this.key.midi(to) > 75) to -= 1;
      const chord = asks ? CHORDS.V! : age > 0.6 ? this.next(p, to, true) : this.chord;
      to = this.settle(to, asks ? 1 : -1, chord);
      this.trace?.(at, asks ? "asks" : closes ? "closes" : "lands");
      if (chord !== this.chord) this.turn(p, at, cause, chord, to, { vel: 0.66, parts: this.parts(p), late: 0.3, last: closes ? 0.6 : 0.8 });
      else {
        this.blow(p, at, cause, S, to, 0.62, this.room(p, at, cause, to), closes ? 0.6 : 0.8);
        p.step = to;
        p.lead = at;
        this.onset(p, at);
      }
      this.plan(p);
      p.breath = Math.min(0.9, (closes ? 0.42 : 0.34) + slow * 0.8);
      return;
    }

    const heavy = m.chars > p.usual * 1.45;
    const clause = m.stop === "clause";
    const wait = m.asking ? 0.3 : lands || m.begins ? 0.45 : clause || heavy ? 0.55 : 0.75 + 0.35 * m.grain;
    // A tune that's leaning can only go one way, and that isn't on.
    const stuck = this.owed.some((w) => w.chair === S);
    const sings = !stuck && at - p.lead > wait + slow * 0.6;
    const thin = 1 + 0.6 * (1 - p.scene.near) + 0.5 * p.scene.tired;
    const due = (p.leansUp ? 0.6 : lands ? 1.1 : m.begins || clause ? 1.35 + slow : 2.2 + slow * 2) * thin;
    const leaning = this.owed.length > 0 && at - this.owed[0]!.since > 0.24;

    // The tune wants a note this chord hasn't got: then it's time for another chord.
    const ahead = p.tune[p.said];
    const pulls = sings && !leaning && age > 0.85 * thin && ahead !== undefined && !this.chord.tones.includes(mod7(ahead)) && (Math.abs(ahead - p.step) !== 1 || m.begins || clause);
    if (thins || pulls || (age > due && !leaning)) {
      p.leansUp = false;
      const sung = sings || thins ? this.wants(p) : p.step;
      const holds = !sings && !thins && !m.asking;
      const chord = this.next(p, sung, false, m.asking, holds);
      const to = holds && this.hangs(chord, [S]) ? sung - 1 : chord.tones.includes(mod7(sung)) ? sung : this.settle(sung, m.asking ? 1 : 0.5 * Math.sign(sung - p.step), chord, p.step);
      this.turn(p, at, cause, chord, to, { vel: 0.64, parts: this.parts(p, thins ? 0 : 1), last });
    } else if (leaning) {
      this.resolve(p, at, cause);
      this.onset(p, at);
    } else if (sings) this.sing(p, m, at, cause, last);
    else this.inner(p, m, at, cause, last);
    if (lands || clause) p.breath = slow * 1.3;
  }

  private sing(p: Player, m: Stroke, at: number, cause: number, last: number): void {
    let to = this.wants(p);
    const way = Math.sign(to - p.step) || 1;
    const strong = m.begins || m.stop === "clause" || m.stop === "sentence";
    if ((strong || Math.abs(to - p.step) > 1 || this.grinds(S, to)) && !this.chord.tones.includes(mod7(to))) to = this.settle(to, way * 0.5, this.chord, p.step);
    if (this.grinds(S, to)) to = this.beside(p, to);
    const peak = p.tune.length > 0 && to >= Math.max(...p.tune);
    this.blow(p, at, cause, S, to, 0.6 + (peak ? 0.08 : 0) + (m.begins ? 0.05 : 0), this.room(p, at, cause, to), last);
    p.step = to;
    p.lead = at;
    this.onset(p, at, 0.03);
  }

  /** The tune is coming down on top of somebody. They move over, or stop. */
  private room(p: Player, at: number, cause: number, to: number): Record<string, number> {
    const top = this.key.midi(to, this.chord);
    let leave = 0;
    for (const c of [A, T]) {
      const h = this.hand[c];
      if (h === null || h === undefined || top - this.pitch[c]! >= 3) continue;
      let put = false;
      for (let s = h - 1; s >= h - 5 && !put; s--) {
        const m = this.key.midi(s, this.chord);
        if (top - m < 3 || m < RANGES[c]!.low || !this.chord.tones.includes(mod7(s)) || this.grinds(c, s)) continue;
        if (c === A && this.hand[T] !== null && m - this.pitch[T]! < 3) continue;
        if (this.hand[B] !== null && m - this.pitch[B]! < 5) continue;
        this.blow(p, at + 0.02, cause, c, s, 0.34);
        put = true;
      }
      if (!put) {
        this.hand[c] = null;
        leave |= 1 << c;
      }
      this.owed = this.owed.filter((w) => w.chair !== c);
      if (this.through?.chair === c) this.through = null;
    }
    return leave ? { leave } : {};
  }

  /** What most of the words are: somebody in the middle moves, or breathes. */
  private inner(p: Player, m: Stroke, at: number, cause: number, last: number): void {
    const loud = 0.34 + Math.min(0.08, (m.chars / p.usual - 1) * 0.04);
    if (this.through) {
      const { chair, to } = this.through;
      this.through = null;
      if (this.hand[chair] !== null && !this.grinds(chair, to)) {
        this.blow(p, at, cause, chair, to, loud, {}, last);
        return this.onset(p, at);
      }
    }
    const chairs = [A, T].filter((c) => this.hand[c] !== null).sort((a, b) => this.moved[a]! - this.moved[b]!);
    const wish = Math.sign(this.idea[(this.echo % 4) + 1]! - this.idea[this.echo % 4]!);
    let best: { chair: number; to: number; via?: number } | null = null;
    let cost = 1.35 + 0.5 * m.grain;
    chairs.forEach((chair, i) => {
      const now = this.hand[chair]!;
      for (const d of [-2, -1, 1, 2]) {
        const to = now + d;
        const midi = this.key.midi(to, this.chord);
        const range = RANGES[chair]!;
        if (midi < range.low || midi > range.high || !this.chord.tones.includes(mod7(to))) continue;
        if (this.grinds(chair, to) || !this.fits(chair, to)) continue;
        let v = Math.abs(d) * 0.35 + i * 0.4 + p.r() * 0.6 - (Math.sign(d) === wish ? 0.3 : 0);
        const via = Math.abs(d) === 2 && !this.grinds(chair, now + d / 2) ? now + d / 2 : undefined;
        if (via !== undefined) v -= 0.4;
        if (v < cost) {
          cost = v;
          best = via === undefined ? { chair, to } : { chair, to, via };
        }
      }
    });
    const move = best as { chair: number; to: number; via?: number } | null;
    if (move) {
      this.echo += 1;
      if (move.via !== undefined) this.through = { chair: move.chair, to: move.to };
      this.blow(p, at, cause, move.chair, move.via ?? move.to, loud, {}, last);
    } else {
      // Nobody has anywhere better to be. The same note, breathed on again.
      const chair = chairs[Math.floor(m.grain * chairs.length)] ?? S;
      this.blow(p, at, cause, chair, this.hand[chair]!, loud, {}, last);
    }
    this.onset(p, at);
  }

  /** Still in order from top to bottom, with room between. */
  private fits(chair: number, step: number): boolean {
    const m = this.key.midi(step, this.chord);
    for (let c = 0; c < 4; c++) {
      const h = this.hand[c];
      if (h === null || h === undefined || c === chair) continue;
      const gap = c < chair ? this.pitch[c]! - m : m - this.pitch[c]!;
      if (gap < 3) return false;
      if (Math.abs(c - chair) === 1 && c !== B && chair !== B && gap > 14) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ beginnings

  /** The lid. A bare fifth, low to high, and the tune on top of it. */
  private open(p: Player, m: Stroke, at: number, cause: number, first: boolean): void {
    if (!this.leads(p)) return this.accompany(p, m, at, cause);
    if (m.place === "code") return this.code(p, m, at, cause, "");
    if (m.place === "table") return this.table(p, m, at, cause, "");
    p.paragraph = 1;
    p.fresh = m.place === "heading";
    p.phrase = 0;
    p.step = this.centre(p);
    this.chord = CHORDS.I!;
    this.plan(p);
    const to = this.settle(p.tune[p.said++]!);
    this.trace?.(at, "opens");
    // Sometimes all three, sometimes the tune and one other, close or wide.
    const way = first ? p.r() : 0;
    p.low = way > 0.7;
    p.size = way < 0.4 ? 3 : 2;
    const parts = [true, way < 0.7, way < 0.4 || way >= 0.7, false];
    this.turn(p, at, cause, CHORDS.I!, to, { vel: first ? 0.72 : 0.78, parts, spread: 0.055, last: 2 });
    p.since = at;
    p.breath = 0.16;
    if (m.place === "list") {
      p.item = 0;
      p.fresh = false;
    }
  }

  /** Coming in when somebody else had the parts, or after code. */
  private enter(p: Player, m: Stroke, at: number, cause: number): void {
    const c = this.centre(p);
    if (p.fresh || p.tune.length === 0) {
      p.fresh = false;
      p.paragraph += 1;
      this.plan(p);
    }
    const chord = this.next(p, c, false, m.asking);
    const to = this.settle(p.tune[p.said] ?? c, 0, chord);
    p.said += 1;
    p.since = at;
    this.trace?.(at, "enters");
    if (m.place === "list" && m.opens) return this.itemStarts(p, m, at, cause, "");
    this.turn(p, at, cause, chord, to, { vel: 0.64, parts: [true, true, true, false], spread: 0.045, last: 2 });
  }

  private heading(p: Player, m: Stroke, at: number, cause: number): void {
    if (m.opens) {
      this.newHouse(p, at);
      p.dark = false;
      p.paragraph = 0;
      const chord = CHORDS.I!;
      const to = this.settle(p.step, 0, chord);
      p.size = 3;
      this.turn(p, at, cause, chord, to, { vel: 0.66, parts: [true, true, true, false], spread: 0.05, last: 2.2 });
      p.fresh = true;
      p.breath = 0.3;
      return;
    }
    const to = this.settle(p.step + (m.grain > 0.45 ? 2 : -2), m.grain > 0.45 ? 1 : -1);
    this.blow(p, at, cause, S, to, 0.6);
    p.step = to;
    p.lead = at;
    p.fresh = true;
    this.onset(p, at);
  }

  /** A great deal at once: everybody, from the floor up. */
  private lump(p: Player, m: Stroke, at: number, cause: number): void {
    p.fresh = false;
    const asks = m.stop === "question";
    const size = Math.min(1, Math.log2(m.chars / 110) / 4);
    // A question leaves itself somewhere to go.
    let to = asks ? Math.min(p.step + 2, this.key.step(74)) : p.step + (m.grain > 0.5 ? 2 : -2);
    const chord = asks ? CHORDS.V! : this.next(p, to, true);
    to = this.settle(to, 0, chord);
    this.trace?.(at, `lump ${m.chars}`);
    this.turn(p, at, cause, chord, to, { anew: true, vel: 0.74 + 0.18 * size, parts: [true, true, true, true], spread: 0.065, deep: true, last: 2.6 });
    this.plan(p);
    p.breath = 0.5 + 0.35 * size;
  }

  private pickUp(p: Player, m: Stroke, at: number, cause: number): void {
    this.trace?.(at, "picks up");
    if (m.opens) p.fresh = true;
    p.since = Math.max(p.since, at - 1);
    this.turned = at;
    let t = at;
    for (const c of [B, T, A, S]) {
      const h = this.hand[c];
      if (h === null || h === undefined) continue;
      this.blow(p, t, cause, c, h, c === S ? 0.6 : 0.42, {}, 2);
      t += 0.04 + 0.02 * p.r();
    }
    p.lead = at;
    this.onset(p, at, t - at);
  }

  /**
   * Thirds and sixths walking down the stairs with somebody a step behind, or
   * up them with somebody a step ahead: the oldest chain there is. An item is
   * one link.
   */
  private itemStarts(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    if (from !== "list") {
      p.item = 0;
      p.up = p.r() < 0.4;
      p.floor = this.key.step(p.up ? 45 : 54);
    }
    p.fresh = false;
    if (m.level > 1 && this.hand[S] !== null) {
      this.blow(p, at, cause, S, p.step + 1, 0.5);
      this.blow(p, at + 0.19, cause, S, p.step, 0.44);
      return this.onset(p, at, 0.2);
    }
    const n = p.item++;
    const b = p.floor + (p.up ? n % 7 : -(n % 7));
    const chord: Chord = { name: "chain", root: mod7(b + 5), bass: mod7(b), tones: [mod7(b + 5), mod7(b), mod7(b + 2)] };
    this.take(p, at, cause);
    this.trace?.(at, `item ${n + 1} (${m.ordinal})`);
    this.past.push(this.chord.name);
    this.chord = chord;
    this.turned = at;
    this.owed = [];
    this.through = null;
    const lean = b + (p.up ? 11 : 13);
    const top = b + 12;
    const hint: Record<string, number> = { leave: (1 << T) | (1 << X) };
    this.extra = false;
    this.hand[T] = null;
    const stays = this.hand[S] === lean;
    this.lean = tuning(this.key, chord, stays ? [{ step: lean, cents: this.cents[S]! }] : []);
    if (stays) {
      this.cents[S] = this.lean + pure(this.key, chord, lean);
      hint.t0 = this.key.midi(lean, chord) + this.cents[S]! / 100;
      hint.press = 1 << S;
    }
    const vel = 0.56 + Math.min(n, 2) * 0.03;
    this.blow(p, at, cause, B, b, vel * 0.85, hint, 2);
    this.blow(p, at + 0.012, cause, A, b + 9, vel * 0.7);
    if (!stays) this.blow(p, at + 0.05, cause, S, lean, vel);
    this.blow(p, at + 0.22 + 0.02 * p.r(), cause, S, top, vel + 0.04);
    p.step = top;
    p.lead = at + 0.22;
    this.onset(p, at, 0.23);
  }

  /** The other choirs: one clarinet each, inside the chord that's there. */
  private accompany(p: Player, m: Stroke, at: number, cause: number): void {
    if (this.owner === p.id) this.empty();
    const seat = p.scene.seat % 3;
    const c = this.key.step([71, 76, 57][seat]!);
    const strong = m.opens || m.stop === "sentence" || m.stop === "question";
    let to = p.mine || c;
    let best = Infinity;
    for (let s = c - 5; s <= c + 5; s++) {
      if (!this.chord.tones.includes(mod7(s)) || this.grinds(-1, s)) continue;
      const d = s - (p.mine || c);
      const v = Math.abs(Math.abs(d) - 1.4) + Math.abs(s - c) * 0.2 + (m.stop === "question" && d <= 0 ? 3 : 0) + p.r() * 0.5;
      if (v < best) [best, to] = [v, s];
    }
    p.mine = to;
    const midi = this.key.midi(to, this.chord) + (this.lean + pure(this.key, this.chord, to)) / 100;
    this.note(p, at, cause, midi, strong ? 0.5 : 0.36, strong ? "lead" : "inner", { chair: S, air: 0.8, last: 1.4 }, 2.2);
    if (strong) p.lead = at;
    this.onset(p, at);
    p.breath = strong ? 0.45 : 0;
  }

  // ------------------------------------------------------- code, tables, thought

  private codeGap(p: Player, m: Stroke, total: number): number {
    const lines = Math.min(1, p.line / 120);
    return Math.max(m.lines > 0 || m.begins ? 0.15 + 0.32 * lines : 0.5 + 0.8 * lines, this.gap(p, total) * 0.75);
  }

  private code(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    this.take(p, at, cause);
    // Five notes that agree with everything, from do or from sol, wherever that's
    // the low, plain part of the clarinet. The indent picks one.
    const doh = this.key.do > 61 ? this.key.do - 12 : this.key.do;
    const sol = doh - 5 >= 54 ? doh - 5 : doh + 7;
    const ladder = Math.abs(doh - 57) <= Math.abs(sol - 57) ? [0, 1, 2, 4, 5, 7] : [0, 1, 3, 4, 5, 7];
    const base = this.key.step(Math.abs(doh - 57) <= Math.abs(sol - 57) ? doh : sol);
    const hint: Record<string, number> = { short: 1, air: 0.7, last: 1.6, keep: 0.4 };
    if (from !== "code") {
      p.line = 0;
      hint.leave = 15;
      this.hand.fill(null);
      this.owed = [];
      this.chord = CHORDS.I6!;
      this.turned = at;
    } else if (p.line % 8 === 7 && at - this.turned > 1.8) {
      this.chord = this.chord.name === "I6" ? CHORDS.vi! : this.chord.name === "vi" ? CHORDS.IV! : CHORDS.I6!;
      this.turned = at;
    }
    p.line += Math.max(1, m.lines);
    const step = base + ladder[Math.min(ladder.length - 1, m.indent)]!;
    const whole = m.lines > 0 || m.begins;
    this.extra = true;
    this.puff(p, at, cause, X, step, whole ? 0.86 : 0.6, whole ? "lead" : "inner", hint);
    if (this.turned === at) {
      let s = base - 1;
      while (mod7(s) !== this.chord.bass) s--;
      this.puff(p, at + 0.02, cause, T, s, 0.6, "bass", { short: 0.5, air: 0.3, last: 1.6 }, 0.5);
    }
    p.step = step;
    p.fresh = true;
    this.onset(p, at);
  }

  private puff(p: Player, at: number, cause: number, chair: number, step: number, vel: number, role: Role, hint: Record<string, number>, hold = Infinity): void {
    const midi = this.key.midi(step, this.chord) + (pure(this.key, CHORDS.I!, step) + this.lean) / 100;
    this.note(p, at, cause, midi, vel, role, { chair, ...hint }, hold);
  }

  private table(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    this.take(p, at, cause);
    if (from !== "table") p.row = 0;
    if (!m.opens && from === "table") {
      this.blow(p, at, cause, this.hand[S] !== null ? S : A, this.hand[S] ?? this.hand[A] ?? p.step, 0.34, { short: 0.5 });
      return this.onset(p, at);
    }
    const chord = CHORDS[["IV", "I6", "ii6", "V"][p.row++ % 4]!]!;
    const to = this.settle(p.row === 1 ? this.centre(p) + 1 : p.step - 1, -0.4, chord);
    this.hand.fill(null);
    this.chord = chord;
    this.turned = at;
    this.owed = [];
    this.lean = 0;
    const v = voice(this.key, chord, [null, null, null, null], to, [true, true, true, true]);
    const order = p.row % 2 ? [B, T, A, S] : [S, A, T, B];
    let t = at;
    for (const c of order) {
      this.blow(p, t, cause, c, v[c]!, c === S ? 0.56 : 0.44, { short: 0.45, ...(this.extra ? { leave: 1 << X } : {}) }, 1.6);
      this.extra = false;
      t += 0.036 + 0.008 * p.r();
    }
    p.step = to;
    p.fresh = true;
    p.lead = at;
    this.onset(p, at, t - at);
    p.breath = 0.35;
  }

  /** Two of them, low, with the lid shut, circling each other. */
  private think(p: Player, m: Stroke, at: number, cause: number, from: string): void {
    if (p.begun && from !== m.place) p.fresh = true;
    if (!this.leads(p) || this.others(p)) return this.accompany(p, m, at, cause);
    this.take(p, at, cause);
    const k = p.muse++;
    const hint: Record<string, number> = { cover: 1 };
    if (this.hand[T] === null || this.hand[B] === null || this.hand[S] !== null) {
      if (this.hand[S] !== null || this.hand[A] !== null || this.extra) hint.leave = 3 | (1 << X);
      this.extra = false;
      this.hand[S] = this.hand[A] = null;
      this.chord = CHORDS.I!;
      const b = this.hand[B] ?? this.key.step(46);
      this.hand[T] = this.hand[T] ?? b + 4;
      this.lean = 0;
      this.hum(p, at, cause, B, b, 0.44, hint);
      this.hum(p, at + 0.07, cause, T, this.hand[T]!, 0.4, { cover: 1 });
      return this.onset(p, at, 0.08);
    }
    if (m.place === "tool") {
      this.hum(p, at, cause, T, this.hand[T]!, 0.4, { ...hint, short: 0.7 });
      return this.onset(p, at);
    }
    const c = k % 2 ? T : B;
    const now = this.hand[c]!;
    const other = this.hand[c === T ? B : T]!;
    let to = now;
    let best = Infinity;
    for (const d of [-2, -1, 1, 2]) {
      const [hi, lo] = c === T ? [now + d, other] : [other, now + d];
      const wide = hi - lo;
      const semis = this.key.midi(hi) - this.key.midi(lo);
      const range = c === T ? [51, 62] : [42, 52];
      const midi = this.key.midi(now + d);
      if (midi < range[0]! || midi > range[1]! || ![2, 4, 5, 7, 9].includes(wide) || semis === 6) continue;
      const v = Math.abs(d) * 0.6 + (wide === 7 ? 0.8 : 0) + p.r() * 1.4;
      if (v < best) [best, to] = [v, now + d];
    }
    this.hum(p, at, cause, c, to, 0.38 + 0.08 * m.grain, hint);
    this.onset(p, at);
  }

  /** Tuned to each other and to nothing else. */
  private hum(p: Player, at: number, cause: number, chair: number, step: number, vel: number, hint: Record<string, number>): void {
    this.hand[chair] = step;
    const other = chair === T ? this.hand[B] : null;
    const midi = this.key.midi(step);
    this.pitch[chair] = midi;
    const gap = other === null || other === undefined ? 0 : midi - this.key.midi(other);
    const cents = chair === T ? this.cents[B]! + [0, 12, 4, 16, -14, -2, 0, 2, 14, -16, 18, -12][mod12(gap)]! : 0;
    this.cents[chair] = cents;
    this.moved[chair] = at;
    this.note(p, at, cause, midi + cents / 100, vel, chair === B ? "bass" : "inner", { chair, air: 0.6, last: 3.2, swell: 0.2, ...hint });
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
      this.later.push(this.damp(p, at, e.how === "stopped" ? 0.13 : 1.3, at));
      if (this.owner === p.id) this.empty();
      return;
    }
    if (this.others(p)) this.nod(p, e);
    else if (e.asked) this.doorstep(p, at);
    else this.homecoming(p, at);
    if (this.owner === p.id) this.empty();
  }

  /** The bass goes home, somebody is late, and then nobody is. */
  private homecoming(p: Player, at: number): void {
    const carry = 0.1 * (1 - p.scene.near);
    let t = at;
    if (!/^(V|IV|ii|iv|vii|bVII)/.test(this.chord.name) || this.hand[S] === null) {
      // Not next door yet: one more chord on the way.
      const top = this.hand[S] ?? this.centre(p);
      const names = ["IV", "V", "ii6"].map((n) => CHORDS[n]!);
      const way = names.find((c) => c.tones.slice(0, 3).includes(mod7(top))) ?? names[0]!;
      this.turn(p, at, at, way, this.settle(top, 0, way), { vel: 0.6 + carry, parts: [true, true, true, true], last: 2 });
      t = at + 0.28;
    }
    this.trace?.(t, "home");
    const chord = CHORDS.I!;
    let to = p.step;
    let best = Infinity;
    for (let s = p.step - 4; s <= p.step + 2; s++) {
      const midi = this.key.midi(s);
      if (![0, 2, 4].includes(mod7(s)) || midi < Math.min(62, this.key.midi(p.step) - 2) || midi < 57 || midi > 79) continue;
      // Down there nobody fits between the tune and the tenor, so the tune had better be the third.
      const d = s - p.step;
      const v = (d === -1 ? 0 : d === 0 ? 1.2 : Math.abs(d) * 0.9 + (d > 0 ? 0.6 : 0)) + (mod7(s) === 4 ? 1.8 : 0) + (midi < 62 && mod7(s) !== 2 ? 3 : 0);
      if (v < best) [best, to] = [v, s];
    }
    this.turn(p, t, at, chord, to, { vel: 0.6 + carry, parts: [true, true, true, true], late: t > at ? 0.34 : 0.38, spread: 0.035, deep: true, last: 5.5, final: true });
    this.later.push(this.damp(p, t + 4.2, 1.2, at));
  }

  /** The floor drops away and the top of the chord goes up a step, and waits. */
  private doorstep(p: Player, at: number): void {
    const carry = 0.1 * (1 - p.scene.near);
    let t = at;
    const up = (from: number): number => {
      let to = from + 1;
      while (![4, 6, 1].includes(mod7(to))) to += 1;
      return to;
    };
    // The last note has to go up, and there's a ceiling. If it's too near, start lower.
    if (this.chord.name !== "V" || this.hand[S] === null || this.key.midi(up(p.step)) > 81) {
      const from = Math.min((this.hand[S] ?? this.centre(p)) + 1, this.key.step(74));
      const to = this.settle(from, 1, CHORDS.V!);
      this.turn(p, at, at, CHORDS.V!, to, { vel: 0.6 + carry, parts: [true, true, true, true], last: 2 });
      t = at + 0.34;
    }
    this.trace?.(t, "doorstep");
    const to = up(p.step);
    // Of the two in the middle, the one on the leading note stays. That's the question.
    const t0 = this.hand[T];
    const keep = t0 !== null && t0 !== undefined && mod7(t0) === 6 ? T : A;
    this.blow(p, t, at, S, to, 0.68 + carry, { leave: (1 << B) | (1 << (keep === T ? A : T)), keep: 0.7 }, 3.6);
    this.later.push(this.damp(p, t + 4.6, 2.4, at));
  }

  private nod(p: Player, e: End): void {
    const chord = this.chord;
    const mine = p.mine || this.hand[S] || this.key.step(69);
    const to = this.near(mine + (e.asked ? 2 : -1), chord);
    const a = e.asked ? to - 1 : to + 1;
    for (const [i, s] of [a, to].entries()) {
      const midi = this.key.midi(s, chord) + (this.lean + pure(this.key, chord, s)) / 100;
      this.note(p, e.at + i * 0.24, e.at, midi, 0.5 + 0.1 * i, "lead", { chair: S, air: 0.8, last: 2 });
    }
    this.later.push(this.damp(p, e.at + 2, 1.8, e.at));
  }

  private near(step: number, chord: Chord): number {
    for (const d of [0, -1, 1, -2, 2]) if (chord.tones.slice(0, 3).includes(mod7(step + d))) return step + d;
    return step;
  }

  // ------------------------------------------------------------------- output

  /** One of the four, on one note. */
  private blow(p: Player, at: number, cause: number, chair: number, step: number, vel: number, hint: Record<string, number> = {}, last = 1.8, hold = Infinity): void {
    this.hand[chair] = step;
    this.moved[chair] = at;
    this.cents[chair] = this.lean + pure(this.key, this.chord, step);
    this.pitch[chair] = this.key.midi(step, this.chord);
    const midi = this.pitch[chair]! + this.cents[chair]! / 100;
    // Whatever this chair was about to play has been overtaken.
    this.later = this.later.filter((g) => g.stream !== p.id || g.type !== "note" || g.hint?.chair !== chair || g.at < at - 1e-9);
    this.note(p, at, cause, midi, vel, chair === S ? "lead" : chair === B ? "bass" : "inner", { chair, air: 0.8, last, ...hint }, hold);
  }

  private note(p: Player, at: number, cause: number, midi: number, vel: number, role: Role, hint: Record<string, number>, hold = Infinity): void {
    const { near, tired, seat } = p.scene;
    const pan = [0.16, -0.44, 0.44, -0.1, 0.05][hint.chair ?? 0]! + [0, 0.34, -0.34][seat % 3]!;
    const v = vel * this.swell(p, at) * (0.9 + 0.1 * near) * (1 - 0.12 * tired) + 0.022 * wobble(p.r);
    const note: Note = {
      type: "note", stream: p.id, at, midi, vel: Math.max(0.05, Math.min(0.97, v)), hold, role, pan: Math.max(-0.6, Math.min(0.6, pan)), near, cause, hint,
    };
    this.later.push(note);
  }

  private swell(p: Player, at: number): number {
    if (p.since < 0) return 0.96;
    const x = Math.max(0, Math.min(1, (at - p.since) / 3.6));
    return 0.9 + 0.2 * Math.sin(Math.PI * Math.pow(x, 0.85));
  }

  private damp(p: Player, at: number, over: number, cause: number): Damp {
    return { type: "damp", stream: p.id, at, over, cause };
  }
}

const ends = (s: Stroke): boolean => s.stop === "sentence" || s.stop === "question";
