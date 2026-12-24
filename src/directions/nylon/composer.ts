import type { Composer, Damp, End, Gesture, Note, ReplyEvent, Role, Scene, Stroke } from "../../core/types";
import { AT_HAND } from "../../core/types";
import { clamp } from "../../dsp/util";
import { wobble } from "../../music/rng";
import { HARMONY, type Degree } from "./book";
import { Neck, playable, position, STRINGS, type Frets } from "./fretboard";
import { Pocket, RANK, type Moment } from "./pocket";
import { Song } from "./song";

/**
 * Two hands. The left holds a chord from the songbook; the right gives each
 * piece of text to a finger. Most of it goes to index and middle, rolling
 * through the inner strings. The ring finger has the tune. The thumb has the
 * bass, and is in no hurry.
 *
 * There is no beat but the text's own. What stands in for a bar is the picking
 * figure: eight pieces of text is eight pieces of text, however they arrive.
 */

/** How a note is made. `hint.how` on every note; the guitar reads it. */
export const HOW = { pluck: 0, hammer: 1, pull: 2, slide: 3, bell: 4, palm: 5, hush: 6, touch: 7 } as const;

/**
 * Picking figures. T thumb and tune together, t thumb alone, b the thumb's
 * other string, l tune, n the next inner string, d two inner strings at once.
 */
const FIGURES: readonly (readonly string[])[] = [
  ["T", "n", "n", "l", "b", "n", "l", "n"],
  ["t", "n", "l", "n", "b", "n", "n", "l"],
  ["T", "n", "l", "n", "n", "b", "l", "n"],
  ["t", "n", "n", "l", "n", "b", "n", "l"],
];
/** The same hands once each note stands for a clause: fuller, fewer. */
const SPARSE: readonly (readonly string[])[] = [
  ["T", "n", "l", "d"],
  ["T", "d", "l", "n"],
  ["t", "l", "n", "l"],
  ["T", "n", "l", "b"],
];
/** How the inner fingers go round: up, down, out, in. */
const ROLLS: readonly (readonly number[])[] = [
  [0, 1, 2, 1],
  [2, 1, 0, 1],
  [1, 2, 0, 2],
  [0, 2, 1, 2],
];
/** What a tune does when the sentence outlasts it. */
const WANDER = [-1, 0, 2, 1, -1, -2, 0, 1];

interface Lead {
  string: number;
  fret: number;
  midi: number;
  at: number;
}

class Part {
  readonly neck: Neck;
  readonly pocket = new Pocket();
  scene: Scene = AT_HAND;
  queue: Gesture[] = [];
  chord: Degree | null = null;
  /** The shape last used for each chord, so it isn't used twice running. */
  readonly used = new Map<Degree, Frets>();
  place = "";
  /** Said anything but thinking yet. */
  begun = false;
  thought = false;
  pos = 0;
  onChord = 0;
  chordAt = -9;
  tune = 0;
  half = 0;
  count = 0;
  /** The scale step the tune stands on over this chord. */
  goal = 0;
  /** Chords since the paragraph began. */
  chords = 0;
  rise = 0;
  over: "none" | "clause" | "sentence" = "none";
  lead: Lead | null = null;
  before = -99;
  inner = 0;
  last = -1;
  bass = -1;
  lean: { string: number; high: number; low: number; said: boolean } | null = null;
  usual = 18;
  onset = -9;
  rest = 9;
  brushed = 0;
  recent: number[] = [];
  lines = 0;
  grip = 0;
  inGrip = 0;
  murmur = 0;
  squeak = -99;
  item = 0;
  inItem = 0;

  constructor(
    readonly stream: string,
    open: readonly number[],
    capo: number,
  ) {
    this.neck = new Neck(open, capo);
  }
}

export class Fingers implements Composer {
  private song: Song | null = null;
  private readonly parts = new Map<string, Part>();
  /** Replies that have ended but still have a string to let go of. */
  private readonly leaving = new Map<string, Part>();
  private readonly turns = new Map<number, number>();
  private now = 0;
  /** When anybody last played, and is about to. */
  private readonly band: number[] = [];

  constructor(private readonly seed: number) {}

  hear(e: ReplyEvent, scene: Scene): Gesture[] {
    this.now = e.at;
    if (e.type === "begin") {
      this.leaving.delete(e.stream);
      this.sit(e.stream, e.seed, scene);
      return [];
    }
    const p = this.parts.get(e.stream) ?? (e.type === "stroke" ? this.sit(e.stream, 0, scene) : null);
    if (!p) return [];
    p.scene = scene;
    if (e.type === "end") return this.finish(p, e);
    if (this.brush(p, e)) return this.due(p, e.at);
    const m = p.pocket.add(e, this.crowded(p, e.at));
    if (m) this.play(p, m);
    return this.due(p, e.at);
  }

  tick(now: number): Gesture[] {
    this.now = now;
    const out: Gesture[] = [];
    for (const p of this.parts.values()) {
      const m = p.pocket.waiting && !this.crowded(p, now) ? p.pocket.take(now) : null;
      if (m) this.play(p, m);
      if (p.queue.length) out.push(...this.due(p, now));
    }
    for (const [id, p] of this.leaving) {
      out.push(...this.due(p, now));
      if (p.queue.length === 0) this.leaving.delete(id);
    }
    return out;
  }

  private sit(stream: string, conversation: number, scene: Scene): Part {
    if (this.parts.size === 0 || !this.song) {
      const turn = this.turns.get(conversation) ?? 0;
      this.turns.set(conversation, turn + 1);
      this.song = new Song(this.seed, conversation, turn, scene.hour);
    }
    const p = new Part(stream, this.song.book.open, this.song.capo);
    p.scene = scene;
    this.parts.set(stream, p);
    return p;
  }

  /** The nearest reply has the tune. Anyone else plays around it. */
  private leads(p: Part): boolean {
    for (const q of this.parts.values()) {
      if (q === p) continue;
      if (q.scene.near > p.scene.near + 0.01) return false;
      if (Math.abs(q.scene.near - p.scene.near) <= 0.01 && q.scene.seat < p.scene.seat) return false;
    }
    return true;
  }

  /**
   * However many are talking, the room only holds so many notes a second. A
   * second chair lands with somebody else's note, or in a space, and otherwise
   * keeps its hands still until there is one.
   */
  private crowded(p: Part, now: number): boolean {
    if (this.parts.size < 2 || this.leads(p)) return false;
    let recent = 0;
    for (const t of this.band) {
      if (Math.abs(t - now) < 0.045) return false;
      if (t > now - 1) recent++;
    }
    return recent >= (this.parts.size > 2 ? 4 : 5);
  }

