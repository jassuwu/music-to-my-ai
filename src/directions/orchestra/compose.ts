import type { Composer, End, Gesture, Note, Place, Player, ReplyEvent, Role, Scene, Stroke } from "../../core/types";
import { clamp } from "../../dsp/util";
import { pick, rng, type Rng } from "../../music/rng";
import { along, chord, land, near, next, pc, rung, scaleOf, start, turn, voice, type Chord, type Key, type Part } from "./theory";

/**
 * The conductor. Text comes in, beats go out, and there are no beats without
 * text: each piece of the reply is worth one step of the music, played at the
 * next step of a pulse that follows how fast the text is coming. When nothing
 * arrives nobody has anything to play, so they hold, fade and stop.
 *
 * What the text is decides who plays it. How long it's been going decides how
 * many of them. Where a sentence ends, the harmony lands and everyone breathes.
 */

/** One step's worth of reply. */
interface Cue {
  readonly stream: string;
  readonly cause: number;
  readonly place: Place;
  readonly level: number;
  ordinal: number;
  opens: boolean;
  begins: boolean;
  stop: Stroke["stop"];
  indent: number;
  readonly asking: boolean;
  readonly block: number;
  readonly sofar: number;
  /** 0-1: how much text it stands for. */
  weight: number;
  readonly grain: number;
}

/** A desk that plays one note at a time. A new note on it ends the last. */
const LINES = [
  "basses", "celli", "celli2", "violas", "seconds", "seconds2",
  "lead", "lead2", "lead3", "counter",
  "horn1", "horn2", "horn3", "trumpet1", "trumpet2", "trombone1", "trombone2", "trombone3", "tuba",
  "bassoon", "clarinet", "oboe", "flute", "roll",
] as const;
type Line = (typeof LINES)[number];
export const lineOf = (i: number): Line => LINES[i]!;

const RANGE: Record<Player, Part> = {
  violins: { low: 55, high: 93 }, violas: { low: 48, high: 76 }, celli: { low: 36, high: 69 }, basses: { low: 28, high: 48 },
  flute: { low: 60, high: 93 }, oboe: { low: 58, high: 86 }, clarinet: { low: 50, high: 86 }, bassoon: { low: 36, high: 67 },
  horn: { low: 41, high: 70 }, trumpet: { low: 55, high: 82 }, trombone: { low: 40, high: 65 }, tuba: { low: 29, high: 50 },
  harp: { low: 28, high: 98 }, timpani: { low: 38, high: 55 }, cymbal: { low: 0, high: 127 }, glock: { low: 77, high: 103 },
};

/** Where everyone sits, as the audience sees them. */
const SEAT: Record<Player, number> = {
  violins: -0.42, violas: 0.16, celli: 0.4, basses: 0.56,
  flute: -0.14, oboe: 0.08, clarinet: -0.2, bassoon: 0.18,
  horn: -0.38, trumpet: 0.22, trombone: 0.42, tuba: 0.52,
  harp: -0.58, timpani: -0.08, cymbal: 0.3, glock: -0.3,
};

/** The tune's rhythms, in steps. Sixteen to a bar. */
const RHYTHMS: readonly (readonly number[])[] = [
  [6, 2, 4, 4], [4, 4, 6, 2], [8, 4, 4], [6, 2, 8], [3, 1, 4, 8], [4, 2, 2, 8], [6, 1, 1, 8], [4, 4, 8], [2, 2, 4, 4, 4],
];
/** The figure under it: which rung of the chord each step takes. */
const FIGURES: readonly (readonly number[])[] = [
  [0, 2, 1, 3, 2, 4, 3, 1], [0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 4, 2, 1, 3, 5, 3], [0, 3, 1, 4, 2, 4, 1, 3], [0, 1, 3, 1, 2, 1, 3, 1],
];
const DRIVE: readonly number[] = [0, 0, 2, 0, 0, 2, 0, 1, 0, 0, 2, 0, 3, 2, 1, 2];

interface Theme {
  readonly beats: readonly number[];
  readonly moves: readonly number[];
}

const FASTEST = 0.162;
const SLOWEST = 0.236;
/** More than this many steps behind the text, and the least important go. */
const BEHIND = 2;

type Texture = "pizz" | "harp" | "winds" | "drive" | "none";

export class Conductor implements Composer {
  private readonly r: Rng;
  private readonly live = new Set<string>();
  private scene: Scene = { near: 1, tired: 0, voices: 1, seat: 0, hour: 10 };
  private out: Gesture[] = [];

  private queue: Cue[] = [];
  /** When the next step falls. */
  private due = 0;
  private step = 0.208;
  private gap = 0.208;
  private span = 1.66;
  private count = 8;
  private heardAt = -Infinity;
  private playedAt = -Infinity;
  private last: Cue | null = null;
  /** 0 playing, 1 they've eased off, 2 they've stopped. */
  private waiting = 2;
  private breathe = false;

  private key: Key = { tonic: 0, mode: "major" };
  private home: Key = this.key;
  private now: Chord;
  /** Steps since the chord changed, chords since the sentence began. */
  private age = 0;
  private walked = 0;
  private pos = 0;
  private total = 0;
  private chars = 0;
  private para = 0;
  private sentence = 0;
  private crest = 0;
  private place: Place = "prose";
  /** A heading is on its way to somewhere: two chords, then everyone. `age` is how many steps ago it began. */
  private arriving: { key: Key; big: boolean; age: number } | null = null;
  private arrived = 99;
  /** Steps since the last heading was played as one, since a sentence last landed, and since the seats changed. */
  private fanfared = 99;
  private phrase = 0;
  private seated = 0;
  private swept = 99;
  private lineAt = -99;
  private lines = 0;

  private texture: Texture = "pizz";
  private figure: readonly number[] = FIGURES[0]!;
  private bed: (number | null)[] = [null, null, null, null, null];
  private brass: (number | null)[] = [null, null, null, null, null];
  private readonly held = new Map<Line, { midi: number; stream: string; vel: number; who: Player }>();

  private themes: Theme[] = [];
  private theme: Theme;
  private at = 0;
  private left = 0;
  private tune = 74;
  private leap = 0;
  private who: Player = "oboe";

  constructor(seed: number) {
    this.r = rng(seed * 2654435761);
    this.key = this.home = { tonic: pick(this.r, [2, 7, 0, 5, 10, 3, 9]), mode: "major" };
    this.now = start(this.key, this.r);
    this.themes = [this.invent(), this.invent()];
    this.theme = this.themes[0]!;
  }

