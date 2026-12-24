import type { Gesture, Instrument, Note } from "../../core/types";
import { Room } from "../../dsp/room";
import { clamp, db, hz, pole } from "../../dsp/util";
import { rng, type Rng } from "../../music/rng";
import { LOWEST, SIZE, TONES, tables } from "./tone";

/**
 * Clarinets on one pair of lungs.
 *
 * Every stream has a choir: a few chairs, each with one reed sounding at a
 * time, and one supply of air between them. A note is a push of air. It opens
 * the reed it names, leans on it, and lifts whatever else is still sounding a
 * little. Between pushes the air leaks, everything sinks together, and after a
 * couple of seconds only a thread of it is left. Nothing here can start or
 * keep a sound going without a note.
 *
 * How hard a reed is blown decides loudness and tone at once: the harmonics
 * move between a real clarinet's pp and its mf (measured.ts).
 */
export interface Voicing {
  /** A reed blown as hard as it gets here, dB. */
  readonly loud: number;
  /** dB between that and barely speaking. */
  readonly range: number;
  /** Seconds a reed takes to open, at 500 Hz. Lower ones are slower. */
  readonly speak: number;
  /** Seconds one reed takes to close when its chair moves to another note. */
  readonly slur: number;
  /** Air left when a push has run out. */
  readonly hang: number;
  /** Seconds for that last thread to go too. */
  readonly thread: number;
  /** How far a push lifts the whole chord, as a share of the range. */
  readonly swell: number;
  /** Breath in the tone, dB under it, and at the moment it starts. */
  readonly hiss: number;
  readonly chiff: number;
  /** Lid open and shut, Hz. */
  readonly open: number;
  readonly shut: number;
  readonly wetNear: number;
  readonly wetFar: number;
  /** dB down in the next room. */
  readonly far: number;
}

export const VOICING: Voicing = {
  loud: -22, range: 32, speak: 0.026, slur: 0.075, hang: 0.5, thread: 9, swell: 0.14, hiss: -36, chiff: -21,
  open: 6200, shut: 620, wetNear: 0.24, wetFar: 0.5, far: 8,
};

export const S = 0;
export const A = 1;
export const T = 2;
export const B = 3;
/** Chairs beside the four, for a sound that comes and goes. */
export const X = 4;

/** dB on a thinking note: level, not brightness. It belongs about 10 dB under prose. At 15 it sounds stuck. */
const LID = 4;
const STEP = 64;
const CHOIRS = 5;
const REEDS = 40;
const QUEUE = 64;

/** What a chair keeps of its push once it has been said: tune, middle, middle, floor. */
const KEEP = [0.56, 0.44, 0.44, 0.5, 0.42];
/** Seconds for the lean to wear off. A tune is held; the middle gives way. */
const WANE = [1.25, 0.6, 0.6, 0.9, 0.5];

class Reed {
  on = false;
  choir = 0;
  chair = 0;
  midi = 60;
  tone = 0;
  phase = 0;
  inc = 0;
  incTo = 0;
  born = 0;
  /** 0 shut, 1 open. */
  gate = 0;
  opening = 0;
  closing = false;
  close = 1;
  letGo = Infinity;
  /** Seconds it takes to go, once it's let go. */
  over = 0.22;
  lean = 0;
  leanTo = 0;
  wane = 1;
  keep = 0.5;
  puff = 0;
  amp = 0;
  mix = 0;
  breath = 0;
  gl = 1;
  gr = 1;
  // A lip is never quite still.
  drift = 0;
  shake = 0;
  // The band of breath around the note.
  lo = 0;
  bp = 0;
  f = 0.1;
}

class Choir {
  stream = "";
  air = 0;
  airTo = 0;
  leak = 0;
  /** What every push does to everyone, on top. */
  swell = 0;
  swellTo = 0;
  near = 1;
  nearTo = 1;
  cover = 0;
  coverTo = 0;
  fresh = true;
  /** gain, dry, wet, lowpass. */
  readonly mix = new Float64Array(4);
  z1l = 0;
  z2l = 0;
  z1r = 0;
  z2r = 0;
  last = 0;
  readonly l = new Float32Array(STEP);
  readonly r = new Float32Array(STEP);
}