  /** Second chairs stay under the tune: a third below it, or lower. */
  private roof(p: Part): number {
    if (this.leads(p)) return 999;
    let top = 999;
    for (const q of this.parts.values()) if (q !== p && q.lead && this.leads(q)) top = q.lead.midi - 3;
    return top;
  }

  // --- time -----------------------------------------------------------------

  /** Seconds the hand rests after a note. Grows as a reply goes on. */
  private gap(p: Part, m: Moment): number {
    let g = 0.158 + 0.3 * (1 - Math.exp(-m.total / 5000)) + 0.3 * (1 - Math.exp(-m.total / 40000));
    if (m.place === "thinking") g = 0.52 + 0.5 * (1 - Math.exp(-m.total / 2500));
    else if (m.place === "code" || m.place === "tool") g = 0.19 + 0.34 * (1 - Math.exp(-p.lines / 60));
    if (!this.leads(p)) g *= 1.5;
    else if (this.parts.size > 1) g *= 1.2;
    return g * (1 + 1.1 * (1 - p.scene.near)) * (1 + 0.8 * p.scene.tired);
  }

  private due(p: Part, now: number): Gesture[] {
    if (p.queue.length === 0) return [];
    const out: Gesture[] = [];
    const later: Gesture[] = [];
    for (const g of p.queue) (g.at <= now + 0.012 ? out : later).push(g);
    p.queue = later;
    return out;
  }

  /** Forget anything not yet played, but not the strings it was going to stop. */
  private drop(p: Part, at: number): void {
    const keep: Gesture[] = [];
    for (const g of p.queue) {
      if (g.at <= at) keep.push(g);
      else if (g.type === "note") {
        p.neck.undo(g.hint!.string!, g.hint!.lift!);
        if (g.hint!.chord) this.told = null;
      }
    }
    p.queue = keep;
  }

  private mark(p: Part, at: number): void {
    if (!this.band.some((t) => Math.abs(t - at) < 0.045)) {
      this.band.push(at);
      this.band.sort((a, b) => a - b);
      if (this.band.length > 40) this.band.shift();
    }
    if (at - p.onset > 0.06) {
      p.rest = at - p.onset;
      p.onset = at;
      p.brushed = 0;
      p.recent = p.recent.filter((t) => t > at - 1);
      p.recent.push(at);
    }
  }

  /** Room for an extra little note without it turning into a rush. */
  private idle(p: Part): boolean {
    let company = 0;
    if (this.parts.size > 1) for (const t of this.band) if (t > this.now - 1) company++;
    return Math.max(p.recent.length, company) < 5;
  }
  private gapNow = 0.2;
  /** The chord everyone has heard. */
  private told: Degree | null = null;
  /** When somebody last finished: their chord rings on after they've gone. */
  private over = -99;
  /** The moment being played: when, and what text it answers. */
  private beat = 0;
  private why = 0;

  /** From the next room, or after hours of it, only the notes that landed. */
  private spare(p: Part): boolean {
    return p.scene.near < 0.5 || p.scene.tired > 0.6;
  }

  // --- strings --------------------------------------------------------------

  private pluck(
    p: Part,
    string: number,
    fret: number,
    role: Role,
    vel: number,
    at: number,
    cause: number,
    how: number = HOW.pluck,
    more: Readonly<Record<string, number>> = {},
  ): void {
    const { neck, scene } = p;
    const from = neck.pitch[string]!;
    neck.stop(string, fret, at);
    let lift = neck.lifted();
    // Two low strings a step apart is mud. The thumb lies down on the one it left.
    if (role === "bass") {
      for (let s = 0; s < 5; s++) {
        const apart = Math.abs(neck.pitch[s]! - neck.pitch[string]!);
        if (s !== string && apart > 0 && apart < 3 && neck.pitch[string]! < 57 && neck.since[s]! > at - 4) lift |= 1 << s;
      }
    }
    const song = this.song!;
    // The others are still ringing the last chord. This is how they hear it's gone.
    if (this.told !== song.chord) {
      this.told = song.chord;
      let others = at - this.over < 7;
      for (const q of this.parts.values()) others ||= q !== p;
      if (others) more = { ...more, chord: song.harmony.tones.reduce((m, t) => m | (1 << ((t + song.pc(0) * 11) % 12)), 0) };
    }
    const r = song.r;
    // Bass a touch left, tune a touch right, the way it sits in a lap.
    const spread = (string - 2.5) * 0.07;
    const chair = scene.voices > 1 ? (scene.seat % 2 ? 0.42 : -0.42) * (1 - 0.5 / (1 + (scene.seat >> 1))) * 1.3 : 0;
    p.queue.push({
      type: "note",
      stream: p.stream,
      at,
      midi: neck.midi(string, fret) + (how === HOW.bell ? more.up! : 0),
      vel: clamp(vel + 0.018 * wobble(r), 0.06, 0.95) * (1 - 0.12 * scene.tired),
      hold: how === HOW.palm ? 0.3 : Infinity,
      role,
      pan: clamp(chair + spread, -0.75, 0.75),
      near: scene.near,
      cause,
      hint: { string, fret: fret + neck.capo, open: neck.midi(string, 0), how, from, lift, ...more },
    });
    p.last = string;
    this.mark(p, at);
  }

  /** Strings the chord uses, low to high. */
  private sounding(p: Part): number[] {
    const out: number[] = [];
    for (let s = 0; s < STRINGS; s++) if (p.neck.now[s]! >= 0) out.push(s);
    return out;
  }

  // --- left hand ------------------------------------------------------------

