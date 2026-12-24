import type { Gesture, Instrument, Note, Pack, Zone } from "../../core/types";
import { Room } from "../../dsp/room";
import { clamp, db, fall, flush, hz, pole } from "../../dsp/util";
import { HOW } from "./composer";
import { Halo } from "./halo";
import { STRINGS } from "./fretboard";

/**
 * A nylon-string guitar, one voice to a string. A new note on a string ends the
 * old one, because a finger had to touch it to play it. Everything in the pack
 * was recorded string by string, so the D on the fourth string and the D on the
 * fifth are different notes here, as they are in your hands.
 */
export const SHAPE = {
  /** Level of a note at vel 1, dBFS RMS over its first 400 ms. */
  loud: -23.3,
  /** How far below that vel 0 sits, dB. */
  range: 25,
  /** Lowpass at vel 0 and at vel 1, Hz. */
  dark: 2600,
  bright: 9000,
  /** What's left of everything over 600 Hz. A dead room and a close microphone hear more of it than you do. */
  warm: 0.45,
  /** dB quieter in the next room, and how much of the top goes with it. */
  far: 11.5,
  shut: 0.5,
  /** Share of a note that goes to the walls, close by and next door. */
  wetNear: 0.2,
  wetFar: 0.62,
  /** What the resting strings are given of it. Lands about 23 dB under the note. */
  halo: 0.0022,
};

/** dB on a thinking note: level, not brightness. It belongs about 10 dB under prose. At 15 it sounds stuck. */
const LID = -2.8;
const VOICES = 40;
const SEATS = 4;
const BLOCK = 512;

/** What a finger is doing to one string. */
class Voice {
  on = false;
  seat = 0;
  string = 0;
  midi = 0;
  data: Float32Array = new Float32Array(4);
  /** Read heads. One for a plain note; a harmonic is the string heard from two or three points at once. */
  heads = 1;
  apart = 0;
  pos = 0;
  rate = 1;
  /** Per-sample factor on the rate while a slide is moving, and how long it lasts. */
  bend = 1;
  bending = 0;
  start = 0;
  env = 1;
  drop = 1;
  /** Frame from which `drop` applies. */
  letGo = Infinity;
  rise = 0;
  climb = 1;
  gl = 0;
  gr = 0;
  send = 0;
  a = 1;
  /** Where the filter is heading, and how fast. A palm closes it as the note dies. */
  aEnd = 1;
  close = 0;
  z1 = 0;
  z2 = 0;
  z3 = 0;
  /** What gets through over 600 Hz. */
  warm = 1;
  loud = 0;
}

/** One guitar: whose it is, what each string is doing, and what the others hear. */
class Seat {
  stream = "";
  used = -1;
  readonly now: (Voice | null)[] = [null, null, null, null, null, null];
  readonly zone: (Zone | null)[] = [null, null, null, null, null, null];
  readonly halo: Halo;
  constructor(rate: number) {
    this.halo = new Halo(rate);
  }
}

export class Guitar implements Instrument {
  private readonly voices: Voice[] = [];
  private readonly seats: Seat[] = [];
  /** Zones by string. */
  private readonly neck: Zone[][] = [[], [], [], [], [], []];
  private readonly noises: Zone[];
  private frame = 0;
  private readonly room: Room;
  private readonly bus = new Float32Array(BLOCK);
  private readonly wl = new Float32Array(BLOCK);
  private readonly wr = new Float32Array(BLOCK);
  private readonly rl = new Float32Array(BLOCK);
  private readonly rr = new Float32Array(BLOCK);
  private readonly aWarm: number;
  private readonly walls: Porch;
  private quiet = 0;

