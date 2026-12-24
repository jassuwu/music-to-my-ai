import type { Composer, End, Gesture, Note, ReplyEvent, Role, Scene, Stroke } from "../../core/types";
import { join } from "../../music/gather";
import { pick, rng, wobble, type Rng } from "../../music/rng";
import { RAGAS, goes, mod12, ragaAt, tune, type Phrase, type Raga, type Swara } from "./ragas";

/**
 * Text in, sargam out.
 *
 * A piece of text either strikes the string or pulls it. One that lands with
 * room around it is a stroke. One that lands while the last stroke still rings
 * bends that note to the next one, which is what the left hand does between
 * strokes on any long-necked instrument. Text that lands closer than either
 * waits and goes in with the next, so nothing is late and nothing is dropped.
 *
 * Each reply has one mukhra, an opening it keeps coming back to, a little
 * different every time. Phrases come from the raga's own book (ragas.ts) and
 * run on past full stops: a full stop makes the line hurry to its next resting
 * note and wait there. Never on Sa. Sa is how you know it's done.
 */

/** Which string. The instrument has these per player, and the taraf for all. */
export const BAJ = 0;
export const JOR = 1;
export const KHARAJ = 2;
export const OPEN = 3;
export const CHIKARI = 4;
export const CHIKARI_HIGH = 5;
export const TARAF = 10;

const FLOOR = 0.16;
/** The most a note can wait for its place in the line. */
const LATEST = 0.11;
/** No breath of text can put more than this many onsets in one second. */
const CROWD = 5;

interface Planned {
  readonly p: number;
  /** When the string gets there. */
  readonly by: number;
  /** Where in the phrase to go back to if it never does. */
  readonly back: number;
}

class Voice {
  scene: Scene;
  held: Stroke | null = null;
  heldAt = 0;
  /** Sound what's held by now even if no more text comes. */
  due = Infinity;
  lastOn = -Infinity;
  lastPull = -Infinity;
  lastHeard = -Infinity;
  lastBass = -Infinity;
  /** What the last note asked for before the next one. */
  gap = 0;
  onset = 0.4;
  answered = false;
  thoughts = 0;
  codeLines = 0;
  strokesInCode = 0;
  indent = 0;

  /** Where the line is, semitones from the middle Sa. */
  at = 0;
  /** Pulls already on their way: where they leave it, and when. */
  coming: Planned[] = [];
  phrase: Phrase = [];
  next = 0;
  nth = 0;
  mukhra: Phrase = [];
  since = 0;
  /** Strokes since the last full stop, and since the last time the mukhra began. */
  struck = 0;
  run = 99;
  /** It arrived in one great piece, rather than being gathered into one. */
  big = false;
  house = 0;
  paragraphs = 0;
  asking = false;
  shift = 0;
  canPull = false;
  /** The last stroke only said again what was already ringing. */
  twice = false;
  ended = false;
  endedAt = Infinity;
  /** It ended on Sa. */
  home = false;

  item = -1;
  figure: number[] = [];
  shape: readonly number[] = [];
  root = 0;
  row = -1;
  cell = 0;

  constructor(
    readonly stream: string,
    readonly r: Rng,
    scene: Scene,
  ) {
    this.scene = scene;
  }
}