  /** Hold the song's chord, in whichever shape puts the tune under a finger. */
  private hold(p: Part, aim = -1, high = false): boolean {
    const song = this.song!;
    const chord = song.chord;
    const { neck } = p;
    const h = HARMONY[chord];
    this.stand(p);
    const target = aim < 0 ? this.wish(p) : aim;
    let best: Frets | null = null;
    let cost = Infinity;
    for (const shape of song.book.shapes[chord]) {
      if (!playable(shape, song.capo)) continue;
      let c = 0.9 * song.r();
      c += Math.abs(position(shape) - position(neck.shape)) * 0.22;
      if (p.used.get(chord) === shape) c += 1.1;
      let near = 9;
      const trial = [...shape];
      for (let s = 5; s >= 4; s--) {
        const was = trial[s]!;
        for (let f = 0; f <= 12; f++) {
          trial[s] = f;
          if (!playable(trial, song.capo)) continue;
          const pc = song.pc(neck.midi(s, f));
          const fit = h.tones.includes(pc) ? 0 : h.colour.includes(pc) ? 1 : 4;
          near = Math.min(near, Math.abs(neck.midi(s, f) - target) * 0.5 + fit);
        }
        trial[s] = was;
      }
      c += near;
      if (high) c -= position(shape) * 0.3;
      if (c < cost) [cost, best] = [c, shape];
    }
    if (!best) return false;
    this.shift(p, best);
    const before = neck.now.map((f, s) => (f >= 0 && neck.since[s]! > this.now - 3 ? neck.pitch[s]! : -1));
    const bass = song.book.tonic + song.capo + h.bass;
    neck.move(best, (midi) => {
      const pc = song.pc(midi);
      const low = Math.min(...best.map((f, s) => (f < 0 ? 999 : neck.midi(s, f))));
      return (h.tones.includes(pc) || h.colour.includes(pc)) && midi >= Math.min(low, bass);
    });
    p.used.set(chord, best);
    p.chord = chord;
    p.pos = 0;
    p.onChord = 0;
    p.chordAt = this.now;
    p.lean = null;
    this.prepare(p, before);
    return true;
  }

  /** Now and then you hear the hand travel. Only on wound strings, only when it goes some way. */
  private shift(p: Part, to: Frets): void {
    const { neck, scene } = p;
    const from = neck.now;
    if (scene.near < 0.7 || Math.abs(position(to) - position(from)) < 3) return;
    const held = [0, 1, 2].some((s) => from[s]! > 0 && neck.since[s]! > this.now - 2);
    if (!held || this.now - p.squeak < 9 || this.song!.r() > 0.5) return;
    p.squeak = this.now;
    p.queue.push({
      type: "note", stream: p.stream, at: this.beat, midi: 60, vel: 0.3, hold: 0.2, role: "color", pan: 0,
      near: scene.near, cause: this.why, hint: { string: 1, fret: 0, open: neck.midi(1, 0), how: HOW.touch, from: 0, lift: 0 },
    });
  }

  /** A note from the last chord that overstays, one step above where it belongs. */
  private prepare(p: Part, before: readonly number[]): void {
    const song = this.song!;
    if (song.r() > 0.4) return;
    const { neck } = p;
    const h = song.harmony;
    for (const s of [3, 2, 4]) {
      const f = neck.now[s]!;
      if (f < 0 || !h.tones.includes(song.pc(neck.midi(s, f)))) continue;
      for (const up of [2, 1]) {
        const midi = neck.midi(s, f + up);
        if (!before.includes(midi) || !h.scale.includes(song.pc(midi)) || neck.reach(s, f + up) !== 0) continue;
        p.lean = { string: s, high: f + up, low: f, said: false };
        return;
      }
    }
  }

  // --- the tune -------------------------------------------------------------

  /**
   * The note the tune stands on while this chord lasts: in the chord, and a step
   * from the last one, in whichever direction the paragraph is heading.
   */
  private stand(p: Part): void {
    const song = this.song!;
    const h = song.harmony;
    const low = song.book.low + song.capo;
    const high = song.book.high + song.capo;
    const height = low + (high - low) * song.heights[song.verse % song.heights.length]!;
    const fresh = p.chords === 0;
    const from = fresh ? song.degree(height) : p.goal;
    const want = fresh ? from : from + song.lean(p.chords - 1);
    let cost = Infinity;
    let best = from;
    for (let d = from - 6; d <= from + 6; d++) {
      const midi = song.tune(d);
      if (midi < low || midi > high - 1) continue;
      const pc = song.pc(midi);
      const ninth = pc === (h.bass + 2) % 12;
      let c = Math.abs(d - want) + Math.abs(midi - height) * 0.06;
      if (!h.tones.includes(pc)) c += ninth ? 0.7 : 4;
      // The key note over the key chord sounds finished. Save it.
      if (pc === 0) c += song.chord === "I" || song.chord === "I6" ? 2.5 : 0.4;
      if (d === from && !fresh) c += 0.7;
      if (p.lead) {
        const leap = Math.abs(midi - p.lead.midi);
        c += leap === 0 ? 1.4 : leap > 5 ? (leap - 5) * 0.16 : 0;
      }
      if (midi === p.before) c += 0.6;
      if (c < cost) [cost, best] = [c, d];
    }
    p.goal = best;
    p.chords += 1;
    p.count = 0;
    p.half = p.chords % 2 ? 0 : 1;
  }

  /** Where the tune wants to be next, MIDI. */
  private wish(p: Part, landing = false): number {
    const song = this.song!;
    const low = song.book.low + song.capo;
    const high = song.book.high + song.capo;
    const i = p.count;
    let d: number;
    if (i === 0) d = p.goal;
    else if (landing) {
      // Come down onto a chord note near where the phrase stood.
      const last = p.lead ? song.degree(p.lead.midi) : p.goal;
      d = last > p.goal ? last - 1 : last < p.goal ? last + 1 : last - 1;
    } else {
      const line = song.ideas[p.tune]![p.half]!;
      d = p.goal + (i < line.length ? line[i]! : line[line.length - 1]! + WANDER[(i - line.length) % WANDER.length]!);
    }
    d += p.rise;
    let midi = song.tune(d);
    if (midi > high) midi = song.tune(2 * p.goal - d);
    while (midi > high) midi -= 12;
    while (midi < low - 2) midi += 12;
    return midi;
  }