  constructor(
    private readonly rate: number,
    pack: Pack,
  ) {
    for (const z of pack.zones) if (z.kind === "note") this.neck[clamp(z.take, 0, STRINGS - 1)]!.push(z);
    this.noises = pack.zones.filter((z) => z.kind === "noise");
    for (let i = 0; i < VOICES; i++) this.voices.push(new Voice());
    for (let i = 0; i < SEATS; i++) this.seats.push(new Seat(rate));
    this.packRate = pack.rate;
    this.aWarm = pole(600, rate);
    // A covered porch: boards underfoot, one wall behind, and then outdoors.
    this.room = new Room(rate, { tail: 1.05, high: 0.42, low: 0.85, size: 0.95, gap: 0.014, cut: 170 });
    this.walls = new Porch(rate);
  }
  private readonly packRate: number;

  private seat(stream: string): Seat {
    let old = this.seats[0]!;
    for (const s of this.seats) {
      if (s.stream === stream) {
        s.used = this.frame;
        return s;
      }
      if (s.used < old.used) old = s;
    }
    for (let i = 0; i < STRINGS; i++) this.quash(old, i, 0.05);
    old.stream = stream;
    old.used = this.frame;
    return old;
  }

  play(g: Gesture): void {
    if (g.type === "damp") {
      const s = this.seat(g.stream);
      for (let i = 0; i < STRINGS; i++) this.quash(s, i, g.over * 1.5, g.at * this.rate);
      s.halo.damp(g.over);
      return;
    }
    this.quiet = 0;
    const s = this.seat(g.stream);
    const h = g.hint ?? {};
    const string = clamp(Math.round(h.string ?? 5), 0, STRINGS - 1);
    const lift = h.lift ?? 0;
    const at = Math.max(this.frame, Math.round(g.at * this.rate));
    for (let i = 0; i < STRINGS; i++) if ((lift >> i) & 1 && i !== string) this.quash(s, i, 0.11, at);
    // Someone has moved the harmony. On the other guitars, whatever would grind
    // against the new chord comes off; the rest can ring.
    const chord = h.chord ?? 0;
    if (chord) {
      const has = (midi: number): boolean => ((chord >> (((Math.round(midi) % 12) + 12) % 12)) & 1) === 1;
      for (const o of this.seats) {
        if (o === s) continue;
        for (let i = 0; i < STRINGS; i++) {
          const v = o.now[i];
          // Low down, a whole step grinds as well.
          if (v?.on && !has(v.midi) && (v.midi < 52 || has(v.midi + 1) || has(v.midi - 1))) this.quash(o, i, 0.3, at);
        }
      }
    }
    if (h.how === HOW.hush || h.how === HOW.touch) {
      this.knock(s, g, at, h.how === HOW.touch ? 1 : 0);
      return;
    }
    this.sound(s, string, g, h, at);
  }

  /** Stop one string: a finger touching it, or leaving the fret. */
  private quash(s: Seat, string: number, over: number, at = this.frame): void {
    const v = s.now[string];
    if (!v) return;
    s.now[string] = null;
    if (!v.on) return;
    v.letGo = Math.min(v.letGo, at);
    v.drop = fall(over, this.rate);
  }

  private free(): Voice {
    let least = this.voices[0]!;
    for (const v of this.voices) {
      if (!v.on) return v;
      if (v.loud * v.env < least.loud * least.env) least = v;
    }
    return least;
  }

  /** Nearest recording on this string, by pitch and by how hard it was played. */
  private choose(s: Seat, string: number, midi: number, vel: number, ring: boolean): Zone | null {
    let best: Zone | null = null;
    let cost = Infinity;
    for (const z of this.neck[string]!) {
      const d = Math.abs(z.root - midi);
      let c = d + (d > 2.6 ? (d - 2.6) * 2 : 0) + Math.abs(z.vel - (ring ? Math.max(vel, 0.62) : vel)) * 7;
      // The same note twice running comes from the fret next door. No two plucks are alike.
      if (z === s.zone[string]) c += 1.4;
      if (c < cost) {
        cost = c;
        best = z;
      }
    }
    s.zone[string] = best;
    return best;
  }