const lerp = (points: readonly (readonly [number, number])[], x: number): number => {
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    if (x < x1) {
      const [x0, y0] = points[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1]![1];
};

/** Seconds between strokes, by how much of the reply has gone by. */
const PROSE = [[0, 0.21], [900, 0.27], [2500, 0.42], [7000, 0.72], [20000, 1.1], [60000, 1.5]] as const;
const THOUGHT = [[0, 0.62], [600, 0.95], [3000, 1.4], [20000, 2.2]] as const;
const CODE = [[0, 0.21], [30, 0.24], [100, 0.34], [400, 0.55], [1500, 0.8]] as const;

const SHAPES: readonly (readonly number[])[] = [[0, 1, 2], [0, 2, 1], [1, 0, 1], [0, 1, 0], [2, 1, 0]];
const PAN = [-0.06, 0.34, -0.36, 0.18, -0.2];

export class RagaComposer implements Composer {
  private readonly voices = new Map<string, Voice>();
  private raga = 0;
  /** MIDI of the middle Sa. One Sa for everyone who is playing. */
  private sa = 51;
  private onsets: number[] = [];
  private later: Gesture[] = [];
  private now = 0;
  /** Replies so far, and what the last few of them said. Nobody tells the same story twice running. */
  private replies = 0;
  private readonly recent: Phrase[] = [];
  private readonly ways: Phrase[] = [];
  private cadence: Phrase = [];

  constructor(private readonly seed: number) {}

  hear(e: ReplyEvent, scene: Scene): Gesture[] {
    this.now = Math.max(this.now, e.at);
    if (e.type === "begin") {
      const alone = [...this.voices.values()].every((v) => v.ended && e.at - v.endedAt > 0.5);
      const mix = hash(this.seed, e.seed);
      if (alone) {
        this.voices.clear();
        this.raga = ragaAt(scene.hour);
        // Its Sa too, even if we've been put away and taken out again since.
        this.sa = 50 + (hash(17, e.seed) % 4);
      }
      this.later = this.later.filter((g) => g.stream !== e.stream);
      const n = this.replies++;
      const v = new Voice(e.stream, rng(hash(hash(mix, this.raga + 1), n)), scene);
      // A conversation keeps its Sa, and its opening for three replies or so. The way on from there is new.
      const books = this.r.mukhra;
      v.mukhra = books[(hash(mix, this.raga + 7) + Math.floor(n / 3)) % books.length]!;
      this.voices.set(e.stream, v);
      return [];
    }
    const v = this.voices.get(e.stream) ?? this.late(e.stream, scene);
    v.scene = scene;
    if (e.type === "end") return this.end(v, e);
    return this.stroke(v, e);
  }

  tick(now: number): Gesture[] {
    this.now = Math.max(this.now, now);
    const out: Gesture[] = [];
    if (this.later.length > 0) {
      this.later = this.later.filter((g) => {
        if (g.at > now) return true;
        out.push({ ...g, at: Math.max(g.at, now) });
        return false;
      });
    }
    for (const v of this.voices.values()) {
      if (v.held && now >= v.due) out.push(...this.sound(v, now));
    }
    return out;
  }

  private get r(): Raga {
    return RAGAS[this.raga]!;
  }

  /** A stream nobody announced. */
  private late(stream: string, scene: Scene): Voice {
    const v = new Voice(stream, rng(hash(this.seed, this.replies++)), scene);
    v.mukhra = pick(v.r, this.r.mukhra);
    this.voices.set(stream, v);
    return v;
  }

  // ---- when

  private stroke(v: Voice, e: Stroke): Gesture[] {
    const stalled = e.at - v.lastHeard > 2.2 && v.lastHeard > 0 && v.answered;
    v.lastHeard = e.at;
    const s = v.held ? join(v.held, e) : e;
    v.held = s;
    // Something worth hearing is already on its way: this goes with it.
    const owed = v.due < Infinity;
    if (!owed) v.heldAt = e.at;

    const dt = e.at - v.lastOn;
    const heading = s.place === "heading" && s.opens;
    const lands = (s.stop === "sentence" && this.ripe(v)) || s.stop === "question";
    if (e.chars > 240) v.big = true;
    const lump = v.big;
    const news = lands || heading || lump || (s.opens && s.place !== "prose" && s.place !== "quote" && s.place !== "thinking");

    if (stalled) {
      // As if it had taken a breath: the same note again, then on.
      if (v.coming.length === 0) v.next = Math.max(0, v.next - 1);
    }
    // A heading that arrives with the end of the last paragraph is one strum.
    if (heading && dt < 0.06) return this.sound(v, e.at);
    if (owed && dt < v.due - v.lastOn) return [];
    // An item that has said its figure ends quietly. The next one is the news.
    if (s.place === "list" && !s.opens && v.item > 0 && v.figure.length === 0 && s.stop === "sentence") return [];
    const want = lands ? Math.max(FLOOR, v.gap * 0.55) : news ? FLOOR : v.gap;
    if (dt >= want && !this.crowded(e.at, v)) return this.sound(v, e.at);
    // Room if there is any, but never so much that the note has come loose from its text.
    if (news) v.due = Math.max(e.at, Math.min(e.at + LATEST, v.lastOn + Math.max(FLOOR, Math.min(want, 0.24))));
    return this.pull(v, e.at);
  }

  /** Enough has been said since the last full stop for another to mean something. */
  private ripe(v: Voice): boolean {
    return v.since >= 3 && v.struck >= Math.min(4, 2 + v.gap * 2);
  }

  private crowded(at: number, v: Voice): boolean {
    this.onsets = this.onsets.filter((t) => at - t < 1);
    const others = [...this.voices.values()].some((o) => o !== v && !o.ended);
    return this.onsets.length >= CROWD + (others ? 1 : 0);
  }

  /** The rest a note leaves behind it. */
  private wait(v: Voice, s: Stroke, long: number): void {
    const { near, tired } = v.scene;
    let g: number;
    if (s.place === "code") g = lerp(CODE, v.codeLines);
    else if (s.place === "thinking" || s.place === "tool") g = lerp(THOUGHT, v.thoughts) * (0.75 + 0.25 * long);
    else g = lerp(PROSE, s.total) * long;
    g *= (1 + 0.8 * (1 - near)) * (1 + 0.7 * tired);
    if (this.follows(v)) g *= 1.35;
    v.gap = g;
  }

  /** Someone nearer is playing, so this one answers rather than leads. */
  private follows(v: Voice): boolean {
    for (const o of this.voices.values()) {
      if (o === v || o.ended) continue;
      if (o.scene.near > v.scene.near + 0.05) return true;
      if (o.scene.near > v.scene.near - 0.05 && o.scene.seat < v.scene.seat) return true;
    }
    return false;
  }

  private sound(v: Voice, at: number): Gesture[] {
    const s = v.held!;
    v.held = null;
    v.due = Infinity;
    if (v.lastOn > 0) v.onset += (Math.min(2, at - v.lastOn) - v.onset) * 0.35;
    this.arrive(v, at);
    // A sweep across the taraf carries on under a melody, not under anything else.
    this.later = this.later.filter((g) => g.stream !== v.stream || g.type === "damp" || (s.place === "prose" && g.hint!.string! >= TARAF));
    const cause = v.heldAt;
    v.canPull = false;
    let out: Gesture[];
    if (s.place === "code") out = this.code(v, s, at, cause);
    else if (s.place === "thinking" || s.place === "tool") out = this.think(v, s, at, cause);
    else {
      const first = !v.answered;
      v.answered = true;
      if (v.big) out = this.lump(v, s, at, cause);
      else if (s.place === "heading") out = this.heading(v, s, at, cause);
      else if (s.place === "list") out = this.list(v, s, at, cause);
      else if (s.place === "table") out = this.table(v, s, at, cause);
      else out = this.prose(v, s, at, cause);
      if (first && s.place !== "list" && s.place !== "table") out.push(...this.lid(v, at, cause));
    }
    v.big = false;
    v.lastOn = at;
    v.struck += 1;
    v.run += 1;
    this.onsets.push(at);
    return out;
  }

  /** Pulls that had their time happened. The rest are still to be played. */
  private arrive(v: Voice, at: number): void {
    for (const c of v.coming) {
      if (at < c.by - 0.04) {
        v.next = c.back;
        break;
      }
      v.at = c.p;
      v.since += 1;
    }
    v.coming = [];
  }

  // ---- what

  private prose(v: Voice, s: Stroke, at: number, cause: number): Gesture[] {
    const { r } = v;
    v.item = v.row = -1;
    // Once a note stands for a whole clause, paragraphs go by faster than tunes do.
    const fresh = s.opens && v.run >= Math.min(9, 1 + v.gap * 9);
    if (fresh || v.phrase.length === 0) this.open(v, s);
    if (s.asking && !v.asking && s.sofar < 60) {
      v.asking = true;
      this.climb(v);
    }
    const out: Gesture[] = [];
    let vel = 0.5 + (s.begins ? 0.05 : 0) - (s.place === "quote" ? 0.1 : 0);

    if (s.stop === "question") {
      v.asking = false;
      // Up, whatever else. If there's no room left above, it dipped first (see climb).
      const door = this.nearest(v, [this.r.door], v.at + 3, v.at < 12 ? v.at : -Infinity);
      out.push(this.strike(v, at, cause, door, { vel: vel + 0.04, role: "lead", lean: true }));
      v.since = 0;
      v.phrase = [];
      this.wait(v, s, 2.2);
      return out;
    }

    const lands = s.stop === "sentence" && this.ripe(v);
    const note = this.aside(v, lands ? this.landing(v) : this.step(v, s));
    if (lands) v.asking = false;
    // A phrase leans into its top and its resting notes, and passes lightly over the rest.
    const along = v.phrase.length > 1 ? Math.min(1, v.next / v.phrase.length) : 1;
    vel += 0.05 * Math.sin(Math.PI * along) + 0.009 * Math.max(-5, Math.min(6, note.p - 4));
    vel += lands ? 0.02 : note.rest ? 0.05 : note.long < 1 ? -0.15 : -0.03;
    vel += wobble(r) * 0.06;
    const breath = lands ? 2.2 + r() * 0.5 : s.stop === "clause" ? Math.max(1.4, note.long) : note.long;
    // The slow shake is the whole point of the notes that take it. It needs time to be heard.
    const swings = note.shake && this.r.shakes.has(mod12(note.p));
    this.wait(v, s, Math.max(breath, swings ? 2.2 : 0) * (0.93 + r() * 0.14));
    v.twice = note.p === v.at;

    out.push(this.strike(v, at, cause, note.p, {
      vel, role: "lead", kan: note.kan, pulled: note.pulled, shake: note.shake || note.rest, glide: note.rest,
      follow: !lands, rest: note.rest,
    }));
    v.since = lands ? 0 : v.since + 1;
    if (lands) v.struck = -1;
    v.canPull = !lands && v.coming.length === 0 && (this.peek(v)?.pulled === true || r() < 0.3);

    const quiet = this.follows(v);
    if ((fresh || (lands && r() < 0.55)) && at - v.lastBass > (fresh ? 1.4 : Math.max(2.4, v.gap * 4)) && !quiet) {
      out.push(this.bass(v, at + 0.018 + r() * 0.012, cause, Math.min(0.38, vel - 0.2)));
    }
    // Alone on a resting note, the hand falls on the side strings.
    if (lands && v.gap > 0.5 && !quiet && r() < 0.7) this.touch(v, at + 0.3 + r() * 0.06, cause, 0.2);
    return out;
  }

  /** The start of a paragraph: the mukhra, or a new place to say it from. */
  private open(v: Voice, s: Stroke): void {
    v.paragraphs += 1;
    v.run = 0;
    v.nth = 0;
    v.since = 0;
    v.asking = false;
    // Without headings a long answer still has to go somewhere.
    if (s.block > 0 && v.paragraphs > 1 && v.paragraphs % 3 === 0) v.house += 1;
    v.shift = this.seat(v);
    // It comes back, but not in any of the ways it came lately.
    let way = this.vary(v, v.mukhra);
    if (v.paragraphs > 1 || (this.replies - 1) % 3 > 0) way = this.vary(v, way);
    for (let i = 0; i < 12 && this.ways.some((w) => same(w, way)); i++) way = this.vary(v, i < 4 ? v.mukhra : way);
    this.ways.push(way);
    if (this.ways.length > 12) this.ways.shift();
    this.take(v, way);
  }

  private seat(v: Voice): number {
    if (v.scene.voices < 2 && ![...this.voices.values()].some((o) => o !== v && !o.ended)) return 0;
    return [0, -12, 12, 0, -12][v.scene.seat % 5]!;
  }

  private take(v: Voice, p: Phrase): void {
    v.phrase = p;
    v.next = 0;
    v.nth += 1;
    this.recent.push(p);
    if (this.recent.length > 9) this.recent.shift();
  }

  private peek(v: Voice): Swara | undefined {
    return v.phrase[v.next];
  }

  private step(v: Voice, s: Stroke): Swara {
    if (v.next >= v.phrase.length) this.take(v, this.follow(v, s));
    let n = v.phrase[v.next]!;
    // It's already ringing. Saying it again is fine once, and seldom.
    const on = v.phrase[v.next + 1];
    if (n.p === v.at && on && on.p !== v.at && goes(this.r, v.at, on.p) && (v.twice || v.r() < 0.6)) {
      v.next += 1;
      n = on;
    }
    // A comma would rather wait on a note that can bear it.
    if (s.stop === "clause" && !n.rest && v.since >= 1) {
      const after = v.phrase[v.next + 1];
      if (after?.rest && goes(this.r, v.at, after.p)) {
        v.next += 1;
        n = after;
      }
    }
    v.next += 1;
    // Sa under a full stop would say it's over.
    if (s.stop === "sentence" && mod12(n.p) === 0) return this.landing(v);
    return n;
  }

  /** It reads like a question: from here on the line only goes up. */
  private climb(v: Voice): void {
    this.take(v, this.choose(v, this.r.rise, v.at));
    // From wherever it is, if there's still some way to go. Otherwise it dips and starts over, as a voice does.
    const i = v.phrase.findIndex((n) => n.p > v.at && goes(this.r, v.at, n.p));
    if (v.at < 8 && i > 0) v.next = i;
  }

  /** What comes after a phrase: mostly the same idea again, sometimes not. */
  private follow(v: Voice, s: Stroke): Phrase {
    const { r } = v;
    if (v.asking) return this.choose(v, this.r.rise, v.at);
    const climb = [0.15, 0.4, 0.75, 0.35, 0.6][v.house % 5]! + Math.min(0.25, s.sentence * 0.06);
    const n = v.nth % 4;
    if (n === 1 && r() < 0.75) {
      // Said again, with a new ending.
      const head = v.mukhra.slice(0, Math.max(2, Math.ceil(v.mukhra.length / 2)));
      const tail = this.choose(v, r() < climb ? this.r.high : this.r.mid, head[head.length - 1]!.p);
      const from = tail.findIndex((x) => goes(this.r, head[head.length - 1]!.p, x.p) && x.p !== head[head.length - 1]!.p);
      if (from >= 0) return this.vary(v, [...head, ...tail.slice(from)].slice(0, 7));
    }
    if (n === 3 && r() < 0.5) return this.vary(v, v.mukhra);
    return this.vary(v, this.choose(v, r() < climb ? this.r.high : this.r.mid, v.at));
  }

  private choose(v: Voice, from: readonly Phrase[], at: number): Phrase {
    const house = this.r.houses[v.house % this.r.houses.length]!;
    const weights = from.map((p) => {
      const first = p[0]!.p;
      const leap = Math.abs(first - at);
      let w = leap === 0 ? 0.12 : 1 / (1 + Math.max(0, leap - 3) ** 2 * 0.25);
      if (!goes(this.r, at, first)) w *= 0.25;
      if (p.some((x) => x.rest && mod12(x.p) === mod12(house))) w *= 1.8;
      const i = this.recent.lastIndexOf(p);
      if (i >= 0) w *= 0.04 * (this.recent.length - i);
      return w;
    });
    return pick(v.r, from, weights);
  }

  /** An idea that comes back exactly the same every time is a machine. */
  private vary(v: Voice, p: Phrase): Phrase {
    const { r } = v;
    const out = [...p];
    const x = r();
    if (x < 0.22 && out.length > 3) {
      // Leave out a passing note.
      const i = 1 + Math.floor(r() * (out.length - 2));
      if (!out[i]!.rest && goes(this.r, out[i - 1]!.p, out[i + 1]!.p)) out.splice(i, 1);
    } else if (x < 0.42) {
      // Lean on one that was plain.
      const i = Math.floor(r() * out.length);
      const n = out[i]!;
      const kan = this.neighbour(n.p, 1);
      if (n.kan !== n.kan && goes(this.r, kan, n.p) && kan - n.p <= 4) out[i] = { ...n, kan };
    } else if (x < 0.48) {
      // Say the first note twice.
      out.unshift({ ...out[0]!, long: 0.7, rest: false, shake: false });
    } else if (x < 0.62) {
      // Turn back at the end instead of stopping.
      const last = out[out.length - 1]!;
      const up = this.neighbour(last.p, 1);
      if (goes(this.r, last.p, up) && goes(this.r, up, last.p)) {
        out[out.length - 1] = { ...last, rest: false, long: 0.8 };
        out.push({ ...last, p: up, rest: false, long: 0.7, kan: NaN, shake: false }, last);
      }
    }
    return out;
  }

  private neighbour(p: number, dir: 1 | -1): number {
    for (let d = 1; d <= 5; d++) {
      const x = p + d * dir;
      if ((dir > 0 ? this.r.downTo : this.r.upTo).has(mod12(x)) && goes(this.r, x, p)) return x;
    }
    return p;
  }

  /** The next note of the line that can hold a full stop. */
  private landing(v: Voice): Swara {
    for (let i = v.next; i < Math.min(v.phrase.length, v.next + 3); i++) {
      const n = v.phrase[i]!;
      if (n.rest && this.r.rests.includes(mod12(n.p)) && goes(this.r, v.at, n.p)) {
        v.next = i + 1;
        return n;
      }
    }
    // Otherwise the closest one, and the phrase goes on from there if it can.
    const p = this.nearest(v, this.r.rests, v.at);
    const on = v.phrase[v.next];
    if (!on || !goes(this.r, p, on.p) || on.p === p) v.next = v.phrase.length;
    return { p, long: 1.7, rest: true, shake: false, pulled: false, kan: NaN };
  }

  /** Closest note of these kinds the line could go to, and the players around it could bear. */
  private nearest(v: Voice, kinds: readonly number[], around: number, floor = -Infinity): number {
    let best = around;
    let cost = Infinity;
    const house = mod12(this.r.houses[v.house % this.r.houses.length]!);
    for (let p = Math.round(around) - 12; p <= around + 12; p++) {
      if (!kinds.includes(mod12(p)) || p < -10 || p > 19 || p < floor) continue;
      let c = Math.abs(p - around) + (p === v.at ? 4 : 0) + (goes(this.r, v.at, p) ? 0 : 3);
      if (mod12(p) === house) c -= 1;
      for (const o of this.voices.values()) {
        if (o === v || o.ended) continue;
        const i = mod12(p + v.shift - o.at - o.shift);
        if (i === 1 || i === 2 || i === 6 || i === 11) c += 4;
      }
      if (c < cost) {
        cost = c;
        best = p;
      }
    }
    return best;
  }

  /** Would this be a half step from what another player is holding? */
  private rubs(v: Voice, p: number): boolean {
    for (const o of this.voices.values()) {
      if (o === v || o.ended || this.now - o.lastOn > 2.5) continue;
      const d = Math.abs(p + v.shift - o.at - o.shift);
      if (d === 1 || d === 11 || d === 13) return true;
    }
    return false;
  }

  /** Someone else has the note next door: the next one of the phrase, then, or the nearest that can rest. */
  private aside(v: Voice, n: Swara): Swara {
    if (!this.rubs(v, n.p)) return n;
    for (let i = v.next; i < Math.min(v.phrase.length, v.next + 3); i++) {
      const on = v.phrase[i]!;
      if (this.rubs(v, on.p) || !goes(this.r, v.at, on.p)) continue;
      v.next = i + 1;
      return on;
    }
    const p = this.nearest(v, this.r.rests, v.at);
    return this.rubs(v, p) ? n : { p, long: 1.7, rest: true, shake: false, pulled: false, kan: NaN };
  }

  /** A note to touch on the way, when the raga won't go straight there. */
  private via(a: number, b: number): number {
    if (goes(this.r, a, b)) return NaN;
    let best = NaN;
    let cost = Infinity;
    for (let x = b - 5; x <= b + 5; x++) {
      if (x === b || !goes(this.r, a, x) || !goes(this.r, x, b)) continue;
      if (!this.r.upTo.has(mod12(x)) && !this.r.downTo.has(mod12(x))) continue;
      const c = Math.abs(x - b) + Math.abs(x - a) * 0.3;
      if (c < cost) {
        cost = c;
        best = x;
      }
    }
    return best;
  }

  private heading(v: Voice, s: Stroke, at: number, cause: number): Gesture[] {
    const out: Gesture[] = [];
    v.item = v.row = -1;
    if (s.opens) {
      if (s.block > 0) v.house += 1;
      v.shift = this.seat(v);
      v.phrase = [];
      v.since = 0;
      v.asking = false;
      const p = this.nearest(v, [mod12(this.r.houses[v.house % this.r.houses.length]!)], this.r.houses[v.house % this.r.houses.length]!);
      const together = at - v.lastOn < 0.06;
      // The full stop it came with may have struck the low string already.
      if (at - v.lastBass > 0.12) out.push(this.bass(v, at, cause, 0.46, true));
      if (together) {
        v.gap = 0.24;
        return out;
      }
      out.push(this.strike(v, at + 0.05, cause, p, { vel: 0.52, role: "lead", glide: true, shake: true }));
    } else {
      const home = this.r.houses[v.house % this.r.houses.length]!;
      const p = mod12(v.at) === mod12(home) ? this.nearest(v, this.r.rests, v.at) : home;
      out.push(this.strike(v, at, cause, p, { vel: 0.5, role: "lead", glide: true, shake: true }));
    }
    this.wait(v, s, 1.7);
    return out;
  }

  /** Notes of the way up, from the middle Sa. What lists, tables and code climb. */
  private rung(i: number): number {
    const steps: number[] = [];
    for (let p = 0; p < 12; p++) if (this.r.upTo.has(p) && (p > 0 || this.r.upFrom.has(0))) steps.push(p);
    if (steps[0] !== 0) steps.unshift(0);
    const n = steps.length;
    return steps[((i % n) + n) % n]! + 12 * Math.floor(i / n);
  }

  private list(v: Voice, s: Stroke, at: number, cause: number): Gesture[] {
    const out: Gesture[] = [];
    if (v.item < 0) {
      v.shape = pick(v.r, SHAPES);
      v.root = v.r() < 0.5 ? 0 : 1;
      v.shift = this.seat(v);
    }
    if (s.opens || v.item < 0) {
      v.item = Math.max(1, s.ordinal);
      // Up for seven, then back down, so item twenty isn't a whistle.
      const k = (v.item - 1) % 12;
      const step = v.root + (k < 7 ? k : 12 - k) + Math.max(0, s.level - 1);
      v.figure = v.shape.map((d) => this.rung(step + d));
      if (at - v.lastBass > 2.2 && !this.follows(v)) out.push(this.bass(v, at + 0.02, cause, 0.3));
    }
    if (v.figure.length === 0) {
      // The figure is said. Whatever is left of the item is a hand on the side strings.
      out.push(this.side(v, at, cause, 0.2));
      this.wait(v, s, 1.2);
      return out;
    }
    // One stroke and two pulls, the same every time but for where it stands.
    const [a, ...rest] = v.figure as [number, ...number[]];
    v.figure = [];
    v.phrase = [];
    const n = this.strike(v, at, cause, a, { vel: 0.55 + wobble(v.r) * 0.04, role: "lead" });
    const hint: Record<string, number> = { ...n.hint };
    let t = 0;
    rest.forEach((p, i) => {
      t += 0.14 + v.r() * 0.012;
      hint[`to${i}`] = tune(this.r, p) - tune(this.r, a);
      hint[`at${i}`] = t;
      hint[`for${i}`] = 0.045;
      v.at = p;
    });
    out.push({ ...n, hint });
    // The end of an item isn't news. The next one is.
    v.since = 0;
    this.wait(v, s, 1);
    // Long enough that the tail of an item doesn't get in the way of the next.
    v.gap = Math.max(v.gap, 0.5);
    return out;
  }

  private table(v: Voice, s: Stroke, at: number, cause: number): Gesture[] {
    const out: Gesture[] = [];
    if (s.opens || v.row < 0) {
      v.row = Math.max(1, s.ordinal);
      v.cell = 0;
      v.shift = this.seat(v);
      const k = (v.row - 1) % 10;
      const base = k < 6 ? k : 11 - k;
      const n = 5;
      for (let i = 0; i < n; i++) {
        const p = this.rung(base - 1 + i);
        out.push(this.note(v, at + i * (0.028 + v.r() * 0.01), cause, p, 0.42 - i * 0.03 + v.r() * 0.05, "inner", TARAF));
      }
      v.at = this.rung(base - 1 + n - 1);
      this.wait(v, s, 1.5);
      return out;
    }
    v.cell += 1;
    const p = this.nearest(v, this.r.rests, v.at - 3);
    out.push(this.strike(v, at, cause, p, { vel: 0.36, role: "lead" }));
    this.wait(v, s, 1.3);
    return out;
  }

  private lump(v: Voice, s: Stroke, at: number, cause: number): Gesture[] {
    if (s.opens || v.phrase.length === 0) this.open(v, s);
    const p = this.landing(v).p;
    const out: Gesture[] = [
      this.note(v, at, cause, -12, 0.55, "bass", KHARAJ),
      this.note(v, at + 0.07, cause, this.r.open - 12, 0.48, "bass", OPEN),
      this.strike(v, at + 0.15, cause, p, { vel: 0.6, role: "lead", glide: true, shake: true }),
      this.side(v, at + 0.27, cause, 0.26),
    ];
    v.lastBass = at;
    v.since = 0;
    this.wait(v, s, 1);
    v.gap = Math.max(v.gap, 0.9);
    return out;
  }

  /** Low, covered, slow. One stroke and a long pull, round and round. */
  private think(v: Voice, s: Stroke, at: number, cause: number): Gesture[] {
    v.item = v.row = -1;
    v.thoughts += s.chars;
    if (v.next >= v.phrase.length || (s.opens && v.phrase.length === 0)) {
      this.take(v, this.choose(v, this.r.low, v.at));
    }
    const n = v.phrase[v.next]!;
    v.next += 1;
    this.wait(v, s, n.long * (0.9 + v.r() * 0.3));
    return [this.strike(v, at, cause, n.p, {
      vel: 0.31 + wobble(v.r) * 0.05, role: "lead", kan: n.kan, glide: true, pulled: n.pulled, shake: n.shake || n.rest,
      cover: 1, follow: true, rest: n.rest,
    })];
  }

  /** Plectrum on a string the other hand is holding still. */
  private code(v: Voice, s: Stroke, at: number, cause: number): Gesture[] {
    const { r } = v;
    v.item = v.row = -1;
    if (s.opens) {
      v.shift = this.seat(v);
      v.strokesInCode = 0;
    }
    v.answered = true;
    v.phrase = [];
    v.since = 0;
    v.codeLines += s.lines;
    const line = s.lines > 0 || s.begins || s.opens;
    const out: Gesture[] = [];
    v.indent = s.indent;
    const p = this.rung(Math.min(4, v.indent));
    const beat = v.strokesInCode++;
    const vel = (line ? 0.56 : 0.42) + (beat % 4 === 0 ? 0.05 : 0) + wobble(r) * 0.05;
    const many = s.lines >= 4;
    out.push(this.note(v, at, cause, p, vel, "lead", BAJ, { mute: line ? 0.8 : 0.93 }));
    if (many) out.push(this.note(v, at + 0.055, cause, p, vel - 0.1, "inner", JOR, { mute: 0.85 }));
    // A block's first line and its way back out to the margin get some wood under them.
    if ((s.opens || (line && v.indent === 0)) && at - v.lastBass > 1.2) {
      out.push(this.note(v, at + 0.012, cause, -12, 0.32, "bass", KHARAJ, { mute: 0.6 }));
      v.lastBass = at;
    }
    v.at = p;
    this.wait(v, s, 1);
    v.gap *= 0.96 + r() * 0.08;
    return out;
  }

  /** The answer begins: a thumbnail across the sympathetic strings. */
  private lid(v: Voice, at: number, cause: number): Gesture[] {
    const out: Gesture[] = [];
    if (this.follows(v)) return out;
    if (!v.lastBass || at - v.lastBass > 0.1) out.push(this.bass(v, at + 0.015, cause, 0.42));
    const n = 6;
    let t = at + 0.07;
    for (let i = 0; i < n; i++) {
      this.later.push(this.note(v, t, cause, this.rung(i - 1), 0.2 + i * 0.012 + v.r() * 0.03, "color", TARAF));
      t += 0.062 - i * 0.004 + v.r() * 0.01;
    }
    v.gap = Math.max(v.gap, 0.36);
    return out;
  }

  private end(v: Voice, e: End): Gesture[] {
    v.ended = true;
    v.endedAt = e.at;
    this.arrive(v, e.at);
    v.held = null;
    v.due = Infinity;
    this.later = this.later.filter((g) => g.stream !== v.stream);
    if (e.how !== "done") {
      const over = e.how === "stopped" ? 0.12 : 1.5;
      const out: Gesture[] = [{ type: "damp", stream: v.stream, at: e.at, over, cause: e.at }];
      if (e.how === "stopped") out.push(this.note(v, e.at + 0.004, e.at, -12, 0.16, "color", KHARAJ, { mute: 1 }));
      return out;
    }
    if (v.lastOn === -Infinity) return [];
    const out = e.asked ? this.doorstep(v, e.at) : this.home(v, e.at);
    this.later.push({ type: "damp", stream: v.stream, at: e.at + (e.asked ? 3.6 : 3), over: 3, cause: e.at });
    return out;
  }

  private home(v: Voice, at: number): Gesture[] {
    const { r } = v;
    v.home = true;
    const weights = this.r.home.map((p) => {
      const d = Math.abs(p[0]!.p - v.at);
      return (goes(this.r, v.at, p[0]!.p) ? 1 : 0.3) / (1 + (d / 3) ** 4) * (d === 0 ? 0.5 : 1) * (p === this.cadence ? 0.25 : 1);
    });
    const way = pick(r, this.r.home, weights);
    this.cadence = way;
    const out: Gesture[] = [];
    const step = 0.2 + r() * 0.03;
    let t = at;
    way.forEach((n, i) => {
      const last = i === way.length - 1;
      if (i > 0 && n.pulled) out.push(this.slur(v, t, at, n.p, last ? 0.5 : 0.4, last ? 0.2 : 0.13));
      else out.push(this.strike(v, t, at, n.p, { vel: last ? 0.5 : 0.46 - i * 0.02, role: "lead", glide: i === 0 }));
      if (last) {
        out.push(this.note(v, t + 0.03, at, -12, 0.44, "bass", KHARAJ));
        out.push(this.note(v, t + 0.1, at, 12, 0.2, "color", CHIKARI));
      }
      t += step;
    });
    return out;
  }

  /** Touches Sa, to the note under it, and stays there. */
  private doorstep(v: Voice, at: number): Gesture[] {
    // If the one next to it has just come home, its Sa is still ringing, and the note under Sa would
    // grind on it. This one waits on a note further off.
    const met = [...this.voices.values()].some((o) => o !== v && o.home && at - o.endedAt < 2.5);
    const door = this.nearest(v, met ? this.r.rests.filter((p) => p > 1 && p < 11) : [this.r.door], v.at);
    const over = met ? this.neighbour(door, 1) : door + 12 - mod12(door);
    const below = this.neighbour(door, -1);
    const from = goes(this.r, below, door) ? below : NaN;
    v.at = door;
    // All the way up and all the way back: a slide that stops between two notes is only out of tune.
    return [
      this.note(v, at, at, door, 0.42, "lead", BAJ, {
        ...(from === from ? { from: tune(this.r, from) - tune(this.r, door), grace: 0.1, glide: 0.16 } : {}),
        to0: tune(this.r, over) - tune(this.r, door), at0: 0.42, for0: 0.18,
        to1: 0, at1: 0.76, for1: 0.26,
      }),
      this.note(v, at + 0.3, at, this.r.open, 0.24, "inner", OPEN),
    ];
  }

  // ---- notes

  private strike(
    v: Voice, at: number, cause: number, p: number,
    how: {
      vel: number; role: Role; kan?: number; pulled?: boolean; shake?: boolean; glide?: boolean;
      cover?: number; lean?: boolean; follow?: boolean; rest?: boolean;
    },
  ): Note {
    const here = tune(this.r, p);
    const hint: Record<string, number> = {};
    const before = v.at;
    const between = this.via(before, p);
    const kan = how.kan === how.kan && how.kan !== undefined ? how.kan : between;
    const step = Math.abs(before - p);
    if (kan === kan && !(kan === p)) {
      hint.from = tune(this.r, kan) - here;
      hint.grace = 0.05 + v.r() * 0.02;
      hint.glide = 0.035;
    } else if ((how.pulled || (how.glide && v.r() < 0.55)) && step > 0 && step <= 5 && at - v.lastOn < 2.5) {
      hint.from = tune(this.r, before) - here;
      hint.grace = how.cover ? 0.12 : 0.03;
      hint.glide = (how.cover ? 0.3 : 0.11) + step * 0.012;
    }
    v.at = p;

    // One stroke can carry two or three notes when there's time for them.
    const room = how.cover ? v.gap : Math.max(v.gap, v.onset * 0.9);
    // The more room, the more of the tune is in the left hand, and the slower it moves.
    const ease = Math.max(0, Math.min(1, (room - 0.45) / 0.75));
    const each = how.cover ? 0.34 : 0.19 + 0.13 * ease;
    let t = how.cover ? Math.min(0.6, v.gap * 0.42) : Math.max(each, Math.min(0.4, room * 0.42));
    let from = p;
    while (how.follow && v.coming.length < 3) {
      const next = this.peek(v);
      if (!next || next.p === from || Math.abs(next.p - from) > 5 || !goes(this.r, from, next.p) || this.rubs(v, next.p)) break;
      // A note that swings is struck, so there's something to swing.
      if (next.shake && this.r.shakes.has(mod12(next.p))) break;
      const glide = (how.cover ? 0.2 : 0.08 + 0.09 * ease) + Math.abs(next.p - from) * 0.012;
      if (t + glide > room - 0.04) break;
      if (!next.pulled && !how.cover && v.r() > (next.long < 1 ? 0.6 : 0.3) + 0.45 * ease) break;
      const k = v.coming.length;
      hint[`to${k}`] = tune(this.r, next.p) - here;
      hint[`at${k}`] = t;
      hint[`for${k}`] = glide;
      v.coming.push({ p: next.p, by: at + t + glide, back: v.next });
      v.next += 1;
      from = next.p;
      // It waits where a voice would.
      t += Math.max(each, glide + 0.06) * (next.rest ? 1.6 : 1);
    }
    // If the text stops here, don't be left standing on a passing note.
    if (how.follow && v.coming.length < 3) {
      const back = v.next;
      const last = v.coming.length > 0 ? v.phrase[v.next - 1]! : how;
      const i = v.phrase.findIndex((n, k) => k >= back && k < back + 3 && n.rest);
      const to = i >= 0 ? v.phrase[i]!.p : NaN;
      if (!last.rest && to === to && to !== from && Math.abs(to - from) <= 4 && goes(this.r, from, to) && !this.rubs(v, to)) {
        const k = v.coming.length;
        const glide = (how.cover ? 0.24 : 0.12) + Math.abs(to - from) * 0.014;
        t = Math.max(t, how.cover ? 0.5 : 0.4);
        hint[`to${k}`] = tune(this.r, to) - here;
        hint[`at${k}`] = t;
        hint[`for${k}`] = glide;
        v.coming.push({ p: to, by: at + t + glide, back });
        v.next = i + 1;
      }
    }
    if (how.lean) {
      // Asking: a long slide up from the note below, onto this one, and there it stays.
      const below = this.neighbour(p, -1);
      if (below !== p) {
        hint.from = tune(this.r, below) - here;
        hint.grace = 0.09;
        hint.glide = 0.26;
      }
    }
    const sh = how.shake ? this.r.shakes.get(mod12(p)) : undefined;
    if (sh) {
      hint.under = sh.under;
      hint.over = sh.over;
      hint.rate = sh.rate * (0.92 + v.r() * 0.16) * (how.cover ? 0.85 : 1);
    }
    if (how.cover) hint.cover = how.cover;
    return this.note(v, at, cause, p, how.vel, how.role, p + v.shift < -1 ? JOR : BAJ, hint);
  }

  /** Text that lands on a ringing note moves it to the next one. */
  private pull(v: Voice, at: number): Gesture[] {
    const s = v.held!;
    const next = this.peek(v);
    const dt = at - v.lastOn;
    if (!v.canPull || v.due < Infinity || !next || v.coming.length > 0 || s.place !== "prose" || s.opens) return [];
    if (dt < Math.max(0.12, v.gap * 0.4) || this.crowded(at, v)) return [];
    const far = Math.abs(next.p - v.at);
    if (far === 0 || far > 5 || !goes(this.r, v.at, next.p) || this.rubs(v, next.p)) return [];
    v.canPull = false;
    v.held = null;
    v.next += 1;
    v.since += 1;
    v.gap = Math.max(v.gap, dt + 0.17 * next.long + 0.04);
    this.onsets.push(at);
    return [this.slur(v, at, at, next.p, 0.36 + (next.rest ? 0.05 : 0), 0.07 + far * 0.012)];
  }

  private slur(v: Voice, at: number, cause: number, p: number, vel: number, glide: number): Note {
    v.at = p;
    v.lastPull = at;
    return this.note(v, at, cause, p, vel, "lead", BAJ, { pull: 1, glide });
  }

  private bass(v: Voice, at: number, cause: number, vel: number, broad = false): Note {
    const house = mod12(this.r.houses[v.house % this.r.houses.length]!);
    // Whichever open string this stretch leans on agrees with better.
    const clash = (a: number): number => [0, 6, 4, 2, 1.5, 0.5, 5, 0.3, 2, 1, 4, 6][mod12(house - a)]!;
    const open = clash(this.r.open) < clash(0) - 0.4;
    v.lastBass = at;
    return this.note(v, at, cause, open ? this.r.open - 12 : -12, vel, "bass", open ? OPEN : KHARAJ, broad ? { broad: 1 } : {});
  }

  private side(v: Voice, at: number, cause: number, vel: number): Note {
    const high = v.r() < 0.35;
    return this.note(v, at, cause, high ? 12 : this.r.open, vel + v.r() * 0.03, "color", high ? CHIKARI_HIGH : CHIKARI);
  }

  /** The same, but only if the silence lasts. */
  private touch(v: Voice, at: number, cause: number, vel: number): void {
    this.later.push(this.side(v, at, cause, vel));
  }

  private note(
    v: Voice, at: number, cause: number, p: number, vel: number, role: Role, string: number,
    hint: Record<string, number> = {},
  ): Note {
    let where = p;
    if (role === "lead" || string === TARAF) {
      where += v.shift;
      if (where > 21) where -= 12;
      if (where < -14) where += 12;
    }
    const quiet = this.follows(v) ? 0.1 : 0;
    // Nobody at a desk should ever be startled by one note.
    if (vel > 0.54) vel = 0.54 + (vel - 0.54) * 0.35;
    const pan = PAN[v.scene.seat % PAN.length]!;
    return {
      type: "note", stream: v.stream, at, cause, role,
      midi: this.sa + tune(this.r, where),
      vel: Math.max(0.05, Math.min(0.95, vel - quiet)),
      hold: Infinity,
      pan: role === "lead" ? pan : pan * 0.6 + (role === "bass" ? 0 : 0.12),
      near: v.scene.near,
      hint: { ...hint, string, raga: this.raga, sa: this.sa, p: where },
    };
  }
}

const same = (a: Phrase, b: Phrase): boolean => a.length === b.length && a.every((n, i) => n.p === b[i]!.p && n.kan === b[i]!.kan);

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x3c6ef372, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}