  /** The nearest note to what the tune wants that the hand can reach and the chord can take. */
  private choose(p: Part, target: number, mode: "weak" | "strong" | "land" | "ask"): { string: number; fret: number } {
    const song = this.song!;
    const { neck } = p;
    const h = song.harmony;
    const strong = mode !== "weak";
    const roof = Math.min(this.roof(p), song.book.high + song.capo + 1);
    let best = { string: 5, fret: Math.max(0, neck.now[5]!) };
    let cost = Infinity;
    const last = p.lead;
    for (let s = 5; s >= 3; s--) {
      for (let f = 0; f <= 12; f++) {
        const midi = neck.midi(s, f);
        if (midi < Math.min(song.book.low + song.capo, roof - 7) - 2 || midi > roof) continue;
        const pc = song.pc(midi);
        if (!h.scale.includes(pc)) continue;
        const reach = neck.reach(s, f);
        if (reach < 0) continue;
        let c = Math.abs(midi - target) * 0.85 + reach * 0.5 + (s === 4 ? 0.35 : s === 3 ? 2.4 : 0) + song.r() * 0.35;
        if (!h.tones.includes(pc)) c += h.colour.includes(pc) ? (strong ? 0.7 : 0.2) : strong ? 3.6 : 0.5;
        if (last) {
          const leap = Math.abs(midi - last.midi);
          if (leap === 0) c += p.before === midi ? 5 : mode === "land" ? 2 : 2.3;
          else if (midi === p.before) c += mode === "weak" ? 2.1 : 1.3;
          else if (leap === 3 || leap === 4) c += 0.3;
          if (leap > 4) c += (leap - 4) * 0.22;
          if (mode === "ask" && midi <= last.midi) c += 3;
        }
        // Nothing closes before the end: home is a place, and we aren't there yet.
        if (strong && pc === 0 && (song.chord === "I" || song.chord === "I6")) c += mode === "land" ? 5 : 1.5;
        for (let t = 0; t < STRINGS; t++) {
          if (t === s || neck.since[t]! < this.now - 1.5 || neck.now[t]! < 0) continue;
          const d = Math.abs(neck.midi(t, neck.now[t]!) - midi);
          if (d === 1 || d === 13) c += strong ? 3 : 1.5;
          else if (d === 0) c += 0.8;
        }
        for (let t = 2; t < s; t++) {
          // The tune sits on top, or it isn't the tune.
          const under = neck.now[t]! < 0 ? 0 : neck.midi(t, neck.now[t]!);
          if (under > midi) c += 0.25 * (under - midi);
        }
        if (c < cost) {
          cost = c;
          best = { string: s, fret: f };
        }
      }
    }
    return best;
  }

  private sing(p: Part, m: Moment, at: number, vel: number, mode: "weak" | "strong" | "land" | "ask"): void {
    const song = this.song!;
    const { neck } = p;
    const { string, fret } = this.choose(p, this.wish(p, mode === "land"), mode);
    const last = p.lead;
    let how: number = HOW.pluck;
    // Same string, still ringing, a step away, nothing to emphasise: the left hand can do it alone.
    if (mode === "weak" && last && last.string === string && neck.now[string] === last.fret && at - last.at < 0.55) {
      const d = fret - last.fret;
      const roll = song.r();
      if (d > 0 && d <= 2 && roll < 0.4) how = HOW.hammer;
      else if (d < 0 && d >= -2 && roll < 0.3) how = HOW.pull;
      else if (d !== 0 && Math.abs(d) <= 4 && last.fret > 0 && fret > 0 && roll > 0.72) how = HOW.slide;
    }
    p.before = last?.midi ?? -99;
    this.pluck(p, string, fret, "lead", vel, at, m.cause, how);
    p.lead = { string, fret, midi: neck.midi(string, fret), at };
    p.count += 1;
  }

  // --- the other fingers ----------------------------------------------------

  private thumb(p: Part, m: Moment, at: number, vel: number, other: boolean): void {
    const song = this.song!;
    const { neck } = p;
    const h = song.harmony;
    const strings = this.sounding(p).filter((s) => s <= 2);
    if (strings.length === 0) return;
    const root = strings.find((s) => song.pc(neck.midi(s, neck.now[s]!)) === h.bass) ?? strings[0]!;
    if (!other) {
      this.pluck(p, root, neck.now[root]!, "bass", vel, at, m.cause);
      p.bass = root;
      return;
    }
    // A step towards the next chord's bass, when there's one under a finger.
    if (p.onChord >= 5 && song.r() < 0.5) {
      const to = HARMONY[song.next].bass;
      for (const s of [root, 0, 1]) {
        for (let f = 0; f <= 7; f++) {
          const pc = song.pc(neck.midi(s, f));
          const gap = Math.min((pc - to + 12) % 12, (to - pc + 12) % 12);
          if (gap === 0 || gap > 2 || pc === h.bass || !h.scale.includes(pc) || neck.reach(s, f) !== 0) continue;
          if (Math.abs(neck.midi(s, f) - neck.pitch[root]!) > 5) continue;
          this.pluck(p, s, f, "bass", vel * 0.92, at, m.cause);
          p.bass = s;
          return;
        }
      }
    }
    const alt = strings.filter((s) => s !== p.bass && s !== root && h.tones.includes(song.pc(neck.midi(s, neck.now[s]!))));
    const s = alt.length ? alt[Math.floor(song.r() * alt.length)]! : root;
    this.pluck(p, s, neck.now[s]!, "bass", vel * 0.88, at, m.cause);
    p.bass = s;
  }

  /** The next inner string round. */
  private finger(p: Part): number {
    const song = this.song!;
    const { neck } = p;
    const top = p.lead && p.lead.at > this.now - 1.2 ? p.lead.string : 6;
    const roof = p.lead ? p.lead.midi : 99;
    let strings = this.sounding(p).filter((s) => s >= 1 && s <= 4 && s !== top && s !== p.bass && neck.midi(s, neck.now[s]!) <= roof + 1);
    if (strings.length < 2) strings = this.sounding(p).filter((s) => s >= 1 && s !== top && s !== p.bass);
    if (strings.length === 0) return p.last >= 0 ? p.last : 2;
    const roll = ROLLS[(song.figure + (p.onChord > 7 ? 1 : 0)) % ROLLS.length]!;
    for (let tries = 0; tries < 4; tries++) {
      const s = strings[roll[p.inner++ % roll.length]! % strings.length]!;
      if (s !== p.last || strings.length === 1) return s;
    }
    return strings[0]!;
  }

  private roll(p: Part, m: Moment, at: number, vel: number): void {
    const song = this.song!;
    const { neck } = p;
    const s = this.finger(p);
    const f = Math.max(0, neck.now[s]!);
    const lean = p.lean;
    if (lean && lean.string === s) {
      if (!lean.said && neck.reach(s, lean.high) === 0) {
        lean.said = true;
        this.pluck(p, s, lean.high, "inner", vel * 1.1, at, m.cause);
        return;
      }
      if (lean.said) {
        p.lean = null;
        const fresh = at - neck.since[s]! < 0.6;
        this.pluck(p, s, lean.low, "inner", vel, at, m.cause, fresh ? HOW.pull : HOW.pluck);
        return;
      }
    }
    // Start on the string below the note and let the left hand say the rest.
    if (f > 0 && f <= 4 && this.idle(p) && song.r() < 0.16) {
      for (const under of [f - 2, f - 1, 0]) {
        if (under < 0 || f - under > 2 || neck.reach(s, under) !== 0) continue;
        if (!song.harmony.scale.includes(song.pc(neck.midi(s, under)))) continue;
        this.pluck(p, s, under, "inner", vel, at, m.cause);
        this.pluck(p, s, f, "inner", vel * 0.8, at + 0.085 + 0.03 * song.r(), m.cause, HOW.hammer);
        return;
      }
    }
    this.pluck(p, s, f, "inner", vel, at, m.cause);
  }