  // ------------------------------------------------------------------ text in

  hear(e: ReplyEvent, scene: Scene): Gesture[] {
    this.scene = scene;
    if (e.type === "begin") {
      if (this.live.size === 0) this.open();
      this.live.add(e.stream);
    } else if (e.type === "end") this.end(e);
    else {
      if (!this.live.has(e.stream)) {
        if (this.live.size === 0) this.open();
        this.live.add(e.stream);
      }
      this.take(e);
      this.run(e.at);
    }
    return this.flush();
  }

  tick(now: number): Gesture[] {
    this.run(now);
    this.wait(now);
    return this.flush();
  }

  private flush(): Gesture[] {
    if (this.out.length === 0) return this.out;
    const out = this.out;
    this.out = [];
    return out;
  }

  /** A new reply, with nobody else talking. */
  private open(): void {
    const { r } = this;
    // Somewhere near the last one, so a day has a shape and not a shuffle.
    this.home = this.key = { tonic: (this.home.tonic + pick(r, [0, 7, 5, 2, 9], [2, 1.5, 1.5, 0.7, 0.7])) % 12, mode: "major" };
    this.now = start(this.key, r);
    this.age = this.walked = this.pos = this.total = this.chars = this.para = this.sentence = 0;
    this.crest = 0;
    this.arriving = null;
    this.arrived = this.fanfared = this.swept = 99;
    this.phrase = this.seated = 0;
    this.place = "prose";
    this.last = null;
    this.queue = [];
    this.bed = this.bed.map(() => null);
    this.brass = this.brass.map(() => null);
    this.themes = [this.invent(), this.invent()];
    this.theme = this.themes[0]!;
    this.at = this.left = 0;
    this.tune = 72 + Math.floor(r() * 5);
    this.who = pick(r, ["oboe", "clarinet", "flute", "celli"] as const);
    this.texture = pick(r, ["pizz", "harp"] as const);
    this.figure = pick(r, FIGURES);
    this.heardAt = -Infinity;
    this.span = 8 * this.step;
    this.count = 8;
  }

  private take(e: Stroke): void {
    this.chars += e.chars;
    // How fast it's coming, as a slow average. A pause isn't slowness.
    const gap = clamp(e.at - this.heardAt, 0, 0.6);
    this.heardAt = e.at;
    // A big piece is worth more than one step, but never a queue of them.
    const n = clamp(1 + Math.floor(Math.log2(Math.max(1, e.chars) / 40)), 1, 5);
    const fades = Math.exp(-gap / 3);
    this.span = this.span * fades + gap;
    this.count = this.count * fades + n;
    this.gap = this.span / Math.max(1, this.count);
    const weight = clamp(Math.log10(Math.max(1, e.chars) / 4) / 2, 0, 1);
    for (let i = 0; i < n; i++) {
      this.queue.push({
        stream: e.stream, cause: e.at, place: e.place, level: e.level, ordinal: e.ordinal,
        opens: i === 0 && e.opens, begins: i === 0 && e.begins, stop: i === n - 1 ? e.stop : "none",
        indent: e.indent, asking: e.asking, block: e.block, sofar: e.sofar, weight, grain: (e.grain * (i + 1)) % 1,
      });
    }
    // A heading, a list, some code: whatever's still waiting makes way, so you hear it when you see it.
    if (e.opens && e.place !== "prose") this.queue = this.queue.filter((c, i) => i >= this.queue.length - n || c.opens || c.stop === "sentence" || c.stop === "question");
    while (this.queue.length > BEHIND) {
      const spare = this.queue.findIndex((c, i) => i > 0 && !c.opens && c.stop !== "sentence" && c.stop !== "question");
      if (spare > 0) this.queue.splice(spare, 1);
      else this.queue.shift();
    }
  }

  private run(now: number): void {
    while (this.queue.length > 0) {
      const cue = this.queue[0]!;
      const late = cue.cause - this.due;
      if (late > this.step * 5 || this.waiting === 2) {
        // They'd stopped. In on the first word, at the top of a bar.
        this.due = Math.max(cue.cause, this.due);
        this.pos = Math.ceil(this.pos / 4) * 4;
        this.age = Math.max(this.age, 8);
      } else if (late > this.step * 0.35) {
        // It missed its step, so it takes the next one and the pulse stays put.
        const missed = Math.ceil(late / this.step);
        this.due += missed * this.step;
        this.pos += missed;
        this.age += missed;
        this.left -= missed;
      }
      if (this.due > now + 0.012) return;
      this.queue.shift();
      const t = Math.max(this.due, now, cue.cause);
      this.beat(cue, t);
      this.playedAt = t;
      this.waiting = 0;
      this.last = cue;
      const want = clamp(this.gap, FASTEST, SLOWEST) * (1 + 0.06 * clamp(1 - this.queue.length, -2, 1));
      this.step += (want - this.step) * 0.12;
      this.due = Math.max(this.due, now - 0.02) + this.step + this.breath();
    }
  }

  /** The time it takes to breathe. Not if there's a crowd waiting to play. */
  private breath(): number {
    if (!this.breathe) return 0;
    this.breathe = false;
    return this.queue.length > 1 || this.queue[0]?.opens ? 0 : this.step * (this.sentence % 3 === 2 ? 2 : 1);
  }

  /** Nothing's coming. Hold it, let it fade, and stop. */
  private wait(now: number): void {
    if (this.waiting === 2 || this.queue.length > 0) return;
    const idle = now - this.playedAt;
    // The tune was between two notes when the text stopped. It lets go, instead of leaning on somebody.
    const tune = idle > 0.36 && this.held.get("lead");
    if (tune && this.rubs("lead", tune.midi)) this.drop(now, this.last?.cause ?? now, tune.stream, "lead", "lead2", "lead3");
    if (this.waiting === 0 && idle > 0.75) {
      this.waiting = 1;
      for (const [line, h] of this.held) this.lean(line, h, now, h.vel * 0.45, 1.6);
    } else if (idle > 2.4) {
      this.waiting = 2;
      for (const s of new Set([...this.held.values()].map((h) => h.stream))) this.out.push({ type: "damp", stream: s, at: now, over: 1.6, cause: this.last?.cause ?? now });
      this.held.clear();
      this.left = 0;
    }
  }

  // ------------------------------------------------------------------ one step