export class Reeds implements Instrument {
  private readonly reeds: Reed[] = [];
  private readonly choirs: Choir[] = [];
  private readonly queue: (Note | null)[] = new Array<Note | null>(QUEUE).fill(null);
  private waiting = 0;
  private frame = 0;
  private busy = 0;
  private readonly pp: Float32Array;
  private readonly mf: Float32Array;
  private readonly noise = new Float32Array(STEP);
  private readonly wl = new Float32Array(STEP);
  private readonly wr = new Float32Array(STEP);
  private readonly outL = new Float32Array(STEP);
  private readonly outR = new Float32Array(STEP);
  private left = 0;
  private readonly room: Room;
  private readonly r: Rng;
  private seed = 1;
  private readonly aAir: number;
  private readonly aLean: number;
  private readonly aSeat: number;
  private readonly aGlide: number;
  private readonly aDrift: number;
  private readonly chiffFall: number;
  private readonly hiss: number;
  private readonly sag: number;

  constructor(private readonly rate: number, seed: number, readonly v: Voicing = VOICING) {
    const t = tables(rate);
    this.pp = t.pp;
    this.mf = t.mf;
    for (let i = 0; i < REEDS; i++) this.reeds.push(new Reed());
    for (let i = 0; i < CHOIRS; i++) this.choirs.push(new Choir());
    this.room = new Room(rate, { tail: 1.9, high: 0.32, low: 0.9, size: 1.25, gap: 0.016, cut: 170 });
    this.r = rng(seed ^ 0x2f6e2b1);
    this.seed = (seed * 2654435761) >>> 0 || 1;
    const blocks = rate / STEP;
    this.aAir = 1 - Math.exp(-1 / (0.03 * blocks));
    this.aLean = 1 - Math.exp(-1 / (0.02 * blocks));
    this.aSeat = 1 - Math.exp(-1 / (0.25 * blocks));
    this.aGlide = 1 - Math.exp(-1 / (0.07 * blocks));
    this.aDrift = 1 - Math.exp(-1 / (0.12 * blocks));
    this.chiffFall = Math.exp(-1 / (0.016 * blocks));
    this.hiss = db(v.hiss);
    this.sag = Math.exp(-1 / (0.24 * blocks));
  }

  play(g: Gesture): void {
    if (g.type === "damp") {
      for (let q = 0; q < QUEUE; q++) {
        const n = this.queue[q];
        if (n && n.stream === g.stream && n.cause < g.cause) {
          this.queue[q] = null;
          this.waiting--;
        }
      }
      for (let c = 0; c < CHOIRS; c++) {
        if (this.choirs[c]!.stream !== g.stream) continue;
        for (const v of this.reeds) if (v.on && v.choir === c) this.shut(v, g.over);
      }
      return;
    }
    for (let q = 0; q < QUEUE; q++) {
      if (this.queue[q]) continue;
      this.queue[q] = g;
      this.waiting++;
      return;
    }
  }

  private shut(v: Reed, over: number): void {
    const close = Math.exp(-4.6 / Math.max(1, (over * this.rate) / STEP));
    v.close = v.closing ? Math.min(v.close, close) : close;
    v.closing = true;
  }

  private choir(stream: string): number {
    let quiet = 0;
    for (let i = 0; i < CHOIRS; i++) {
      const c = this.choirs[i]!;
      if (c.stream === stream) return i;
      if (c.last < this.choirs[quiet]!.last) quiet = i;
    }
    const c = this.choirs[quiet]!;
    for (const v of this.reeds) if (v.on && v.choir === quiet) this.shut(v, 0.05);
    c.stream = stream;
    c.air = c.airTo = c.swell = c.swellTo = 0;
    c.cover = c.coverTo = 0;
    c.fresh = true;
    return quiet;
  }