  /** Thumb across the whole chord, tune last. Returns how long it took. */
  private strum(p: Part, m: Moment, at: number, vel: number, spread: number, mode: "strong" | "land" | "none", from = 0): number {
    const song = this.song!;
    const { neck } = p;
    let top = -1;
    let fret = 0;
    if (mode !== "none") {
      const c = this.choose(p, this.wish(p, mode === "land"), mode);
      top = c.string;
      fret = c.fret;
      if (neck.reach(top, fret) < 0) top = -1;
    }
    const roof = this.roof(p);
    const strings = this.sounding(p).filter((s) => s >= from && (top < 0 || s < top) && neck.midi(s, neck.now[s]!) <= roof);
    if (strings.length === 0 && top < 0) return 0;
    let t = at;
    let step = spread;
    strings.forEach((s, i) => {
      const f = neck.now[s]!;
      const low = i === 0;
      this.pluck(p, s, f, low ? "bass" : "inner", low ? vel * 0.95 : vel * (0.62 + 0.05 * song.r()), t, m.cause);
      if (low) p.bass = s;
      t += step * (0.92 + 0.16 * song.r());
      step *= 1.04;
    });
    if (top >= 0) {
      this.pluck(p, top, fret, "lead", vel * 1.05, t, m.cause);
      p.before = p.lead?.midi ?? -99;
      p.lead = { string: top, fret, midi: neck.midi(top, fret), at: t };
      p.count += 1;
    } else t -= step;
    return t - at;
  }

  /** A natural harmonic the chord can live with. */
  private bell(p: Part, m: { cause: number }, at: number, vel: number, strings: readonly (readonly [number, number])[]): boolean {
    const song = this.song!;
    const h = song.harmony;
    for (const [s, node] of strings) {
      const up = node === 12 ? 12 : node === 7 ? 19 : 24;
      const pc = song.pc(p.neck.midi(s, 0) + up);
      if (!h.tones.includes(pc) && !h.colour.includes(pc)) continue;
      this.pluck(p, s, 0, "color", vel, at, m.cause, HOW.bell, { up, node });
      return true;
    }
    return false;
  }

  /**
   * Sites that deliver in clumps: pieces a frame or two behind a note that had
   * some silence before it are the next strings of the same stroke.
   */
  private brush(p: Part, s: Stroke): boolean {
    const near = s.at - p.onset;
    if (near > 0.06 || near < 0.008 || p.rest < 0.24 || p.brushed >= 2 || p.pocket.waiting) return false;
    if (s.opens || RANK[s.stop] >= RANK.line || s.place !== p.place) return false;
    if (s.place !== "prose" && s.place !== "quote" && s.place !== "list") return false;
    if (p.chord === null || !this.leads(p) || p.scene.near < 0.5) return false;
    p.brushed += 1;
    p.pocket.pass(s);
    const string = this.finger(p);
    this.pluck(p, string, Math.max(0, p.neck.now[string]!), "inner", 0.27, s.at, s.at);
    return true;
  }

  // --- what's being said ----------------------------------------------------

  private play(p: Part, m: Moment): void {
    p.usual += (Math.min(200, m.chars) - p.usual) * 0.12;
    this.gapNow = this.gap(p, m);
    this.beat = m.at;
    this.why = m.cause;
    // Whatever was left of the last gesture gives way to this one.
    this.drop(p, m.at);
    let busy = 0;
    const was = p.place;
    if (m.place === "thinking") busy = this.think(p, m);
    else {
      if (!p.begun && p.thought) busy = this.open(p, m);
      else if (!this.leads(p)) busy = this.around(p, m);
      else if (m.heads || m.place === "heading") busy = this.heading(p, m);
      else if (m.place === "list") busy = this.item(p, m);
      else if (m.place === "table") busy = this.row(p, m);
      else if (m.place === "code" || m.place === "tool") busy = this.code(p, m, was);
      else busy = this.prose(p, m, was);
      p.begun = true;
    }
    p.place = m.place;
    p.onChord += 1;
    const end = Math.max(RANK[m.stop], RANK[m.ended]);
    let breath = 1;
    if (m.place !== "code" && m.place !== "tool" && m.place !== "thinking") {
      breath = end >= RANK.sentence ? 1.5 : end === RANK.clause ? 1.22 : 1;
      p.over = end >= RANK.sentence ? "sentence" : end === RANK.clause ? "clause" : "none";
    }
    p.pocket.free = m.at + Math.max(this.gapNow * breath, busy > 0 ? busy + this.gapNow * 0.8 : 0);
    p.pocket.soon = m.at + Math.max(0.095, busy > 0.1 ? busy + 0.05 : 0);
  }

  private weight(p: Part, m: Moment): number {
    return clamp(Math.log2(Math.max(1, m.chars) / Math.max(4, p.usual)), -1.2, 1.5);
  }

  /** Louder into the middle of a sentence, softer out of it. */
  private arch(m: Moment): number {
    return Math.sin(Math.PI * Math.min(1, 0.15 + (m.sofar + m.chars * 0.5) / 190));
  }