  private sound(s: Seat, string: number, g: Note, h: Readonly<Record<string, number>>, at: number): void {
    const { rate } = this;
    const how = h.how ?? HOW.pluck;
    const near = clamp(g.near, 0, 1);
    const bell = how === HOW.bell;
    const up = bell ? (h.up ?? 12) : 0;
    const sounding = g.midi - up;
    // A fingertip's worth of error, the same every time this note is played here.
    const cents = 0.022 * Math.sin(at * 0.013 + string * 1.7);
    const vel = clamp(g.vel, 0, 1);
    const zone = this.choose(s, string, sounding, bell ? 0.35 : how === HOW.palm ? vel + 0.1 : vel, h.ring === 1);
    if (!zone) return;
    const legato = how === HOW.hammer || how === HOW.pull || how === HOW.slide;
    const old = s.now[string];
    const step = (Math.pow(2, (sounding + cents - zone.root) / 12) * this.packRate) / rate;

    let begin = at;
    if (old?.on && how === HOW.slide) {
      // The old note rides up the string and hands over as it gets there.
      const glide = Math.round(0.055 * rate);
      old.bending = glide;
      old.bend = Math.pow(2, clamp(sounding - (h.from ?? sounding), -5, 5) / 12 / glide);
      old.letGo = at + glide;
      old.drop = fall(0.05, rate);
      s.now[string] = null;
      begin = at + Math.round(glide * 0.8);
    } else this.quash(s, string, legato ? 0.03 : 0.022, at);

    const v = this.free();
    v.on = true;
    v.midi = g.midi;
    v.seat = this.seats.indexOf(s);
    v.string = string;
    v.data = zone.channels[0]!;
    v.heads = bell ? (h.node === 12 ? 2 : h.node === 7 ? 3 : 4) : 1;
    // Points a node apart along the string cancel every partial that doesn't have a node there.
    v.apart = bell ? this.packRate / hz(zone.root) / v.heads : 0;
    v.pos = legato ? 0.02 * this.packRate : 0;
    v.rate = step;
    v.bend = 1;
    v.bending = 0;
    v.start = begin;
    v.env = 1;
    v.rise = 0;
    v.climb = 1 / ((legato ? 0.007 : bell ? 0.004 : h.cover ? 0.006 : 0.0008) * rate);
    v.letGo = Infinity;
    v.drop = 1;
    v.z1 = v.z2 = v.z3 = 0;

    let level = SHAPE.loud - SHAPE.range * (1 - vel) - SHAPE.far * (1 - near);
    if (legato) level -= 3.5;
    // Touching a string to ring it throws most of the pluck away. Give it back.
    if (bell) level += h.node === 12 ? 6 : h.node === 7 ? 11 : 13;
    let open = SHAPE.dark * Math.pow(SHAPE.bright / SHAPE.dark, vel);
    if (h.cover) {
      open = 620 + 500 * vel;
      level += LID;
    }
    if (legato) open *= 0.7;
    open *= SHAPE.shut + (1 - SHAPE.shut) * near;
    v.a = v.aEnd = pole(open, rate);
    v.warm = SHAPE.warm * (0.7 + 0.3 * near);
    v.close = 0;
    if (how === HOW.palm) {
      // Skin on the string by the bridge: it speaks, and it's gone.
      const mute = h.mute ?? 0.8;
      v.letGo = begin;
      v.drop = fall((1.5 - 1.1 * mute) * (1.15 - string * 0.07), rate);
      v.a = pole(open * (0.75 - 0.3 * mute), rate);
      v.aEnd = pole(330 + 260 * (1 - mute), rate);
      v.close = 1 - Math.exp(-1 / (0.09 * rate));
      level += 2.5;
    }
    const gain = db(level - zone.level);
    v.loud = gain;
    const p = (clamp(g.pan, -1, 1) * 0.8 + 1) * (Math.PI / 4);
    v.gl = gain * Math.cos(p) * Math.SQRT2;
    v.gr = gain * Math.sin(p) * Math.SQRT2;
    const wet = SHAPE.wetFar + (SHAPE.wetNear - SHAPE.wetFar) * near;
    v.send = gain * wet;
    s.now[string] = v;
    s.halo.tune(string, h.open ?? g.midi);
    // The bridge doesn't care how far away you're sitting.
    s.halo.feed = SHAPE.halo / Math.max(wet, 0.01);
  }