  /** How much of the orchestra is playing, 0-1. */
  private size(): number {
    const grown = 1 - Math.exp(-this.total / 85);
    let x = 0.14 + 0.72 * grown;
    // A paragraph starts back from where the last one got to, and works up.
    x += -0.12 + 0.18 * Math.min(1, this.para / 28);
    if (this.place === "thinking" || this.place === "tool") x = Math.min(x, 0.2);
    else if (this.place === "list" || this.place === "table") x -= 0.06;
    else if (this.place === "quote") x -= 0.14;
    x += this.crest;
    x *= 1 - 0.32 * this.scene.tired;
    x *= 0.8 + 0.2 * this.scene.near;
    return clamp(x, 0.08, 1);
  }

  private beat(cue: Cue, t: number): void {
    if (cue.opens || cue.place !== this.place) this.enter(cue, t);
    const { arriving } = this;
    if (arriving && arriving.age >= 8 && cue.place !== "heading") this.arrive(cue, t);
    const x = this.size();
    const code = cue.place === "code";
    const spoken = !code && cue.place !== "heading" && !this.arriving;
    // A fast model ends a sentence every other step. A phrase needs longer than that to have been one.
    const ends = spoken && (cue.stop === "sentence" || cue.stop === "question") && this.phrase >= (this.total < 24 ? 7 : 12) && this.age >= 3;

    let moved = this.age === 0;
    if (ends) {
      // Only the last sentence of a paragraph goes all the way home, and nobody knows yet which that is. Every third will do.
      this.change(land(this.now, this.key, this.sentence % 3 === 2, cue.stop === "question", this.r));
      moved = true;
    } else if (this.arriving) {
      if (this.arriving.age === 4) {
        this.change(chord("bVII", this.arriving.key));
        moved = true;
      }
    } else if (!moved && this.pos % 4 === 0 && this.age >= (code ? 12 : cue.place === "thinking" ? 16 : 8) && cue.place !== "list") {
      this.walked++;
      this.change(next(this.now, this.key, this.walked, this.r));
      moved = true;
    }

    if (moved) this.harmony(cue, t, x, ends);
    if (this.arriving) this.fanfare(cue, t, x);
    if (code) this.engine(cue, t, x);
    else if (cue.place !== "heading") this.accompany(cue, t, x);
    this.sing(cue, t, x, ends);
    if (moved && x > 0.5 && spoken && !ends) this.answer(cue, t, x);

    if (cue.stop === "line") {
      this.lines++;
      this.lineAt = this.total;
    }
    if (this.arriving) this.arriving.age++;
    this.total++;
    this.para++;
    this.age++;
    this.pos++;
    this.arrived++;
    this.fanfared++;
    this.phrase++;
    this.seated++;
    this.swept++;
    this.crest = Math.max(0, this.crest - 0.018);
    if (ends) {
      this.breathe = !this.arriving;
      this.sentence++;
      this.walked = 0;
      this.pos = 0;
      this.phrase = 0;
      this.at = 0;
      this.left = 0;
      this.theme = this.themes[this.sentence % 4 === 2 ? 1 : 0]!;
      if (this.seated >= 24 && this.r() < 0.6) this.seat(x);
    }
  }

  private change(c: Chord): void {
    this.now = c;
    this.age = 0;
  }

  /** A new block. Who plays now, and where it goes. */
  private enter(cue: Cue, t: number): void {
    const from = this.place;
    this.place = cue.place;
    const { r } = this;
    const minor: Key = { tonic: (this.home.tonic + 9) % 12, mode: "minor" };
    if (cue.opens) this.para = from === "list" && cue.place === "list" ? 12 : Math.min(this.para, 6);
    if (cue.opens && cue.place !== "list") this.sentence = 0;

    if (cue.place === "heading") {
      // Two headings close together are one arrival, not two.
      if (this.arriving || this.fanfared < 30) return;
      const to = this.total < 6 ? this.home : turn(this.home, r);
      this.arriving = { key: to, big: cue.level <= 2, age: 0 };
      this.key = to;
      this.fanfared = 0;
      this.change(chord("bVI", to));
      this.crest = Math.max(this.crest, cue.level <= 2 ? 0.24 : 0.1);
      this.pos = 0;
      this.left = 0;
      return;
    }
    // Whatever comes under a heading waits for it to get where it's going.
    if (this.arriving) return;
    // Nobody changes key in the middle of a bar.
    const ready = this.age >= 4 || this.total < 4;

    if (cue.place === "code" || cue.place === "thinking" || cue.place === "tool") {
      if (from === cue.place) return;
      this.key = minor;
      this.change(chord(cue.place === "thinking" ? "open" : "i", minor));
      this.lines = 0;
      this.pos = 0;
      this.left = 0;
      this.lineAt = this.total - 1;
    } else if (cue.place === "list" || cue.place === "table") {
      const back = this.key !== this.home;
      this.key = this.home;
      if (!cue.opens || !(ready || back)) return;
      this.change(rung(cue.ordinal, this.key));
      this.pos = 0;
      if (this.swept >= 4) this.sweep(cue, t, this.size());
      if (from !== cue.place || this.seated >= 24) {
        this.who = pick(r, (["flute", "oboe", "clarinet"] as const).filter((w) => w !== this.who));
        this.seated = 0;
        this.at = this.left = 0;
        this.theme = this.themes[1]!;
      }
    } else {
      const back = this.key !== this.home;
      this.key = this.home;
      // The last paragraph is over, so now it can come all the way home.
      if (back || (ready && this.phrase >= 6)) {
        this.change(chord(back || r() < 0.6 ? "I" : pick(r, ["vi", "IVadd9"]), this.key));
        this.pos = 0;
      }
      if (this.seated >= 20 || back) this.seat(this.size());
    }
  }

  /** Where a heading was going. */
  private arrive(cue: Cue, t: number): void {
    const { big, key } = this.arriving!;
    this.arriving = null;
    this.home = key;
    this.key = cue.place === "code" ? { tonic: (key.tonic + 9) % 12, mode: "minor" } : key;
    this.change(chord(cue.place === "code" ? "i" : "I", this.key));
    this.crest = big ? 0.34 : 0.16;
    this.arrived = 0;
    this.pos = this.phrase = this.sentence = 0;
    this.para = 24;
    this.lineAt = this.total - 1;
    this.seat(1);
    this.strike(cue, t, this.size());
  }