  private prose(p: Part, m: Moment, was: string): number {
    const song = this.song!;
    const w = this.weight(p, m);
    const arch = this.arch(m);
    const lift = m.place === "quote" ? -0.07 : 0;
    const vLead = 0.55 + 0.1 * arch + 0.035 * w + lift;
    const vIn = 0.31 + 0.05 * arch + 0.02 * w + lift;
    const vBass = 0.46 + 0.03 * w + lift;
    const { at } = m;
    const resumed = at - p.onset > 2.5;

    p.rise = m.asking ? Math.min(3, p.rise + (p.count > 1 ? 1 : 0)) : 0;

    // Does the harmony move?
    if (!p.begun) {
      // The first chord is wherever the song starts.
    } else if (m.opens) {
      // Under a heading the first paragraph starts in the room the heading opened.
      if (was !== "heading") song.paragraph();
      p.chords = 0;
      p.tune = song.verse % 3 === 2 ? 1 : 0;
    } else {
      // A chord wants a handful of notes and a moment to be heard. More of a moment as things settle.
      const held = at - p.chordAt;
      const least = 1.15 + 1.6 * (1 - Math.exp(-m.total / 6000));
      const enough = p.onChord >= 4 && held > least;
      if ((p.over === "sentence" && enough) || (p.over === "clause" && enough && held > least * 1.5) || p.onChord >= 16) song.step();
    }
    const land = Math.max(RANK[m.stop], m.opens ? 0 : RANK[m.ended]) >= RANK.sentence;
    const moved = song.chord !== p.chord || (m.opens && was !== "heading") ? this.hold(p) : false;

    if (m.stop === "question") return this.raise(p, m);
    if (!p.begun) return this.strum(p, m, at, 0.56, 0.042, "strong");
    if (m.chars > Math.max(95, p.usual * 2.6)) return this.strum(p, m, at, 0.6, 0.03, land ? "land" : "strong");

    if (resumed) {
      // It had stopped. A breath, the same chord, and on with the tune.
      this.thumb(p, m, at, vBass, false);
      this.sing(p, m, at + 0.03, vLead, land ? "land" : "strong");
      p.pos = 1;
      return 0;
    }

    const sparse = this.gapNow > 0.38;
    const figures = sparse ? SPARSE : FIGURES;
    const figure = figures[(song.figure + (song.verse >> 1)) % figures.length]!;
    let slot = figure[p.pos++ % figure.length]!;
    if (land) slot = slot === "t" || slot === "b" || slot === "T" ? "T" : "L";
    else if (m.stop === "clause" && m.past <= 6 && slot !== "T") slot = slot === "t" || slot === "b" ? "B" : "l";
    const drag = 0.006 + 0.008 * song.r();
    switch (slot) {
      case "T":
        this.thumb(p, m, at, vBass, !moved && p.onChord > 0);
        this.sing(p, m, at + drag, vLead, land ? "land" : "strong");
        break;
      case "B":
        this.thumb(p, m, at, vBass * 0.9, true);
        this.sing(p, m, at + drag, vLead, "strong");
        break;
      case "t":
        this.thumb(p, m, at, vBass, false);
        break;
      case "b":
        this.thumb(p, m, at, vBass * 0.9, true);
        break;
      case "L":
        this.sing(p, m, at, vLead * 0.97, "land");
        break;
      case "l":
        this.sing(p, m, at, vLead, m.stop === "clause" && m.past <= 6 ? "strong" : "weak");
        break;
      case "d": {
        const a = this.finger(p);
        this.pluck(p, a, Math.max(0, p.neck.now[a]!), "inner", vIn, at, m.cause);
        const b = this.finger(p);
        if (b !== a) this.pluck(p, b, Math.max(0, p.neck.now[b]!), "inner", vIn * 0.92, at + 0.012, m.cause);
        break;
      }
      default:
        this.roll(p, m, at, vIn);
    }
    if (!land) this.more(p, m, figure, vIn);
    return 0;
  }

  /**
   * A piece of six or seven words is more than one finger's worth. The first
   * finger lands with the text; one or two inner ones follow it through.
   */
  private more(p: Part, m: Moment, figure: readonly string[], vel: number): void {
    if (this.spare(p)) return;
    const extra = m.words >= 9 && this.gapNow > 0.24 ? 2 : m.words >= 4 ? 1 : 0;
    // Halfway, or in thirds, to where the next piece will most likely land.
    const beat = clamp((this.gapNow + p.pocket.pace * 0.5) / (extra + 1), 0.092, 0.21);
    let t = 0;
    for (let i = 0; i < extra && this.idle(p); i++) {
      t += beat * (i ? 0.95 : 1.04);
      const slot = figure[p.pos % figure.length]!;
      if (slot === "n" || slot === "d" || slot === "b") p.pos++;
      p.onChord += 1;
      if (slot === "b") this.thumb(p, m, m.at + t, 0.38, true);
      else this.roll(p, m, m.at + t, vel * (0.9 - 0.06 * i));
    }
  }

  /** The question mark: the tune goes up on a slide and nobody comes to get it. */
  private raise(p: Part, m: Moment): number {
    const song = this.song!;
    song.go("Vs");
    this.hold(p, Math.min((p.lead?.midi ?? 0) + 4, song.book.high + song.capo));
    p.rise = 2;
    const { neck } = p;
    this.thumb(p, m, m.at, 0.42, false);
    const { string, fret } = this.choose(p, Math.min((p.lead?.midi ?? this.wish(p, true)) + 4, song.book.high + song.capo, this.roof(p)), "ask");
    const under = fret >= 2 ? fret - (song.harmony.scale.includes(song.pc(neck.midi(string, fret - 1))) ? 1 : 2) : fret;
    if (under < fret && neck.reach(string, under) === 0) {
      this.pluck(p, string, under, "lead", 0.5, m.at + 0.012, m.cause);
      this.pluck(p, string, fret, "lead", 0.52, m.at + 0.13, m.cause, under > 0 ? HOW.slide : HOW.hammer, { ring: 1 });
    } else this.pluck(p, string, fret, "lead", 0.56, m.at + 0.012, m.cause, HOW.pluck, { ring: 1 });
    p.before = p.lead?.midi ?? -99;
    p.lead = { string, fret, midi: neck.midi(string, fret), at: m.at };
    p.count += 1;
    return 0.14;
  }

  /** The lid comes off: after thinking, the first word of the answer. */
  private open(p: Part, m: Moment): number {
    const song = this.song!;
    song.go("I");
    p.tune = 0;
    p.chords = 0;
    this.hold(p);
    if (m.place === "heading") p.tune = 0;
    return this.strum(p, m, m.at, 0.62, 0.05, "strong");
  }

  private heading(p: Part, m: Moment): number {
    const song = this.song!;
    if (m.heads) {
      if (p.begun) song.move();
      p.tune = p.begun ? (p.tune ? 0 : 1) : 0;
      p.chords = 0;
      this.hold(p);
      return this.strum(p, m, m.at, 0.6, 0.046, "strong");
    }
    if (p.chord === null) this.hold(p);
    const nodes: (readonly [number, number])[] = [[5, 12], [4, 12], [3, 12], [5, 7], [4, 7], [2, 12]];
    if (!this.bell(p, m, m.at, 0.42, nodes)) this.sing(p, m, m.at, 0.5, "strong");
    return 0;
  }