  private fire(n: Note): void {
    const { rate, v } = this;
    const h = n.hint;
    const at = this.choir(n.stream);
    const c = this.choirs[at]!;
    const chair = clamp(h?.chair ?? (n.role === "lead" ? S : n.role === "bass" ? B : A), 0, 4);
    c.last = this.frame;
    c.nearTo = clamp(n.near, 0, 1);
    c.coverTo = clamp(h?.cover ?? 0, 0, 1);
    if (c.fresh || c.air < 0.02) {
      c.near = c.nearTo;
      c.cover = c.coverTo;
      c.fresh = false;
    }
    // Lungs: a push fills part of what's missing, and lasts as long as it's told to.
    const air = clamp(h?.air ?? 0.6, 0, 1);
    c.airTo += (1 - c.airTo) * air;
    c.swellTo = Math.max(c.swellTo, clamp(h?.swell ?? n.vel, 0, 1));
    c.leak = ((1 - v.hang) * STEP) / rate / Math.max(0.2, h?.last ?? 1.8);

    // The others lean over to be in tune with whatever just moved.
    const leave = h?.leave ?? 0;
    let same: Reed | null = null;
    for (let i = 0; i < REEDS; i++) {
      const o = this.reeds[i]!;
      if (!o.on || o.closing || o.choir !== at) continue;
      if (o.chair === chair) {
        if (Math.abs(o.midi - n.midi) < 0.5 && !(h?.anew ?? 0)) same = o;
        else this.shut(o, v.slur * (1 + 0.6 * clamp((60 - o.midi) / 24, 0, 1)));
        continue;
      }
      if (leave & (1 << o.chair)) {
        this.shut(o, 0.32);
        continue;
      }
      // Somebody hanging on to a note that has just started to rub.
      if ((h?.press ?? 0) & (1 << o.chair)) o.leanTo = Math.max(o.leanTo, 0.62);
      const to = o.chair === 0 ? h?.t0 : o.chair === 1 ? h?.t1 : o.chair === 2 ? h?.t2 : o.chair === 3 ? h?.t3 : undefined;
      if (to !== undefined && Math.abs(to - o.midi) < 0.5) {
        o.midi = to;
        o.incTo = hz(to) / rate;
      }
    }

    const vel = clamp(n.vel, 0, 1);
    if (same) {
      // The same note, breathed on again.
      same.leanTo = Math.max(same.leanTo, vel);
      same.puff = Math.max(same.puff, 0.45 * vel);
      same.midi = n.midi;
      same.incTo = hz(n.midi) / rate;
      same.letGo = this.frame + n.hold * rate;
      same.wane = this.waning(chair, h?.short ?? 0);
      same.keep = h?.keep ?? KEEP[chair]! * (1 - 0.7 * (h?.short ?? 0));
      same.over = h?.over ?? 0.22;
      return;
    }
    const o = this.free();
    if (!o.on) this.busy++;
    const f = hz(n.midi);
    o.on = true;
    o.choir = at;
    o.chair = chair;
    o.midi = n.midi;
    o.tone = clamp(Math.round(n.midi) - LOWEST, 0, TONES - 1) * SIZE;
    o.phase = this.r();
    o.inc = (f * Math.pow(2, -7 / 1200)) / rate;
    o.incTo = f / rate;
    o.born = this.frame;
    o.gate = 0;
    // A long tube takes longer to fill.
    o.opening = STEP / rate / (v.speak * clamp(Math.pow(500 / f, 0.42), 0.75, 2) * (1.25 - 0.4 * vel));
    o.closing = false;
    o.close = 1;
    o.letGo = this.frame + n.hold * rate;
    o.lean = o.leanTo = vel;
    o.wane = this.waning(chair, h?.short ?? 0);
    o.keep = h?.keep ?? KEEP[chair]! * (1 - 0.7 * (h?.short ?? 0));
    o.over = h?.over ?? 0.22;
    o.puff = 1;
    o.amp = 0;
    o.breath = 0;
    o.mix = 0;
    o.drift = 0;
    o.shake = 0;
    o.lo = o.bp = 0;
    o.f = 2 * Math.sin(Math.PI * Math.min(0.12, clamp(f * 3, 600, 2300) / rate));
    // Never far to one side: this lives in headphones.
    const p = (clamp(n.pan, -1, 1) * 0.85 + 1) * (Math.PI / 4);
    o.gl = Math.cos(p) * Math.SQRT2;
    o.gr = Math.sin(p) * Math.SQRT2;
  }