  /** Skin on strings: the heel of the hand coming down, or fingertips leaving a wound one. */
  private knock(s: Seat, g: Note, at: number, take: number): void {
    let zone: Zone | undefined;
    for (const z of this.noises) if (z.take === take) zone = z;
    if (!zone) return;
    const v = this.free();
    v.on = true;
    v.seat = this.seats.indexOf(s);
    v.string = -1;
    v.data = zone.channels[0]!;
    v.heads = 1;
    v.pos = 0;
    v.rate = this.packRate / this.rate;
    v.bend = 1;
    v.bending = 0;
    v.start = at;
    v.env = 1;
    v.rise = 0;
    v.climb = 1 / (0.002 * this.rate);
    v.letGo = Infinity;
    v.drop = 1;
    v.z1 = v.z2 = v.z3 = 0;
    v.a = v.aEnd = pole(take ? 2600 : 900, this.rate);
    v.warm = 1;
    v.close = 0;
    const gain = db(SHAPE.loud - SHAPE.range * (1 - g.vel) - SHAPE.far * (1 - g.near) - (take ? 12 : 6) - zone.level);
    v.loud = gain;
    v.gl = v.gr = gain;
    v.send = gain * 0.3;
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    for (let at = 0; at < n; at += BLOCK) {
      const m = Math.min(BLOCK, n - at);
      this.block(l, r, at, m);
    }
  }

  private block(l: Float32Array, r: Float32Array, at: number, n: number): void {
    const { wl, wr, bus } = this;
    wl.fill(0, 0, n);
    wr.fill(0, 0, n);
    let busy = false;
    for (let i = 0; i < SEATS; i++) {
      const seat = this.seats[i]!;
      if (seat.used < 0) continue;
      bus.fill(0, 0, n);
      let any = false;
      for (const v of this.voices) {
        if (v.on && v.seat === i && v.start < this.frame + n) {
          this.string(v, l, r, at, n);
          any = true;
        }
      }
      if (any || seat.halo.ringing) {
        seat.halo.render(bus, l, r, at, n);
        for (let s = 0; s < n; s++) {
          wl[s] = wl[s]! + bus[s]!;
          wr[s] = wr[s]! + bus[s]!;
        }
        busy = true;
      }
    }
    if (busy) this.quiet = 0;
    else this.quiet += n;
    if (this.quiet < this.rate * 2.5) {
      this.walls.render(wl, wr, l, r, at, n);
      const { rl, rr } = this;
      rl.fill(0, 0, n);
      rr.fill(0, 0, n);
      this.room.render(wl, wr, rl, rr, n);
      for (let s = 0; s < n; s++) {
        l[at + s] = l[at + s]! + rl[s]!;
        r[at + s] = r[at + s]! + rr[s]!;
      }
    }
    this.frame += n;
  }

  private string(v: Voice, l: Float32Array, r: Float32Array, at: number, n: number): void {
    const { bus, frame } = this;
    const { aWarm } = this;
    const { data, heads, apart, gl, gr, send, bend, close, aEnd, letGo, drop, climb, warm } = v;
    const last = data.length - 3;
    let { pos, rate, env, rise, z1, z2, z3, a, bending } = v;
    const share = 1 / heads;
    let s = v.start - frame;
    if (s < 0) s = 0;
    for (; s < n; s++) {
      if (pos >= last || env < 2e-5) {
        v.on = false;
        break;
      }
      let x = read(data, pos);
      if (heads > 1) {
        for (let k = 1; k < heads; k++) {
          const q = pos - apart * k;
          if (q > 1) x += read(data, q);
        }
        x *= share;
      }
      z1 += (x - z1) * a;
      z2 += (z1 - z2) * a;
      z3 += (z2 - z3) * aWarm;
      if (close > 0) a += (aEnd - a) * close;
      if (rise < 1) rise = Math.min(1, rise + climb);
      if (frame + s >= letGo) env *= drop;
      if (bending > 0) {
        rate *= bend;
        bending--;
      }
      // Whatever the recording's length, its last 60 ms fade.
      const tail = last - pos;
      const y = (z3 + (z2 - z3) * warm) * env * rise * (tail < 2880 ? tail / 2880 : 1);
      l[at + s] = l[at + s]! + y * gl;
      r[at + s] = r[at + s]! + y * gr;
      bus[s] = bus[s]! + y * send;
      pos += rate;
    }
    v.pos = pos;
    v.rate = rate;
    v.env = env;
    v.rise = rise;
    v.z1 = flush(z1);
    v.z2 = flush(z2);
    v.z3 = flush(z3);
    v.a = a;
    v.bending = bending;
  }