  /** One short figure an item, and every item a step further up the neck. */
  private item(p: Part, m: Moment): number {
    const song = this.song!;
    const { tenths, drones } = song.book;
    if (m.opens || p.place !== "list") {
      const n = Math.max(1, m.ordinal || p.item + 1) - 1 + (m.level > 1 ? 2 : 0);
      // Up to the top of the neck, and back down the way it came.
      let top = tenths.length;
      while (top > 1 && !this.fits(tenths[top - 1]!, song.capo)) top--;
      const round = Math.max(1, top * 2 - 2);
      const k = n % round < top ? n % round : round - (n % round);
      const [bs, bf, ts, tf] = tenths[k]!;
      p.item = n + 1;
      p.inItem = 0;
      const shape = [-1, -1, -1, -1, -1, -1];
      for (const d of drones) shape[d] = 0;
      shape[bs] = bf;
      shape[ts] = tf;
      song.go(BY_BASS[song.pc(p.neck.midi(bs, bf))] ?? "I");
      const h = song.harmony;
      p.neck.move(shape, (midi) => h.tones.includes(song.pc(midi)));
      p.chord = song.chord;
      p.onChord = 0;
      p.lean = null;
      this.pluck(p, bs, bf, "bass", 0.47, m.at, m.cause);
      this.pluck(p, ts, tf, "lead", 0.6, m.at + 0.01, m.cause);
      p.bass = bs;
      p.lead = { string: ts, fret: tf, midi: p.neck.midi(ts, tf), at: m.at };
      if (p.recent.length < 5 && !this.spare(p)) this.pluck(p, this.drone(p, 0), 0, "inner", 0.33, m.at + 0.105, m.cause);
      return 0;
    }
    p.inItem += 1;
    const lead = p.lead!;
    const d = this.drone(p, p.inItem);
    if (!this.spare(p) && m.stop === "sentence" && m.past <= 1 && m.at - lead.at > 0.2) {
      // The item closes on its own top note, quietly, so the next one is a step.
      this.pluck(p, d, Math.max(0, p.neck.now[d]!), "inner", 0.3, m.at, m.cause);
      this.pluck(p, lead.string, lead.fret, "lead", 0.44, m.at + 0.012, m.cause);
    } else {
      this.pluck(p, d, Math.max(0, p.neck.now[d]!), "inner", 0.33, m.at, m.cause);
    }
    return 0;
  }

  /** Whose turn it is to drone, of the open strings that aren't a half step from the item's own bass. */
  private drone(p: Part, turn: number): number {
    const { drones } = this.song!.book;
    const over = (d: number): number => (p.neck.midi(d, 0) - p.neck.pitch[p.bass]! + 24) % 12;
    const ok = drones.filter((d) => over(d) !== 1 && over(d) !== 11);
    const from = ok.length ? ok : drones;
    return from[turn % from.length]!;
  }

  private fits(t: readonly [number, number, number, number], capo: number): boolean {
    const shape = [-1, -1, -1, -1, -1, -1];
    shape[t[0]] = t[1];
    shape[t[2]] = t[3];
    return t[1] + capo <= 12 && t[3] + capo <= 14 && playable(shape, capo);
  }

  /** A row is a strum. Cells brush back up through the top of it. */
  private row(p: Part, m: Moment): number {
    const song = this.song!;
    if (m.opens || p.place !== "table") {
      if (p.place !== "table") song.paragraph();
      else song.step();
      this.hold(p);
      return this.strum(p, m, m.at, m.ordinal <= 1 ? 0.44 : 0.52, 0.017, "strong");
    }
    const strings = this.sounding(p).filter((s) => s >= 3).reverse();
    let t = m.at;
    for (const s of strings) {
      this.pluck(p, s, Math.max(0, p.neck.now[s]!), s === strings[0] ? "lead" : "inner", s === strings[0] ? 0.4 : 0.27, t, m.cause);
      t += 0.012;
    }
    return 0;
  }

  /** The side of the hand on the bridge. A line a note, a string a level. */
  private code(p: Part, m: Moment, was: string): number {
    const song = this.song!;
    const { grips } = song.book;
    const enters = m.opens || (was !== "code" && was !== "tool");
    const turn = enters || (m.lines >= 2 && p.inGrip >= 6) || p.inGrip >= 14;
    if (enters) {
      p.lines = 0;
      p.grip = Math.floor(song.r() * 2);
    } else if (turn) p.grip = (p.grip + 1 + Math.floor(song.r() * 2)) % grips.length;
    if (turn || p.chord === null) {
      const g = grips[p.grip]!;
      song.go(g.on);
      const h = song.harmony;
      p.neck.move(g.frets, (midi) => h.tones.includes(song.pc(midi)));
      p.chord = g.on;
      p.inGrip = 0;
      p.lean = null;
    }
    const strings = this.sounding(p);
    const at = clamp(m.indent, 0, 3);
    const line = m.lines > 0 || m.begins || enters;
    p.lines += m.lines;
    p.inGrip += m.lines;
    const tired = 0.05 * (1 - Math.exp(-p.lines / 40));
    const s = strings[Math.min(at, strings.length - 1)]!;
    const palm = { mute: turn ? 0.55 : 0.85 };
    if (line) {
      this.pluck(p, s, p.neck.now[s]!, at === 0 ? "bass" : "inner", (turn ? 0.5 : 0.43) - tired, m.at, m.cause, HOW.palm, palm);
      if (m.lines >= 3 || turn) {
        const over = strings[Math.min(at + 1, strings.length - 1)]!;
        if (over !== s) this.pluck(p, over, p.neck.now[over]!, "inner", 0.36 - tired, m.at + 0.014, m.cause, HOW.palm, palm);
      }
    } else {
      // Mid-line: the next string up, barely. Back and forth, never further.
      const t = strings[Math.min(at + (p.last === s ? 1 : 0), strings.length - 1)]!;
      this.pluck(p, t, p.neck.now[t]!, "inner", 0.27 - tired, m.at, m.cause, HOW.palm, { mute: 0.95 });
    }
    return 0;
  }

  /** Thumb only, over the soundhole, going nowhere in particular. */
  private think(p: Part, m: Moment): number {
    const song = this.song!;
    const notes = song.book.murmur;
    if (!p.thought) {
      song.go("IVp");
      p.neck.move([0, 0, 0, 0, 0, 0], () => true);
      p.thought = true;
      p.chord = null;
      p.murmur = Math.floor(song.r() * 3);
    }
    const [s, f] = notes[p.murmur % notes.length]!;
    this.pluck(p, s, f, "bass", 0.36 + 0.04 * this.arch(m), m.at, m.cause, HOW.pluck, { cover: 1 });
    // Wanders a step or two and drifts back. Two of its notes are home.
    const x = song.r();
    p.murmur = x < 0.3 ? 0 : x < 0.5 ? 2 : (p.murmur + (x < 0.75 ? 1 : notes.length - 1)) % notes.length;
    return 0;
  }