  /** Who has the tune, and what goes under it. */
  private seat(x: number): void {
    const { r } = this;
    const quiet: Player[] = ["oboe", "clarinet", "flute", "celli", "horn"];
    const full: Player[] = ["violins", "violins", "horn", "celli", "flute"];
    const from = (x < 0.34 ? quiet : x < 0.62 ? [...full, "oboe", "clarinet"] : ["violins", "violins", "violins", "horn"]) as Player[];
    this.who = pick(r, from.filter((w) => w !== this.who || w === "violins"));
    this.texture = x < 0.3 ? pick(r, ["pizz", "harp"] as const) : x < 0.6 ? pick(r, ["harp", "pizz", "winds", "drive"] as const, [1.4, 1, 0.8, 1]) : pick(r, ["drive", "harp"] as const, [2.4, 1]);
    this.figure = pick(r, FIGURES);
    this.seated = 0;
    this.at = this.left = 0;
  }

  // ------------------------------------------------------------------ parts

  private note(cue: Pick<Cue, "stream" | "cause">, at: number, who: Player, art: string, midi: number, vel: number, hold: number, role: Role, hint: Record<string, number> = {}): void {
    const { low, high } = RANGE[who];
    let m = midi;
    while (m < low) m += 12;
    while (m > high) m -= 12;
    const late = this.r() * (role === "bass" ? 0.006 : 0.014);
    this.out.push({
      type: "note", stream: cue.stream, at: at + late, midi: m, vel: clamp(vel * (0.95 + 0.1 * this.r()), 0.02, 1), hold, role, who, art,
      pan: SEAT[who], near: this.scene.near, cause: cue.cause, hint,
    });
  }