  private waning(chair: number, short: number): number {
    return Math.exp(-STEP / this.rate / (WANE[chair]! * (1 - 0.88 * short)));
  }

  private free(): Reed {
    let quiet = this.reeds[0]!;
    for (const o of this.reeds) {
      if (!o.on) return o;
      if (o.amp < quiet.amp) quiet = o;
    }
    return quiet;
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    let s = 0;
    while (s < n) {
      if (this.left === 0) {
        this.block();
        this.left = STEP;
      }
      const take = Math.min(n - s, this.left);
      const at = STEP - this.left;
      for (let i = 0; i < take; i++) {
        l[s + i] = l[s + i]! + this.outL[at + i]!;
        r[s + i] = r[s + i]! + this.outR[at + i]!;
      }
      this.left -= take;
      s += take;
    }
  }

  private seat(c: Choir): void {
    const { v } = this;
    c.near += (c.nearTo - c.near) * this.aSeat;
    c.cover += (c.coverTo - c.cover) * this.aSeat;
    const near = c.near;
    c.mix[0] = db(-v.far * (1 - near) + LID * c.cover);
    c.mix[2] = v.wetFar + (v.wetNear - v.wetFar) * near + 0.12 * c.cover;
    c.mix[1] = 1 - 0.5 * c.mix[2]!;
    const lid = Math.max(c.cover, 0.62 * (1 - near));
    c.mix[3] = pole(v.open * Math.pow(v.shut / v.open, lid), this.rate);
  }