  /** Someone else has the tune. Thirds and sixths under it, and long gaps. */
  private around(p: Part, m: Moment): number {
    const song = this.song!;
    let leader: Part | null = null;
    for (const q of this.parts.values()) if (q !== p && this.leads(q)) leader = q;
    if (m.place === "code" || m.place === "tool") return this.code(p, m, p.place);
    const tune = leader?.lead?.midi ?? this.wish(p, false);
    if (p.chord !== song.chord || p.chord === null || m.opens) this.hold(p, tune - 4, true);
    const h = song.harmony;
    const { neck } = p;
    const end = Math.max(RANK[m.stop], RANK[m.ended]) >= RANK.sentence;
    if (m.stop === "question") return this.raise(p, m);
    if (!p.begun || m.opens) return this.strum(p, m, m.at, 0.4, 0.04, "none", 2);
    const roof = this.roof(p);
    const fits = (s: number) => neck.midi(s, neck.now[s]!) <= roof && h.tones.includes(song.pc(neck.midi(s, neck.now[s]!)));
    let strings = this.sounding(p).filter((s) => s >= 1 && s !== p.last && fits(s));
    if (strings.length === 0) strings = this.sounding(p).filter(fits);
    const under = strings
      .map((s) => ({ s, d: Math.abs(tune - neck.midi(s, neck.now[s]!) - (end ? 4 : 8)) + 2 * song.r() }))
      .sort((a, b) => a.d - b.d);
    const a = under[0];
    if (!a) return 0;
    this.pluck(p, a.s, neck.now[a.s]!, "inner", end ? 0.4 : 0.34, m.at, m.cause);
    const b = under[1];
    if (end && b) this.pluck(p, b.s, neck.now[b.s]!, "inner", 0.34, m.at + 0.014, m.cause);
    return 0;
  }

  // --- endings --------------------------------------------------------------

  /** The strings an ending may use: all six alone, three or four under someone else's tune. */
  private under(p: Part, roof: number): number[] {
    const all = this.sounding(p);
    if (roof === 999) return all;
    const some = all.filter((s) => s >= 1 && p.neck.midi(s, p.neck.now[s]!) <= roof);
    return some.length > 1 ? some.slice(-4) : all.slice(1, 4);
  }

  private finish(p: Part, e: End): Gesture[] {
    const lead = this.leads(p);
    const roof = this.roof(p);
    const said = p.begun || p.thought || p.pocket.waiting !== null;
    p.pocket.flush();
    this.drop(p, e.at);
    this.parts.delete(e.stream);
    if (said) {
      if (e.how === "stopped") this.hush(p, e);
      else if (e.how === "lost") p.queue.push(this.damp(p, e, e.at, 1.4));
      else if (e.asked) this.ask(p, e, lead, roof);
      else this.home(p, e, lead, roof);
      this.over = e.at;
    }
    if (p.queue.length) this.leaving.set(e.stream, p);
    return this.due(p, e.at);
  }

  private damp(p: Part, e: End, at: number, over: number): Damp {
    return { type: "damp", stream: p.stream, at, over, cause: e.at };
  }

  /** Home: the open strings, once, slowly, then one of them again an octave up. */
  private home(p: Part, e: End, lead: boolean, roof: number): void {
    const song = this.song!;
    song.go("I");
    const { neck } = p;
    const shapes = song.book.home;
    const shape = shapes[song.r() < 0.7 ? 0 : 1]!;
    const h = song.harmony;
    neck.move(shape, (midi) => h.tones.includes(song.pc(midi)));
    const strings = this.under(p, roof);
    const strength = (lead ? 0.56 : 0.44) + 0.05 * p.scene.near;
    let t = e.at;
    let step = lead ? 0.05 : 0.016;
    strings.forEach((s, i) => {
      const top = i === strings.length - 1;
      this.pluck(p, s, neck.now[s]!, top ? "lead" : i === 0 ? "bass" : "inner", strength * (top ? 1.02 : i === 0 ? 0.95 : 0.72), t, e.at, HOW.pluck, { ring: 1 });
      t += step;
      step *= 1.13;
    });
    const bells = song.book.bells;
    const at = Math.min(e.at + 0.6, t + 0.2);
    this.bell(p, { cause: e.at }, at, 0.46, bells.slice(song.r() < 0.5 ? 0 : 1));
    p.queue.push(this.damp(p, e, e.at + 4.2, 2.4));
  }

  /** The doorstep: fourths on fourths, climbing, and the last one just hangs there. */
  private ask(p: Part, e: End, lead: boolean, roof: number): void {
    const song = this.song!;
    song.go("Vs");
    const { neck } = p;
    const shape = song.book.ask[song.r() < 0.6 ? 0 : 1]!;
    neck.move(shape.frets, () => true);
    const strings = this.under(p, roof);
    const strength = (lead ? 0.5 : 0.42) + 0.05 * p.scene.near;
    let t = e.at;
    let step = lead ? 0.058 : 0.018;
    strings.forEach((s, i) => {
      const top = i === strings.length - 1;
      this.pluck(p, s, neck.now[s]!, top ? "lead" : i === 0 ? "bass" : "inner", strength * (top ? 1 : 0.8 + 0.04 * i), t, e.at, HOW.pluck, { ring: 1 });
      t += step;
      step *= 1.16;
    });
    const top = strings[strings.length - 1]!;
    if (shape.lift > neck.now[top]!) {
      this.pluck(p, top, shape.lift, "lead", strength * 0.95, Math.min(e.at + 0.6, t + 0.07), e.at, HOW.hammer, { ring: 1 });
    }
    p.queue.push(this.damp(p, e, e.at + 6.5, 3));
  }

  /** A hand on the strings. */
  private hush(p: Part, e: End): void {
    this.pluck(p, 1, Math.max(0, p.neck.now[1]!), "color", 0.3, e.at, e.at, HOW.hush);
    p.queue.push(this.damp(p, e, e.at, 0.09));
  }
}

/** The chord a bass note asks for, by its distance over the key. */
const BY_BASS: Readonly<Record<number, Degree>> = { 0: "I", 2: "ii", 4: "I6", 5: "IV", 7: "V", 9: "IV6", 11: "V6" };