  get sounding(): number {
    let c = 0;
    for (const v of this.voices) if (v.on) c++;
    return c;
  }

  get silent(): boolean {
    return this.quiet > this.rate * 0.5 && this.sounding === 0 && this.room.level < 1e-9;
  }
}

/** Four-point, third-order. Bending a recording a fret or two shouldn't dull it. */
function read(d: Float32Array, pos: number): number {
  const i = pos | 0;
  const f = pos - i;
  const b = d[i]!;
  const c = d[i + 1]!;
  const a = i > 0 ? d[i - 1]! : 0;
  const e = d[i + 2]!;
  const c1 = 0.5 * (c - a);
  const c2 = a - 2.5 * b + 2 * c - 0.5 * e;
  const c3 = 0.5 * (e - a) + 1.5 * (b - c);
  return ((c3 * f + c2) * f + c1) * f + b;
}

/**
 * The first bounces, before a room is a room: the boards, the wall behind, the
 * rail. Different to each ear, which is most of what makes one microphone's
 * worth of guitar sound like it's somewhere.
 */
class Porch {
  private readonly ring: Float32Array;
  private readonly mask: number;
  private at = 0;
  private readonly left: Int32Array;
  private readonly right: Int32Array;
  private readonly gain: Float32Array;
  private zl = 0;
  private zr = 0;
  private readonly a: number;

  constructor(rate: number) {
    const L = [3.1, 5.9, 8.3, 11.7, 16.9, 23.3];
    const R = [3.7, 5.1, 9.6, 12.9, 15.3, 25.1];
    const G = [-7, -9.5, -9, -12, -13, -15];
    let n = 1;
    while (n < 0.03 * rate) n <<= 1;
    this.ring = new Float32Array(n);
    this.mask = n - 1;
    this.left = Int32Array.from(L, (ms) => Math.round((ms / 1000) * rate));
    this.right = Int32Array.from(R, (ms) => Math.round((ms / 1000) * rate));
    // Alternate signs, so the bounces don't add up to a bump in the bass.
    this.gain = Float32Array.from(G, (g, i) => db(g) * (i % 2 ? -1 : 1));
    this.a = pole(3200, rate);
  }

  render(wl: Float32Array, wr: Float32Array, l: Float32Array, r: Float32Array, from: number, n: number): void {
    const { ring, mask, left, right, gain, a } = this;
    let { at, zl, zr } = this;
    for (let s = 0; s < n; s++) {
      ring[at] = (wl[s]! + wr[s]!) * 0.5;
      let x = 0;
      let y = 0;
      for (let i = 0; i < 6; i++) {
        x += ring[(at - left[i]!) & mask]! * gain[i]!;
        y += ring[(at - right[i]!) & mask]! * gain[i]!;
      }
      zl += (x - zl) * a;
      zr += (y - zr) * a;
      l[from + s] = l[from + s]! + zl * 1.7;
      r[from + s] = r[from + s]! + zr * 1.7;
      at = (at + 1) & mask;
    }
    this.at = at;
    this.zl = flush(zl);
    this.zr = flush(zr);
  }
}
