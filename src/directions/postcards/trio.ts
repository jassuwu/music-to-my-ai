import type { Gesture, Instrument, Note, Pack, Zone } from "../../core/types";
import { Room } from "../../dsp/room";
import { clamp, db, fall, flush, hz, pole } from "../../dsp/util";
import { mod12 } from "./fields";

/**
 * Three players in one room, soft mallets and a thumb.
 *
 * The vibraphone and marimba are recordings, one side of a stereo pair each,
 * put back in their places here. The vibraphone has a pedal: a new chord lifts
 * it, and only bars that belong to the new chord go on ringing. The kalimba is
 * worked out, because every recorded one brings its neighbours: tines nobody
 * played, ringing in their own tuning. See lab/postcards/tines.ts for how close
 * it is to thirty-eight real ones.
 */

/** Who plays it. `hint.who` on every note. */
export const VIBES = 0;
export const MARIMBA = 1;
export const KALIMBA = 2;

interface Part {
  /** dBFS over the first 400 ms at vel 1, and how far below that vel 0 sits. */
  readonly loud: number;
  readonly range: number;
  /** Tone at vel 0 and vel 1 around middle C, Hz. */
  readonly dark: number;
  readonly bright: number;
  /** Sent to the room, close and next door. */
  readonly near: number;
  readonly far: number;
  /** The softer recording is used below this. */
  readonly soft: number;
}
export const PARTS: readonly Part[] = [
  { loud: -21.3, range: 25, dark: 1000, bright: 4400, near: 0.26, far: 0.6, soft: 0.5 },
  { loud: -22.5, range: 24, dark: 620, bright: 3200, near: 0.18, far: 0.55, soft: 0.44 },
  { loud: -21.8, range: 24, dark: 1500, bright: 5200, near: 0.27, far: 0.6, soft: 0 },
];
/** dB quieter next door. */
const FAR = 6;
/** A tine: its overtone, how far under and how long; the knock of the box. */
export const TINE = { ratio: 6.2, over: -17.5, overtone: 0.17, knock: -8, box: 0.06, ring: 2.65, halves: 8.2 };
/** Seconds for a tine to fall 60 dB. */
export const ringing = (midi: number): number => clamp(TINE.ring * 2 ** (-(midi - 64) / TINE.halves), 0.3, 3.4);

/** dB on a thinking note: level, not brightness. It belongs about 10 dB under prose. At 15 it sounds stuck. */
const LID = 0.3;
const BARS = 48;
const TINES = 20;
const BLOCK = 128;

class Bar {
  on = false;
  stream = "";
  who = 0;
  midi = 0;
  x: Float32Array = new Float32Array(4);
  pos = 0;
  rate = 1;
  start = 0;
  until = Infinity;
  env = 1;
  drop = 1;
  /** The dampers half down: a little lost every sample. */
  sag = 1;
  gl = 0;
  gr = 0;
  wet = 0;
  a = 1;
  z1 = 0;
  z2 = 0;
}

class Tine {
  on = false;
  stream = "";
  midi = 0;
  start = 0;
  until = Infinity;
  env = 1;
  drop = 1;
  gl = 0;
  gr = 0;
  wet = 0;
  up = 0;
  climb = 1;
  // Three things turning and dying: the tine, its overtone, the box.
  readonly re = new Float64Array(3);
  readonly im = new Float64Array(3);
  readonly c = new Float64Array(3);
  readonly s = new Float64Array(3);
}

export class Trio implements Instrument {
  private readonly bars: Bar[] = [];
  private readonly tines: Tine[] = [];
  private readonly packs: readonly (readonly Zone[])[];
  private readonly rates: readonly number[];
  private readonly room: Room;
  private frame = 0;
  private hit = 0;
  private loud = 0;
  private readonly dl = new Float32Array(BLOCK);
  private readonly dr = new Float32Array(BLOCK);
  private readonly wl = new Float32Array(BLOCK);
  private readonly wr = new Float32Array(BLOCK);