  /** A held note on a desk. Whatever that desk was holding stops, unless it's the same note. */
  private hold(cue: Pick<Cue, "stream" | "cause">, at: number, line: Line, who: Player, midi: number, vel: number, role: Role, more: Record<string, number> = {}): void {
    const { low, high } = RANGE[who];
    let m = midi;
    while (m < low) m += 12;
    while (m > high) m -= 12;
    if (role === "inner" && this.rubs(line, m)) {
      const { pcs } = this.now;
      const clear = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7].map((d) => m + d).find((k) => k >= low && k <= high && pcs.includes(pc(k)) && !this.rubs(line, k));
      if (clear !== undefined) m = clear;
    }
    this.held.set(line, { midi: m, stream: cue.stream, vel, who });
    this.note(cue, at, who, "sus", m, vel, more["hold"] ?? 9, role, { ...more, line: LINES.indexOf(line) });
  }

  /** Would this sit a semitone from somebody who's staying? Either side of the octave counts. */
  private rubs(line: Line, m: number): boolean {
    const { pcs } = this.now;
    for (const [other, h] of this.held) {
      if (other === line || !pcs.includes(pc(h.midi)) || (line === "lead" && (other === "lead2" || other === "lead3"))) continue;
      const d = Math.abs(h.midi - m);
      if (d === 1 || d === 11 || d === 13) return true;
    }
    return false;
  }

  /** The same note, louder or softer. */
  private lean(line: Line, h: { midi: number; stream: string; vel: number; who: Player }, at: number, vel: number, over: number): void {
    this.out.push({
      type: "note", stream: h.stream, at, midi: h.midi, vel, hold: 9, role: "inner", art: "lean", pan: 0, near: this.scene.near,
      cause: this.last?.cause ?? at, hint: { line: LINES.indexOf(line), over },
    });
  }

  private drop(at: number, cause: number, stream: string, ...lines: Line[]): void {
    for (const line of lines) {
      if (!this.held.delete(line)) continue;
      this.out.push({ type: "note", stream, at, midi: 0, vel: 0, hold: 0, role: "inner", art: "off", pan: 0, near: 1, cause, hint: { line: LINES.indexOf(line) } });
    }
  }

  /** The chord changed: strings under everything, the horns behind them when there's enough going on. */
  private harmony(cue: Cue, t: number, x: number, ends: boolean): void {
    const { now: c, place } = this;
    const code = place === "code";
    const soft = place === "list" || place === "table" ? 0.75 : place === "quote" ? 0.7 : 1;
    const vel = (0.2 + 0.56 * x) * soft;
    const under = near(code ? 40 : 38, [c.bass], -1, 31, 44);
    const parts: Part[] = [{ low: 45, high: 58 }, { low: 52, high: 66 }, { low: 57, high: 73 }, { low: 62, high: 78 }];
    const count = x < 0.2 ? 2 : x < 0.34 ? 3 : x < 0.64 ? 3 : 4;
    const notes = voice(c, parts.slice(0, count), this.bed, under);
    this.bed = [0, 1, 2, 3, 4].map((i) => notes[i] ?? null);
    const swell = { to: clamp(vel * (ends ? 0.55 : 1.18), 0, 1), over: ends ? 1.4 : this.step * 7 };

    // The bass: plucked while it's small, bowed when it isn't. Under code the celli and basses are busy.
    if (!code) {
      if (x > 0.3 || place === "thinking") this.hold(cue, t, "basses", "basses", under, vel * 0.95, "bass", swell);
      else {
        this.drop(t, cue.cause, cue.stream, "basses");
        if (x > 0.13) this.note(cue, t, "basses", "pizz", under, 0.35 + 0.5 * x, 1, "bass");
      }
    } else this.drop(t, cue.cause, cue.stream, "basses");

    const desks: [Line, Player][] = code
      ? [["violas", "violas"], ["seconds", "violins"]]
      : [["celli", "celli"], ["violas", "violas"], ["seconds", "violins"], ["seconds2", "violins"]];
    const playing = code ? notes.slice(1, x > 0.42 ? 3 : 2) : notes;
    desks.forEach(([line, who], i) => {
      const m = playing[i];
      if (m === undefined || (this.who === "celli" && line === "celli")) this.drop(t, cue.cause, cue.stream, line);
      else this.hold(cue, t, line, who, m, vel * (code ? 0.72 : line === "seconds2" ? 0.9 : 1), "inner", swell);
    });
    if (code) this.drop(t, cue.cause, cue.stream, "celli", "seconds2");

    // Horns sit in the middle of the chord and nobody notices until they stop.
    if (x > 0.46 && place !== "heading" && this.arrived > 6 && this.who !== "horn") {
      const h = voice(c, [{ low: 48, high: 58 }, { low: 53, high: 65 }], this.brass, under);
      this.brass = [h[0]!, h[1]!, null, null, null];
      this.hold(cue, t, "horn1", "horn", h[0]!, 0.12 + 0.5 * (x - 0.4), "inner", swell);
      this.hold(cue, t, "horn2", "horn", h[1]!, 0.12 + 0.5 * (x - 0.4), "inner", swell);
    } else if (this.arrived > 6 && place !== "heading") this.drop(t, cue.cause, cue.stream, "horn1", "horn2", "horn3");
    // Low brass, once it's big: they play the change and let go.
    if (x > 0.72 && place !== "heading" && this.arrived > 14 && this.walked % 4 === 0) {
      const b = voice(c, [{ low: 43, high: 53 }, { low: 48, high: 58 }], [this.brass[2]!, this.brass[3]!], under);
      this.hold(cue, t, "trombone1", "trombone", b[0]!, 0.25 + 0.3 * (x - 0.7), "inner", { hold: this.step * 6, to: 0.2, over: this.step * 6 });
      this.hold(cue, t, "trombone2", "trombone", b[1]!, 0.25 + 0.3 * (x - 0.7), "inner", { hold: this.step * 6, to: 0.2, over: this.step * 6 });
      this.hold(cue, t, "tuba", "tuba", under, 0.3 + 0.3 * (x - 0.7), "bass", { hold: this.step * 6, to: 0.2, over: this.step * 6 });
    }
    // Reeds, for lists and for thinking.
    if (place === "list" || place === "table") {
      this.hold(cue, t, "bassoon", "bassoon", near(50, c.pcs, 0, 43, 58), 0.46 + 0.2 * x, "inner", swell);
      if (x > 0.3) this.hold(cue, t, "clarinet", "clarinet", near(62, c.pcs, 0, 57, 70), 0.44 + 0.2 * x, "inner", swell);
    } else if (place === "thinking" && this.total % 32 < 16) this.hold(cue, t, "clarinet", "clarinet", near(57, c.pcs, 0, 50, 62), 0.22, "inner", swell);
    else this.drop(t, cue.cause, cue.stream, "bassoon", "clarinet");

    if (this.arrived > 14) this.drop(t, cue.cause, cue.stream, "trumpet1", "trumpet2", "trombone1", "trombone2", "trombone3", "tuba");
    this.settle(cue, t);
    if (!code && x > 0.6 && place !== "heading" && this.arrived > 2 && this.pos % 8 === 0) {
      this.drum(cue, t, 0.22 + 0.3 * (x - 0.5));
    }
  }

  /** Whoever is still holding a note of the last chord moves to the nearest one of this. */
  private settle(cue: Cue, t: number): void {
    const { pcs } = this.now;
    for (const [line, h] of [...this.held]) {
      if (pcs.includes(pc(h.midi))) continue;
      if (line === "lead") this.left = 0;
      else if (line === "lead2" || line === "lead3" || line === "counter") this.drop(t, cue.cause, cue.stream, line);
      else this.hold(cue, t, line, h.who, near(h.midi, pcs, -1), h.vel, "inner");
    }
  }

  private drum(cue: Pick<Cue, "stream" | "cause">, t: number, vel: number): void {
    const { now: c } = this;
    // Root or fifth. A drum on the third sounds like a wrong note.
    const m = near(45, [c.pcs[0]!, c.pcs[2] ?? c.pcs[0]!], 0, 39, 54);
    this.note(cue, t, "timpani", "hit", m, vel, 2, "bass");
  }

  /** The step itself: one short note for each piece of text, under a tune. */
  private accompany(cue: Cue, t: number, x: number): void {
    const { now: c, pos, place } = this;
    const strong = pos % 8 === 0 ? 1 : pos % 4 === 0 ? 0.6 : pos % 2 === 0 ? 0.3 : 0;
    const vel = clamp(0.24 + 0.3 * x + 0.12 * strong + 0.16 * (cue.weight - 0.3), 0.1, 0.9);
    const k = this.figure[pos % this.figure.length]!;
    if (place === "thinking" || place === "tool") {
      // Something turning over, a long way down.
      if (pos % 2 === 0) this.note(cue, t, place === "tool" ? "violas" : "celli", "pizz", this.ladder(45, 62)[k % 4]!, vel * 0.7, 0.6, "inner");
      return;
    }
    if (place === "list" || place === "table") {
      this.note(cue, t, "harp", "pluck", this.ladder(55, 88)[k + 1]!, vel, 1.6, "inner");
      if (pos % 2 === 1 || x > 0.5) {
        const w = pos % 4 < 2 ? "flute" : "clarinet";
        this.note(cue, t, w, "stac", this.ladder(w === "flute" ? 74 : 64, 88)[pos % 3]!, vel * 0.72, 0.18, "inner");
      }
      return;
    }
    const texture = place === "quote" ? "harp" : this.texture;
    if (texture === "harp") {
      this.note(cue, t, "harp", "pluck", this.ladder(48, 84)[k]!, vel, 1.8, "inner");
      if (x > 0.45 && pos % 2 === 0) this.note(cue, t, "violas", "pizz", this.ladder(52, 70)[k % 4]!, vel * 0.6, 0.5, "inner");
    } else if (texture === "pizz") {
      const low = k < 2;
      this.note(cue, t, low ? "celli" : "violas", "pizz", this.ladder(48, 72)[k]!, vel, 0.6, "inner");
      if (x > 0.4 && pos % 4 === 0) this.note(cue, t, "violins", "pizz", this.ladder(62, 80)[k % 3]!, vel * 0.7, 0.5, "inner");
    } else if (texture === "winds") {
      this.note(cue, t, k % 2 ? "flute" : "clarinet", "stac", this.ladder(k % 2 ? 72 : 60, 88)[k >> 1]!, vel * 0.8, 0.18, "inner");
      if (pos % 4 === 0) this.note(cue, t, "celli", "pizz", this.ladder(43, 60)[0]!, vel * 0.8, 0.6, "inner");
    } else if (texture === "drive") {
      const d = DRIVE[pos % 16]!;
      this.note(cue, t, "violas", "spic", this.ladder(52, 72)[d]!, vel * 0.86, 0.2, "inner");
      if (x > 0.5) this.note(cue, t, "violins", "spic", this.ladder(62, 84)[d + 1]!, vel * 0.74, 0.2, "inner");
      if (x > 0.66 && pos % 2 === 0) this.note(cue, t, "celli", "spic", this.ladder(40, 55)[0]!, vel * 0.8, 0.2, "inner");
    }
    // Everyone else counts eights.
    if (x > 0.7 && pos % 16 === 12 && this.arrived > 4) this.drum(cue, t, 0.2 + 0.2 * x);
  }

  /** The chord from here to there, a note at a time. */
  private ladder(low: number, high: number): number[] {
    const out: number[] = [];
    for (let m = low; out.length < 9; m++) if (this.now.pcs.slice(0, 3).includes(pc(m))) out.push(m > high ? m - 12 : m);
    return out;
  }

  /** Code: low strings, a drum on the lines, and higher the deeper it's nested. */
  private engine(cue: Cue, t: number, x: number): void {
    const { now: c, pos } = this;
    const since = this.total - this.lineAt;
    const first = since === 1;
    const root = near(40, [c.pcs[0]!], 0, 36, 47);
    const third = root + ((c.pcs[1]! - c.pcs[0]! + 12) % 12);
    const fifth = root + ((c.pcs[2]! - c.pcs[0]! + 12) % 12);
    const rungs = [root, fifth, root + 12, third + 12, fifth + 12, root + 24];
    const turn = [0, 0, 1, 0, 2, 0, 1, 0];
    const up = Math.min(3, cue.indent);
    const m = rungs[Math.min(5, (first ? 0 : turn[since % 8]!) + up)]!;
    const vel = clamp(0.36 + 0.26 * x + (first ? 0.2 : pos % 2 === 0 ? 0.06 : 0) + 0.1 * cue.weight, 0.2, 0.95);
    this.note(cue, t, "celli", "spic", m, vel, 0.2, "inner");
    if (first || pos % 2 === 0) this.note(cue, t, "basses", "spic", first ? root : m, vel * 0.9, 0.25, "bass");
    if (x > 0.36 && !first) this.note(cue, t, "violas", "spic", this.ladder(55, 74)[turn[(since + 3) % 8]! + (up > 1 ? 1 : 0)]!, vel * 0.62, 0.2, "inner");
    if (first && (this.lines % 2 === 0 || x > 0.55)) this.drum(cue, t, 0.3 + 0.32 * x);
    if (first && x > 0.5 && this.lines % 4 === 0) {
      const b = voice(c, [{ low: 46, high: 56 }, { low: 52, high: 63 }], [null, null], root);
      this.hold(cue, t, "horn1", "horn", b[0]!, 0.3 + 0.25 * x, "inner", { hold: this.step * 5, to: 0.1, over: this.step * 5 });
      this.hold(cue, t, "horn2", "horn", b[1]!, 0.3 + 0.25 * x, "inner", { hold: this.step * 5, to: 0.1, over: this.step * 5 });
    }
  }

  /** A heading: the brass, on its way somewhere. */
  private fanfare(cue: Cue, t: number, x: number): void {
    const { now: c } = this;
    const { big, age } = this.arriving!;
    const beat = age % 4;
    if (beat !== 0 && beat !== 3) return;
    const under = near(40, [c.bass], -1, 34, 46);
    const vel = clamp(0.34 + 0.42 * x + (beat === 0 ? 0.08 : -0.06), 0.3, 0.92);
    const v = voice(c, [{ low: 46, high: 56 }, { low: 51, high: 62 }, { low: 56, high: 68 }], this.brass, under);
    this.brass = [v[0]!, v[1]!, v[2]!, null, null];
    const hint = { to: clamp(vel * 1.2, 0, 1), over: this.step * 4 };
    this.hold(cue, t, "horn1", "horn", v[1]!, vel, "inner", hint);
    this.hold(cue, t, "horn2", "horn", v[2]!, vel, "inner", hint);
    if (big || x > 0.5) {
      this.hold(cue, t, "trombone1", "trombone", v[0]!, vel * 0.9, "inner", hint);
      this.hold(cue, t, "trombone2", "trombone", v[1]!, vel * 0.85, "inner", hint);
      this.hold(cue, t, "tuba", "tuba", under, vel * 0.9, "bass", hint);
    }
    if (big && x > 0.42) this.hold(cue, t, "trumpet1", "trumpet", near(v[2]! + 7, c.pcs, 1, 64, 77), vel * 0.8, "inner", hint);
    if (beat === 0) this.drum(cue, t, vel * 0.8);
  }

  /** What the heading was for: everyone, on the first word after it. */
  private strike(cue: Cue, t: number, x: number): void {
    const c = this.now;
    const under = near(40, [c.bass], -1, 34, 46);
    const vel = clamp(0.42 + 0.45 * x, 0.4, 0.95);
    const v = voice(c, [{ low: 46, high: 56 }, { low: 51, high: 62 }, { low: 57, high: 69 }], this.brass, under);
    const away = { hold: this.step * 11, to: vel * 0.35, over: this.step * 11 };
    this.hold(cue, t, "horn1", "horn", v[1]!, vel, "inner", away);
    this.hold(cue, t, "horn2", "horn", v[2]!, vel, "inner", away);
    this.hold(cue, t, "trombone1", "trombone", v[0]!, vel * 0.88, "inner", away);
    this.hold(cue, t, "trombone2", "trombone", v[1]!, vel * 0.8, "inner", away);
    this.hold(cue, t, "tuba", "tuba", under, vel * 0.9, "bass", away);
    if (x > 0.45) {
      this.hold(cue, t, "trumpet1", "trumpet", near(74, c.pcs, 0, 67, 79), vel * 0.8, "inner", away);
      this.hold(cue, t, "trumpet2", "trumpet", near(67, c.pcs, 0, 62, 73), vel * 0.75, "inner", away);
      this.note(cue, t, "cymbal", "hit", 60, vel * 0.62, 4, "color");
    }
    this.drum(cue, t, vel);
    for (const [i, m] of this.ladder(48, 90).slice(0, 7).entries()) this.note(cue, t + i * 0.035, "harp", "pluck", m, vel * 0.6, 2, "color");
  }

  /** A new item: the harp runs up to it. */
  private sweep(cue: Cue, t: number, x: number): void {
    const notes = this.ladder(near(48, [this.now.bass], 0, 43, 55), 90).slice(0, 5);
    const vel = 0.36 + 0.3 * x;
    notes.forEach((m, i) => this.note(cue, t + i * 0.04, "harp", "pluck", m, vel * (0.8 + 0.05 * i), 2, "color"));
    if (x > 0.36) this.note(cue, t + 0.16, "glock", "hit", near(88, this.now.pcs, 0, 79, 98), 0.2 + 0.25 * x, 1.5, "color");
    this.note(cue, t, "basses", "pizz", near(38, [this.now.bass], 0, 31, 46), 0.4 + 0.3 * x, 1, "bass");
  }

  // ------------------------------------------------------------------ the tune

  /** Something short enough to come back. */
  private invent(): Theme {
    const { r } = this;
    const beats = [...pick(r, RHYTHMS), ...pick(r, RHYTHMS)];
    const moves: number[] = [];
    let sum = 0;
    let leapt = 0;
    for (let i = 0; i < beats.length; i++) {
      // Up for the first half, down for the second. A leap is made up for by step.
      const up = i < beats.length * 0.55 ? 0.68 : 0.3;
      let m: number;
      if (Math.abs(leapt) > 1) m = -Math.sign(leapt);
      else m = (r() < up ? 1 : -1) * pick(r, [1, 2, 3, 4], [6, 2, 1, i < 3 ? 1 : 0.2]);
      if (Math.abs(sum + m) > 6) m = -Math.sign(sum);
      sum += m;
      leapt = m;
      moves.push(m);
    }
    return { beats, moves };
  }

  private scale(): number[] {
    // A borrowed chord bends the scale to fit it.
    const mine = this.now.pcs;
    return scaleOf(this.key).map((p) => (mine.includes(p) ? p : mine.includes((p + 11) % 12) && !mine.includes((p + 10) % 12) && !scaleOf(this.key).includes((p + 11) % 12) ? (p + 11) % 12 : p));
  }

  private sing(cue: Cue, t: number, x: number, ends: boolean): void {
    const { now: c, place } = this;
    if (this.arriving || place === "heading" || place === "thinking" || place === "tool") {
      if (this.held.has("lead")) this.drop(t, cue.cause, cue.stream, "lead", "lead2", "lead3");
      return;
    }
    this.left--;
    if (!ends && this.left > 0) return;
    const i = this.at++;
    const { beats, moves } = this.theme;
    // Under code it's half as busy, and lists have a lot to say already.
    const slow = place === "code" ? 2 : 1;
    this.left = beats[i % beats.length]! * slow;
    if (place === "code" && x < 0.34) {
      this.drop(t, cue.cause, cue.stream, "lead", "lead2", "lead3");
      return;
    }

    const middle = this.who === "celli" ? 57 : this.who === "horn" ? 60 : this.who === "clarinet" ? 70 : this.who === "oboe" ? 73 : this.who === "violins" ? 71 + 9 * x : 77;
    const who: Player = place === "code" ? (x > 0.55 ? "horn" : "clarinet") : this.who;
    const centre = place === "code" ? (who === "horn" ? 58 : 62) : middle;
    let m: number;
    const fresh = i === 0 || !this.held.has("lead");
    if (fresh) {
      const from = Math.abs(this.tune - centre) > 6 ? centre : this.tune + (this.tune > centre ? -4 : 4);
      m = near(Math.round(from), c.pcs, from > this.tune ? 1 : -1);
    }
    else if (ends) m = near(this.tune - 1, c.pcs.slice(0, 3), -1);
    else {
      const move = moves[i % moves.length]!;
      const want = along(this.tune, move, this.scale());
      // Long notes belong to the chord. Short ones are on their way.
      m = this.left >= 3 || this.pos % 8 === 0 ? near(want, c.pcs, Math.sign(move)) : want;
      if (m === this.tune) m = this.left >= 3 ? near(this.tune + 2 * Math.sign(move), c.pcs, Math.sign(move), move > 0 ? this.tune + 1 : 0, move > 0 ? 127 : this.tune - 1) : along(this.tune, Math.sign(move), this.scale());
      // On its way is fine. Stopping a semitone from somebody isn't.
      if (this.left > 1 && c.pcs.some((p) => (pc(m) - p + 12) % 12 === 1 || (pc(m) - p + 12) % 12 === 11) && !c.pcs.includes(pc(m))) m = along(m, Math.sign(move), this.scale());
      if (m - centre > 10) m = near(m - 7, c.pcs, -1);
      if (centre - m > 9) m = near(m + 7, c.pcs, 1);
    }
    if (this.left > 1 && this.rubs("lead", m)) m = [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5].map((d) => m + d).find((k) => c.pcs.includes(pc(k)) && !this.rubs("lead", k)) ?? m;
    this.leap = m - this.tune;
    this.tune = m;

    const vel = clamp(0.53 + 0.35 * x + 0.05 * Math.sign(this.leap) + (this.pos % 8 === 0 ? 0.04 : 0), 0.2, 0.92) * (place === "code" ? 0.72 : 1);
    const long = this.left * this.step;
    const shape: Record<string, number> = ends ? { to: vel * 0.4, over: 1.6, hold: 2.6 } : { to: clamp(vel * (long > 0.7 ? 1.25 : 1.05), 0, 1), over: Math.max(0.3, long * 0.6) };
    this.hold(cue, t, "lead", who, m, vel, "lead", shape);
    if (place === "code") {
      this.drop(t, cue.cause, cue.stream, "lead2", "lead3");
      return;
    }
    // The more there are, the more of them play it.
    if (x > 0.5) {
      const with2: Player = who === "violins" ? "flute" : who === "horn" ? "violas" : who === "celli" ? "violas" : who === "flute" ? "clarinet" : "violins";
      const m2 = with2 === "flute" ? (m < 74 ? m + 12 : m) : with2 === "clarinet" ? m - 12 : with2 === "violas" ? m : m;
      this.hold(cue, t, "lead2", with2, m2, vel * 0.66, "color", shape);
    } else this.drop(t, cue.cause, cue.stream, "lead2");
    if (x > 0.72 && who === "violins") this.hold(cue, t, "lead3", "violins", m > 76 ? m - 12 : m + 12, vel * 0.82, "color", shape);
    else this.drop(t, cue.cause, cue.stream, "lead3");
  }

  /** The other voice, that moves when the tune doesn't. */
  private answer(cue: Cue, t: number, x: number): void {
    if (this.who === "celli" || this.who === "horn" || this.place === "code") return;
    const m = near(57 + Math.round(4 * this.r()), this.now.pcs.slice(0, 3), this.leap > 0 ? -1 : 1, 50, 66);
    this.hold(cue, t + this.step * 0, "counter", x > 0.66 ? "horn" : "celli", m, 0.3 + 0.35 * x, "inner", { to: 0.4 + 0.4 * x, over: this.step * 6 });
  }

  // ------------------------------------------------------------------ the end

  private end(e: End): void {
    this.live.delete(e.stream);
    this.queue = this.queue.filter((c) => c.stream !== e.stream);
    if (this.live.size > 0) return;
    const heard = this.last;
    if (!heard || e.how === "lost") {
      this.silence(e, 0.5);
      return;
    }
    if (e.how === "stopped") {
      this.silence(e, 1.2);
      return;
    }
    // It has been quiet for a while. An ending now would come out of nowhere, so: a small one.
    const cold = this.waiting === 2;
    // Some models write the whole thing in a second. It was still a long reply, so it still gets a big ending.
    const steps = Math.max(this.total, this.chars / 22);
    this.finale(e, cold ? 0.1 : Math.max(this.size(), 0.14 + 0.72 * (1 - Math.exp(-steps / 85))), cold ? 4 : steps);
    this.waiting = 2;
    this.held.clear();
  }

  private silence(e: End, over: number): void {
    this.out.push({ type: "damp", stream: e.stream, at: e.at, over, cause: e.at });
    this.held.clear();
    this.waiting = 2;
    this.last = null;
  }

  /** As big as the reply was. Three chords, the last one home, slowing down. */
  private finale(e: End, x: number, steps: number): void {
    const cue = { stream: e.stream, cause: e.at };
    this.key = this.home;
    const q = clamp(this.step, 0.19, 0.22) * 4;
    const big = steps > 90 && x > 0.55;
    const some = steps > 22;
    const names = e.asked ? (some ? ["ii7", "Vsus", "V"] : ["Vsus", "V"]) : big ? ["bVI", "bVII", "I"] : some ? (this.now.pull === "back" ? ["V7", "I"] : ["IVadd9", "Vsus", "I"]) : this.now.name === "I" ? ["IVadd9", "I"] : ["V7", "I"];
    const from = Math.max(e.at + 0.02, Math.min(this.due, e.at + this.step));
    const long = big ? 3.4 : some ? 2.4 : 1.7;
    const vel = clamp(0.3 + 0.5 * x, 0.26, 0.86) * (e.asked ? 0.8 : 1);
    let t = from;
    names.forEach((name, i) => {
      const last = i === names.length - 1;
      const c = chord(name, this.key);
      this.now = c;
      const v = vel * (big ? 0.86 + 0.14 * i : last && !e.asked ? 0.92 : 1);
      const beat = q * (big ? 1.15 + 0.25 * i : some ? 0.9 + 0.2 * i : 0.8);
      const hold = last ? long : beat;
      const shape: Record<string, number> = last ? { hold, to: v * (big ? 0.8 : 0.45), over: long } : { hold: hold + 0.4, to: clamp(v * 1.15, 0, 1), over: beat };
      const under = near(name === "I" ? 36 : 38, [c.bass], -1, 31, 44);
      const parts: Part[] = [{ low: 45, high: 58 }, { low: 52, high: 66 }, { low: 57, high: 73 }, { low: 62, high: 79 }];
      const notes = voice(c, parts.slice(0, some ? 4 : 3), this.bed, under);
      this.bed = [0, 1, 2, 3, 4].map((k) => notes[k] ?? null);
      if (some) this.hold(cue, t, "basses", "basses", under, v, "bass", shape);
      else this.note(cue, t, "basses", "pizz", under, v, 1.4, "bass");
      (["celli", "violas", "seconds", "seconds2"] as const).forEach((line, k) => {
        if (notes[k] !== undefined) this.hold(cue, t, line, k === 0 ? "celli" : k === 1 ? "violas" : "violins", notes[k]!, v, "inner", shape);
      });
      // The tune comes down to where it lives.
      const top = last && !e.asked ? near(this.tune, [c.pcs[0]!, c.pcs[1]!], -1) : near(this.tune + (big ? 1 : 0), c.pcs.slice(0, 3), big ? 1 : -1);
      this.tune = top;
      const lead: Player = big ? "violins" : this.who;
      this.hold(cue, t, "lead", lead, top, v * 1.08, "lead", shape);
      if (some) this.hold(cue, t, "lead2", lead === "flute" ? "oboe" : "flute", top < 72 ? top + 12 : top, v * 0.7, "color", shape);
      if (some) {
        const h = voice(c, [{ low: 48, high: 58 }, { low: 53, high: 66 }], this.brass, under);
        this.brass = [h[0]!, h[1]!, null, null, null];
        this.hold(cue, t, "horn1", "horn", h[0]!, v * 0.72, "inner", shape);
        this.hold(cue, t, "horn2", "horn", h[1]!, v * 0.72, "inner", shape);
        this.note(cue, t, "timpani", "hit", near(45, [c.pcs[0]!], 0, 39, 54), v * (last ? 0.72 : 0.5), 2, "bass");
      } else this.drop(t, e.at, e.stream, "lead2", "horn1", "horn2");
      if (big) {
        const b = voice(c, [{ low: 43, high: 54 }, { low: 49, high: 60 }], [null, null], under);
        this.hold(cue, t, "trombone1", "trombone", b[0]!, v * 0.85, "inner", shape);
        this.hold(cue, t, "trombone2", "trombone", b[1]!, v * 0.85, "inner", shape);
        this.hold(cue, t, "tuba", "tuba", under, v * 0.85, "bass", shape);
        this.hold(cue, t, "trumpet1", "trumpet", near(top - 5, c.pcs, 0, 64, 79), v * 0.82, "inner", shape);
        this.hold(cue, t, "trumpet2", "trumpet", near(top - 10, c.pcs, 0, 60, 74), v * 0.78, "inner", shape);
        this.hold(cue, t, "lead3", "violins", top > 78 ? top - 12 : top + 12, v * 0.9, "color", shape);
      } else this.drop(t, e.at, e.stream, "lead3", "trombone1", "trombone2", "trombone3", "tuba", "trumpet1", "trumpet2");
      this.drop(t, e.at, e.stream, "counter", "bassoon", "clarinet");
      if (last) {
        const run = this.ladder(near(48, [c.pcs[0]!], 0, 43, 54), 98).slice(0, big ? 9 : some ? 7 : 4);
        run.forEach((m, k) => this.note(cue, t + k * (big ? 0.035 : 0.06), "harp", "pluck", m, v * 0.62, 2.6, "color"));
        if (some && !e.asked) this.note(cue, t + 0.02, "glock", "hit", near(91, [c.pcs[0]!, c.pcs[2]!], 0, 79, 98), v * 0.42, 2, "color");
        if (big) {
          this.note(cue, t, "cymbal", "hit", 60, v * 0.6, 4, "color");
          // They meet at the top.
          this.note(cue, from, "timpani", "roll", near(45, [this.key.tonic], 0, 39, 54), v * 0.24, t - from, "bass", { to: v * 0.66, over: t - from });
          this.note(cue, from, "cymbal", "swell", 60, v * 0.55, t - from + 1.5, "color", { meet: t });
        }
      }
      t += beat;
    });
    this.last = null;
  }
}