  private block(): void {
    const { rate, v, outL, outR, wl, wr, noise, pp, mf } = this;
    const end = this.frame + STEP;
    if (this.waiting > 0) {
      for (let q = 0; q < QUEUE; q++) {
        const n = this.queue[q];
        if (n && n.at * rate < end) {
          this.queue[q] = null;
          this.waiting--;
          this.fire(n);
        }
      }
    }
    outL.fill(0);
    outR.fill(0);
    if (this.busy === 0 && this.room.level < 1e-11) {
      this.frame = end;
      return;
    }
    wl.fill(0);
    wr.fill(0);
    let seed = this.seed;
    for (let s = 0; s < STEP; s++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      noise[s] = seed / 2147483648;
    }

    for (let k = 0; k < CHOIRS; k++) {
      const c = this.choirs[k]!;
      if (c.stream === "") continue;
      // Quickly down to a thread, and then the thread goes too.
      c.airTo = Math.max(0, c.airTo - (c.airTo > v.hang ? c.leak : (v.hang * STEP) / rate / v.thread));
      c.air += (c.airTo - c.air) * this.aAir;
      c.swellTo *= this.sag;
      c.swell += (c.swellTo - c.swell) * this.aAir;
      c.l.fill(0);
      c.r.fill(0);
    }

    for (let k = 0; k < REEDS; k++) {
      const o = this.reeds[k]!;
      if (!o.on) continue;
      const c = this.choirs[o.choir]!;
      if (this.frame >= o.letGo && !o.closing) this.shut(o, o.over);
      if (o.gate < 1 && !o.closing) o.gate = Math.min(1, o.gate + o.opening);
      if (o.closing) o.gate *= o.close;
      o.leanTo *= o.wane;
      o.lean += (o.leanTo - o.lean) * this.aLean;
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      o.drift += (seed / 2147483648 - o.drift) * this.aDrift;
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      o.shake += (seed / 2147483648 - o.shake) * this.aDrift;
      // How hard this reed is blown, 0-1.
      // Losing air costs everyone the same number of decibels, held or not.
      const blow = Math.min(1, (o.keep + (1 - o.keep) * o.lean) * (1 + 0.1 * o.shake) + v.swell * c.swell - (1 - c.air));
      const g = o.gate * o.gate * (3 - 2 * o.gate);
      const amp = Math.pow(10, (v.loud - v.range * (1 - blow)) / 20) * g * Math.min(1, c.air * 14);
      if (o.gate < 1e-3 && o.closing) {
        o.on = false;
        this.busy--;
        continue;
      }
      if (c.air < 1e-3 && this.frame - o.born > rate * 0.1) {
        o.on = false;
        this.busy--;
        continue;
      }
      // The overtones catch before the note does. On the recordings the third
      // harmonic is up in half the time the first one takes.
      const mix = Math.max(0, Math.min(1, (blow - 0.34) * 0.95 + 0.22 * o.shake + 0.3 * (1 - g) * (o.closing ? 0 : 1)));
      o.inc += (o.incTo - o.inc) * this.aGlide;
      const inc = o.inc * (1 + o.drift * 0.0042) * SIZE;
      const breath = amp * this.hiss + this.chiffOf(o, blow);
      const da = (amp - o.amp) / STEP;
      const dm = (mix - o.mix) / STEP;
      const dn = (breath - o.breath) / STEP;
      let a = o.amp;
      let m = o.mix;
      let b = o.breath;
      let { lo, bp } = o;
      const { tone, f, gl, gr } = o;
      const { l, r } = c;
      let pos = o.phase * SIZE;
      for (let s = 0; s < STEP; s++) {
        const i = pos | 0;
        const x = pos - i;
        const p0 = tone + i;
        const p1 = tone + ((i + 1) & (SIZE - 1));
        const u = pp[p0]! + (pp[p1]! - pp[p0]!) * x;
        const w = mf[p0]! + (mf[p1]! - mf[p0]!) * x;
        pos += inc;
        if (pos >= SIZE) pos -= SIZE;
        lo += f * bp;
        const hi = noise[s]! - lo - bp * 0.9;
        bp += f * hi;
        a += da;
        m += dm;
        b += dn;
        const y = (u + (w - u) * m) * a + bp * b;
        l[s] = l[s]! + y * gl;
        r[s] = r[s]! + y * gr;
      }
      o.phase = pos / SIZE;
      o.lo = lo;
      o.bp = bp;
      o.amp = amp;
      o.mix = mix;
      o.breath = breath;
      o.puff *= this.chiffFall;
    }
    this.seed = seed;

    const near = this.outL;
    for (let k = 0; k < CHOIRS; k++) {
      const c = this.choirs[k]!;
      if (c.stream === "") continue;
      this.seat(c);
      const gain = c.mix[0]!;
      const dry = c.mix[1]! * gain;
      const wet = c.mix[2]! * gain;
      const a = c.mix[3]!;
      let { z1l, z2l, z1r, z2r } = c;
      const { l, r } = c;
      for (let s = 0; s < STEP; s++) {
        z1l += (l[s]! - z1l) * a + 1e-20;
        z2l += (z1l - z2l) * a;
        z1r += (r[s]! - z1r) * a + 1e-20;
        z2r += (z1r - z2r) * a;
        near[s] = near[s]! + z2l * dry;
        outR[s] = outR[s]! + z2r * dry;
        wl[s] = wl[s]! + z2l * wet;
        wr[s] = wr[s]! + z2r * wet;
      }
      c.z1l = z1l;
      c.z2l = z2l;
      c.z1r = z1r;
      c.z2r = z2r;
    }
    this.room.render(wl, wr, outL, outR, STEP);
    this.frame = end;
  }

  /** Air that gets past the reed before it catches. */
  private chiffOf(o: Reed, blow: number): number {
    return o.puff < 1e-3 ? 0 : db(this.v.loud - this.v.range * 0.5 * (1 - blow) + this.v.chiff) * o.puff;
  }

  get silent(): boolean {
    return this.waiting === 0 && this.busy === 0 && this.room.level < 1e-10;
  }
}