  constructor(private readonly rate: number, vibes: Pack, marimba: Pack) {
    this.packs = [vibes.zones, marimba.zones];
    this.rates = [vibes.rate, marimba.rate];
    for (let i = 0; i < BARS; i++) this.bars.push(new Bar());
    for (let i = 0; i < TINES; i++) this.tines.push(new Tine());
    this.room = new Room(rate, { tail: 1.9, high: 0.34, low: 0.85, size: 1.1, gap: 0.014, cut: 190 });
  }

  play(g: Gesture): void {
    const at = Math.max(this.frame, Math.round(g.at * this.rate));
    if (g.type === "damp") {
      const drop = fall(g.over * 1.7, this.rate);
      for (const v of this.bars) if (v.on && v.start < at && (g.stream === "" || v.stream === g.stream)) this.let(v, at, drop);
      for (const v of this.tines) if (v.on && v.start < at && (g.stream === "" || v.stream === g.stream)) this.let(v, at, drop);
      return;
    }
    const lift = g.hint?.lift;
    if (lift !== undefined) {
      const keep = g.hint?.keep ?? 0;
      const drop = fall(lift, this.rate);
      for (const v of this.bars) if (v.on && v.who === VIBES && v.start < at && ((keep >> mod12(v.midi)) & 1) === 0) this.let(v, at, drop);
      // The marimba has no pedal, but a low bar left over a half step from the
      // new chord gets a hand on it.
      const grinds = (midi: number): boolean => ((keep >> mod12(midi)) & 1) === 0 && ((keep >> mod12(midi + 1)) & 1 || (keep >> mod12(midi - 1)) & 1) === 1;
      const hand = fall(0.35, this.rate);
      for (const v of this.bars) if (v.on && v.who === MARIMBA && v.midi < 62 && v.start < at && grinds(v.midi)) this.let(v, at, hand);
    }
    if (g.hint?.who === KALIMBA) this.pluck(g, at);
    else this.strike(g, at, g.hint?.who === MARIMBA ? MARIMBA : VIBES);
  }

  private let(v: Bar | Tine, at: number, drop: number): void {
    // Whoever lets go first, and whoever is quicker about it, wins.
    if (v.until <= this.frame) v.drop = Math.min(v.drop, drop);
    else {
      v.drop = drop;
      v.until = Math.min(v.until, at);
    }
  }

  private place(v: Bar | Tine, g: Note, gain: number): void {
    const p = (clamp(g.pan, -0.6, 0.6) + 1) * (Math.PI / 4);
    v.gl = gain * Math.cos(p) * Math.SQRT2;
    v.gr = gain * Math.sin(p) * Math.SQRT2;
  }

  private strike(g: Note, at: number, who: number): void {
    const part = PARTS[who]!;
    const vel = clamp(g.vel, 0, 1);
    const near = clamp(g.near, 0, 1);
    const veil = g.hint?.veil ?? 0;
    const want = vel < part.soft ? 0 : 1;
    let zone: Zone | null = null;
    let cost = Infinity;
    for (const z of this.packs[who]!) {
      const c = Math.abs(z.root - g.midi) + ((z.vel > 0.5 ? 1 : 0) === want ? 0 : 30);
      if (c < cost) [cost, zone] = [c, z];
    }
    if (!zone) return;
    // The mallet lands on a bar that's already moving, and takes over from it.
    for (const o of this.bars) if (o.on && o.who === who && o.midi === g.midi && o.stream === g.stream && o.start < at) this.let(o, at, fall(0.09, this.rate));
    // Marimba bars don't have a pedal. Down low, two neighbours at once is mud,
    // so the last one gets a hand on it.
    if (who === MARIMBA && g.midi < 62) {
      for (const o of this.bars) if (o.on && o.who === who && o.midi !== g.midi && Math.abs(o.midi - g.midi) < 3.5 && o.stream === g.stream && o.start < at) this.let(o, at, fall(0.45, this.rate));
    }
    const v = this.free();
    v.on = true;
    v.stream = g.stream;
    v.who = who;
    v.midi = g.midi;
    v.x = zone.channels[0]!;
    v.pos = 0;
    v.rate = (2 ** ((g.midi - zone.root) / 12) * this.rates[who]!) / this.rate;
    v.start = at;
    v.until = Number.isFinite(g.hold) ? at + g.hold * this.rate : Infinity;
    // A mallet left on the bar.
    v.drop = fall(0.16, this.rate);
    v.env = 1;
    v.sag = g.hint?.air ? fall(g.hint.air, this.rate) : 1;
    // Ears hear the top sooner than the bottom.
    const even = g.midi > 67 ? (67 - g.midi) * 0.17 : 0;
    this.place(v, g, db(part.loud - part.range * (1 - vel) - FAR * (1 - near) + LID * veil + even - zone.level));
    v.wet = part.far + (part.near - part.far) * near + 0.12 * veil;
    const tone = part.dark * (part.bright / part.dark) ** vel * 2 ** (((g.midi - 60) / 12) * 0.7);
    v.a = pole(clamp(tone * (0.5 + 0.5 * near) * (1 - 0.45 * veil), 220, 7000), this.rate);
    v.z1 = v.z2 = 0;
  }

  private free(): Bar {
    let quiet = this.bars[0]!;
    let least = Infinity;
    for (const v of this.bars) {
      if (!v.on) return v;
      const e = (v.gl + v.gr) * v.env * Math.exp(-(v.pos / 48000) * 0.8);
      if (e < least) [least, quiet] = [e, v];
    }
    return quiet;
  }

  private pluck(g: Note, at: number): void {
    const part = PARTS[KALIMBA]!;
    const { rate } = this;
    const vel = clamp(g.vel, 0, 1);
    const near = clamp(g.near, 0, 1);
    let v = this.tines[0]!;
    let least = Infinity;
    for (const o of this.tines) {
      if (o.on && o.midi === g.midi && o.stream === g.stream && o.start < at) this.let(o, at, fall(0.05, rate));
      // The other thumb comes down on the tine it leaned on.
      if (o.on && o.midi === g.hint?.off && o.stream === g.stream && o.start < at) this.let(o, at, fall(0.2, rate));
      const e = o.on ? Math.hypot(o.re[0]!, o.im[0]!) * (o.gl + o.gr) * o.env : -1;
      if (e < least) [least, v] = [e, o];
    }
    const own = ++this.hit;
    v.on = true;
    v.stream = g.stream;
    v.midi = g.midi;
    v.start = at;
    v.until = Number.isFinite(g.hold) ? at + g.hold * rate : Infinity;
    v.drop = fall(0.12, rate);
    v.env = 1;
    v.up = 0;
    // The flesh of a thumb: slower off the tine when it's soft.
    v.climb = 1 / ((0.0042 - 0.0018 * vel) * rate);
    const ring = ringing(g.midi);
    const k = 6.908 / ring;
    const even = g.midi > 72 ? (72 - g.midi) * 0.26 : 0;
    // Level is meant over the first 400 ms, as it is for the recordings.
    const whole = Math.sqrt((1 - Math.exp(-0.8 * k)) / (1.6 * k));
    this.place(v, g, db(part.loud - part.range * (1 - vel) - FAR * (1 - near) + even) / whole);
    v.wet = part.far + (part.near - part.far) * near;
    // Filed by hand: each tine a hair off, always the same hair.
    const f = hz(g.midi + 0.018 * Math.sin(g.midi * 12.9898));
    const open = part.dark * (part.bright / part.dark) ** vel * (0.5 + 0.5 * near);
    const muffle = 1 / (1 + ((f * TINE.ratio) / open) ** 2 * 0.4 + ((f * TINE.ratio) / 4700) ** 4);
    this.spin(v, 0, f, ring, 1);
    this.spin(v, 1, f * (TINE.ratio + 0.25 * Math.sin(g.midi * 78.233)), TINE.overtone, db(TINE.over) * 2.2 * muffle);
    this.spin(v, 2, 205 + 9 * ((own * 7) % 5) + (g.midi - 72) * 2, TINE.box, db(TINE.knock) * (0.7 + 0.6 * vel) * near);
  }

  private spin(v: Tine, i: number, f: number, ring: number, amp: number): void {
    const w = (2 * Math.PI * Math.min(f, this.rate * 0.45)) / this.rate;
    const d = fall(ring, this.rate);
    v.c[i] = Math.cos(w) * d;
    v.s[i] = Math.sin(w) * d;
    v.re[i] = 0;
    v.im[i] = amp;
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    for (let at = 0; at < n; at += BLOCK) this.block(l, r, at, Math.min(BLOCK, n - at));
  }

  private block(l: Float32Array, r: Float32Array, at: number, n: number): void {
    const { dl, dr, wl, wr } = this;
    dl.fill(0);
    dr.fill(0);
    wl.fill(0);
    wr.fill(0);
    const end = this.frame + n;
    for (const v of this.bars) if (v.on && v.start < end) this.bar(v, n);
    for (const v of this.tines) if (v.on && v.start < end) this.tine(v, n);
    this.room.render(wl, wr, dl, dr, n);
    let sum = 0;
    for (let s = 0; s < n; s++) {
      l[at + s]! += dl[s]!;
      r[at + s]! += dr[s]!;
      sum += dl[s]! * dl[s]! + dr[s]! * dr[s]!;
    }
    this.loud = sum / n;
    this.frame = end;
  }

  private bar(v: Bar, n: number): void {
    const { dl, dr, wl, wr, frame } = this;
    const { x, rate, a, gl, gr, wet, drop, sag } = v;
    const last = x.length - 2;
    const dry = 1 - wet * 0.5;
    const lift = v.until - frame;
    const go = Math.min(drop, sag);
    let { pos, env, z1, z2 } = v;
    for (let s = Math.max(0, v.start - frame); s < n; s++) {
      const i = pos | 0;
      if (i >= last || env < 1e-5) {
        v.on = false;
        break;
      }
      // Nothing here above 3 kHz to speak of: a straight line is close enough.
      z1 += (x[i]! + (x[i + 1]! - x[i]!) * (pos - i) - z1) * a;
      z2 += (z1 - z2) * a;
      env *= s >= lift ? go : sag;
      const yl = z2 * gl * env;
      const yr = z2 * gr * env;
      dl[s]! += yl * dry;
      dr[s]! += yr * dry;
      wl[s]! += yl * wet;
      wr[s]! += yr * wet;
      pos += rate;
    }
    v.pos = pos;
    v.env = env;
    v.z1 = flush(z1);
    v.z2 = flush(z2);
  }

  private tine(v: Tine, n: number): void {
    const { dl, dr, wl, wr, frame } = this;
    const { re, im, c, s: sn, gl, gr, wet, drop, climb } = v;
    const dry = 1 - wet * 0.5;
    const lift = v.until - frame;
    let { env, up } = v;
    let r0 = re[0]!, i0 = im[0]!, r1 = re[1]!, i1 = im[1]!, r2 = re[2]!, i2 = im[2]!;
    const c0 = c[0]!, s0 = sn[0]!, c1 = c[1]!, s1 = sn[1]!, c2 = c[2]!, s2 = sn[2]!;
    for (let s = Math.max(0, v.start - frame); s < n; s++) {
      let t = r0 * c0 - i0 * s0;
      i0 = r0 * s0 + i0 * c0;
      r0 = t;
      t = r1 * c1 - i1 * s1;
      i1 = r1 * s1 + i1 * c1;
      r1 = t;
      t = r2 * c2 - i2 * s2;
      i2 = r2 * s2 + i2 * c2;
      r2 = t;
      if (up < 1) up = Math.min(1, up + climb);
      if (s >= lift) env *= drop;
      const y = (r0 + r1 + r2) * env * up * up * (3 - 2 * up);
      dl[s]! += y * gl * dry;
      dr[s]! += y * gr * dry;
      wl[s]! += y * gl * wet;
      wr[s]! += y * gr * wet;
    }
    re[0] = r0; im[0] = i0;
    re[1] = flush(r1); im[1] = flush(i1);
    re[2] = flush(r2); im[2] = flush(i2);
    v.env = env;
    v.up = up;
    if ((Math.abs(r0) + Math.abs(i0)) * env * (gl + gr) < 3e-7) v.on = false;
  }

  get silent(): boolean {
    for (const v of this.bars) if (v.on) return false;
    for (const v of this.tines) if (v.on) return false;
    return this.loud < 1e-11 && this.room.level < 1e-11;
  }

  /** For the lab. */
  get sounding(): number {
    let n = 0;
    for (const v of this.bars) if (v.on) n++;
    for (const v of this.tines) if (v.on) n++;
    return n;
  }
}
