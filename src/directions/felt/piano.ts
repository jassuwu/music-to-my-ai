import type { Gesture, Instrument, Note, Pack, Zone } from "../../core/types";
import { Room } from "../../dsp/room";
import { clamp, db, fall, flush, pole } from "../../dsp/util";

/**
 * An upright with felt between hammer and string, the front panel off, in a
 * small room at night.
 *
 * Recorded notes, and then what a sampler leaves out: a pedal that comes up
 * halfway and catches some of the old chord, strings nobody struck that ring
 * because their neighbours did, dampers that take the top off a note before
 * they take the note, and a hand that can be laid on all of it.
 *
 * Everything runs at half the speaker's rate. Nothing here goes above 5 kHz,
 * so the other half would be work for no sound.
 */
export const VOICING = {
  /** dBFS over the first 400 ms at vel 1, and how far below vel 0 is. */
  loud: -18,
  range: 28,
  /** Tone at vel 0 and vel 1, Hz, around middle C. */
  dark: 1050,
  bright: 4600,
  /** Key and hammer: level under a note at vel 1, and how far below that at vel 0. */
  knock: -26,
  knocks: 12,
  /** What a struck string leaves ringing, against the blow, dB; and how far under that its octave is. */
  after: -9,
  octave: -9,
  /** Sent to the room when close and when next door. */
  wetNear: 0.2,
  wetFar: 0.62,
  /** dB quieter next door. */
  far: 5.5,
};

/** dB on a thinking note: level, not brightness. It belongs about 10 dB under prose. At 15 it sounds stuck. */
const LID = 2;
/** The same for code, whose notes are short and add up to less than they look. */
const DRY = 4;
const VOICES = 56;
const STRINGS = 32;
const BLOCK = 256;

class Voice {
  on = false;
  stream = "";
  midi = 0;
  zone: Zone | null = null;
  pos = 0;
  rate = 1;
  start = 0;
  gl = 0;
  gr = 0;
  wet = 0;
  level = 0;
  /** Lowpass, and where the damper takes it. */
  a = 1;
  open = 1;
  l1 = 0;
  l2 = 0;
  r1 = 0;
  r2 = 0;
  env = 1;
  /** Per-sample fall while a damper is on it, and the level it stops at. */
  drop = 1;
  floor = 0;
  /** Frame the key comes up. */
  until = Infinity;
  dry = false;
}

/**
 * What rings on. A piano note falls in two stages: the blow, gone in a second
 * or two, and under it a slow, plain tone, from the string itself and from its
 * neighbours an octave up. The recordings have the first. This is the second:
 * one turning number a string, a level it's heading for, and how fast it fades.
 */
class String_ {
  on = false;
  stream = "";
  midi = 0;
  re = 1;
  im = 0;
  c = 1;
  s = 0;
  amp = 0;
  level = 0;
  decay = 1;
  /** Under a damper: how fast, and where it stops. */
  damp = 1;
  floor = 0;
  /** The next blow, and the next damper, and when they come. */
  struck = 0;
  due = Infinity;
  easeAt = Infinity;
  easeTo = 0;
  easeBy = 1;
  l = 1;
  r = 1;
}

/** Twice the rate, by a half-band filter. Odd taps only; the rest are zero. */
const HALF = (() => {
  const taps = 10;
  const h = new Float64Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i + 0.5;
    const w = 0.42 + 0.5 * Math.cos((Math.PI * x) / taps) + 0.08 * Math.cos((2 * Math.PI * x) / taps);
    h[i] = (Math.sin(Math.PI * x) / (Math.PI * x)) * w;
    sum += 2 * h[i]!;
  }
  for (let i = 0; i < taps; i++) h[i]! /= sum;
  return h;
})();

export class Piano implements Instrument {
  private readonly voices: Voice[] = [];
  private readonly strings: String_[] = [];
  private readonly notes: Zone[];
  private readonly woods: Zone[];
  private wood = 0;
  /** Where each recording's own string is in its swing, and when: radians, seconds. */
  private readonly swing = new Map<Zone, { at: number; phase: number }>();
  private readonly rate: number;
  private readonly room: Room;
  private readonly recent = new Float64Array(128).fill(-1e9);
  private readonly dl = new Float32Array(BLOCK);
  private readonly dr = new Float32Array(BLOCK);
  private readonly wl = new Float32Array(BLOCK);
  private readonly wr = new Float32Array(BLOCK);
  // The last few half-rate frames, twice over so a window never wraps.
  private readonly hl = new Float32Array(64);
  private readonly hr = new Float32Array(64);
  private h = 0;
  /** Half-rate frames rendered, and a full-rate frame left from an odd block. */
  private frame = 0;
  private spare = false;
  private sl = 0;
  private sr = 0;
  private loud = 0;
  private warmL = 0;
  private warmR = 0;
  private readonly aWarm: number;

  constructor(
    private readonly full: number,
    private readonly pack: Pack,
    private readonly shape = VOICING,
  ) {
    this.rate = full / 2;
    this.notes = pack.zones.filter((z) => z.kind === "note");
    this.woods = pack.zones.filter((z) => z.kind === "noise");
    for (const z of this.notes) this.swing.set(z, swinging(z, pack.rate));
    for (let i = 0; i < VOICES; i++) this.voices.push(new Voice());
    for (let i = 0; i < STRINGS; i++) this.strings.push(new String_());
    this.room = new Room(this.rate, { tail: 1.7, high: 0.32, low: 0.9, size: 0.95, gap: 0.011, cut: 170 });
    this.aWarm = pole(180, this.rate);
  }

  play(g: Gesture): void {
    const at = Math.max(this.frame, Math.round(g.at * this.rate));
    if (g.type === "damp") {
      // Under a third of a second is a hand; longer is the pedal easing up.
      const hand = g.over < 0.3;
      if (hand && this.sounding > 0) this.knock(at, 48, this.shape.loud - 27, 0, 0.3);
      this.lift(g.stream, at, g.over * (hand ? 2.2 : 1.7), 0, 0);
      return;
    }
    const lift = g.hint?.lift;
    if (lift !== undefined) this.lift(null, at, lift, g.hint?.keep ?? 0, 0.11);
    const off = g.hint?.off;
    if (off !== undefined) this.release(g.stream, at, off);
    this.strike(g, at);
  }

  /** One key comes up and the rest stay down: a note that leans on the next one gives way to it. */
  private release(stream: string, at: number, midi: number): void {
    for (const v of this.voices) {
      if (!v.on || v.midi !== midi || v.start >= at || v.stream !== stream) continue;
      v.drop = fall(0.4, this.rate);
      v.floor = 0;
      v.until = Math.min(v.until, at);
    }
    for (const s of this.strings) {
      // And the one an octave up that it woke.
      if (!s.on || (s.midi !== midi && s.midi !== midi + 12) || s.stream !== stream) continue;
      s.easeAt = at;
      s.easeBy = fall(0.4, this.rate);
      s.easeTo = 0;
    }
  }

  /**
   * The pedal. Notes in `keep` lose half and ring on. The rest are touched by
   * the dampers and fall to `rest` of what they were, which is what half a
   * pedal change leaves.
   */
  private lift(stream: string | null, at: number, seconds: number, keep: number, rest: number): void {
    for (const v of this.voices) {
      if (!v.on || v.midi < 0 || v.start >= at || (stream !== null && v.stream !== stream)) continue;
      const pc = Math.round(v.midi) % 12;
      // The old bass always goes: two of them at once is mud.
      const held = v.midi >= 50 && ((keep >> pc) & 1) === 1;
      // The top octave and a half of a piano has no dampers at all.
      if (rest > 0 && v.midi >= 89) continue;
      // Long strings take longer to stop.
      const slow = v.midi < 48 ? 1.5 : v.midi > 76 ? 0.8 : 1;
      v.drop = fall(seconds * slow, this.rate);
      // Even a string that belongs to the new chord feels the felt go by.
      v.floor = held ? v.env * 0.5 : rest > 0 ? v.env * rest * (v.midi < 48 ? 1.6 : 1) : 0;
      v.until = Math.min(v.until, at);
    }
    for (const s of this.strings) {
      if (!s.on || (stream !== null && s.stream !== stream)) continue;
      const held = s.midi >= 50 && ((keep >> (Math.round(s.midi) % 12)) & 1) === 1;
      s.easeAt = at;
      s.easeBy = fall(Math.max(0.15, seconds), this.rate);
      s.easeTo = held ? 0.6 : rest;
    }
  }

  private strike(g: Note, at: number): void {
    const { shape, rate } = this;
    const vel = clamp(g.vel, 0, 1);
    const near = clamp(g.near, 0, 1);
    const dry = (g.hint?.dry ?? 0) > 0;
    const veil = g.hint?.veil ?? 0;
    const zone = this.choose(g.midi, vel, at);
    if (!zone) return;
    // The hammer comes down on a string that's already moving, and stops it.
    for (const o of this.voices) {
      if (o.on && o.midi === g.midi && o.start < at && o.stream === g.stream) {
        o.drop = fall(0.28, rate);
        o.floor = 0;
        o.until = Math.min(o.until, at);
      }
    }
    const v = this.free();
    v.on = true;
    v.stream = g.stream;
    v.midi = g.midi;
    v.zone = zone;
    v.pos = 0;
    // A hair of stretch, as tuners do: the ends of a piano lean outwards.
    const away = (g.midi - 60) / 24;
    const stretch = 0.012 * away * Math.abs(away);
    v.rate = (Math.pow(2, (g.midi + stretch - zone.root) / 12) * this.pack.rate) / rate;
    v.start = at;
    v.until = Number.isFinite(g.hold) ? at + g.hold * rate : Infinity;
    v.drop = fall(dry ? 0.22 : 0.5, rate);
    v.floor = 0;
    v.env = 1;
    v.dry = dry;
    // Ears want a little more from the bottom and a little less from the top.
    const even = g.midi < 48 ? (48 - g.midi) * 0.12 : g.midi > 72 ? (72 - g.midi) * 0.2 : 0;
    const gain = db(shape.loud - shape.range * (1 - vel) - shape.far * (1 - near) + LID * veil + (dry ? DRY : 0) + even - zone.level);
    const p = (clamp(g.pan, -0.6, 0.6) + 1) * (Math.PI / 4);
    v.gl = gain * Math.cos(p) * Math.SQRT2;
    v.gr = gain * Math.sin(p) * Math.SQRT2;
    v.level = gain;
    v.wet = (shape.wetFar + (shape.wetNear - shape.wetFar) * near) * (dry ? 0.7 : 1) + 0.15 * veil;
    // Harder is brighter, and higher notes need more room above them.
    const tone = shape.dark * Math.pow(shape.bright / shape.dark, vel) * Math.pow(2, ((g.midi - 60) / 12) * 0.62);
    v.open = clamp(tone * (0.5 + 0.5 * near) * (1 - 0.5 * veil), 180, 6500);
    v.a = pole(v.open, rate);
    v.l1 = v.l2 = v.r1 = v.r2 = 0;
    this.recent[Math.round(g.midi) & 127] = at;
    if (!dry) this.wake(g, at, v, shape.loud - shape.range * (1 - vel) - shape.far * (1 - near) + LID * veil + even + 3);
    // Wood doesn't come through a wall.
    this.knock(at, g.midi, shape.loud + shape.knock - shape.knocks * (1 - vel) - (shape.far + 14) * (1 - near) - 3 * veil, g.pan, v.wet);
  }

  /** The key landing and the hammer leaving. A different one each time. */
  private knock(at: number, midi: number, level: number, pan: number, wet: number): void {
    if (this.woods.length === 0) return;
    const zone = this.woods[(this.wood = (this.wood * 3 + 1 + (midi & 1)) % this.woods.length)]!;
    const v = this.free();
    v.on = true;
    v.stream = "";
    v.midi = -1;
    v.zone = zone;
    v.pos = 0;
    // Bigger hammers at the bottom.
    v.rate = (Math.pow(2, (midi - 66) / 60) * this.pack.rate) / this.rate;
    v.start = at;
    v.until = Infinity;
    v.drop = 1;
    v.floor = 0;
    v.env = 1;
    v.dry = true;
    const gain = db(level - zone.level);
    const p = (clamp(pan, -0.6, 0.6) + 1) * (Math.PI / 4);
    v.gl = gain * Math.cos(p) * Math.SQRT2;
    v.gr = gain * Math.sin(p) * Math.SQRT2;
    v.level = gain;
    v.wet = wet;
    v.open = 4000;
    v.a = pole(v.open, this.rate);
    v.l1 = v.l2 = v.r1 = v.r2 = 0;
  }

  /** The string itself, and the one an octave up that hears it. */
  private wake(g: Note, at: number, v: Voice, level: number): void {
    const { shape, rate } = this;
    for (let k = 0; k < 2; k++) {
      const midi = g.midi + 12 * k;
      let s: String_ | null = null;
      let least = Infinity;
      for (const o of this.strings) {
        if (o.on && o.midi === midi && o.stream === g.stream) {
          s = o;
          break;
        }
        const e = o.on ? Math.max(o.amp, o.level, o.due < Infinity ? o.struck : 0) : -1;
        if (e < least) [least, s] = [e, o];
      }
      if (!s) return;
      const amp = db(level + shape.after + k * shape.octave - Math.max(0, midi - 60) * 0.12);
      if (!s.on || s.midi !== midi || s.stream !== g.stream) {
        // Taken from the quietest there is, and only if this one matters more.
        if (s.on && least > amp * 0.5) return;
        s.on = true;
        s.stream = g.stream;
        s.midi = midi;
        s.amp = s.level = s.struck = 0;
        s.due = s.easeAt = Infinity;
        s.damp = 1;
        // A little out with the string that woke it, so it breathes.
        const w = (2 * Math.PI * 440 * Math.pow(2, (midi - 69 + (k ? -0.021 : 0.016)) / 12)) / rate;
        s.c = Math.cos(w);
        s.s = Math.sin(w);
        // It takes over from the recording about a second in. If they were
        // swinging against each other then, the note would sag and come back.
        const own = this.swing.get(v.zone!)!;
        const meet = own.phase - (w * own.at * this.pack.rate) / v.rate - w * Math.max(0, at - this.frame);
        s.re = k ? 1 : Math.cos(meet);
        s.im = k ? 0 : Math.sin(meet);
        s.decay = fall(clamp(17 - (midi - 48) * 0.3, 4, 20), rate);
        const side = clamp(((midi - 62) / 40) * 0.6, -0.5, 0.5);
        s.l = 1 - side * 0.7;
        s.r = 1 + side * 0.7;
      }
      s.struck = s.due < Infinity ? Math.max(s.struck, amp) : amp;
      s.due = Math.min(s.due, at);
    }
  }

  private choose(midi: number, vel: number, at: number): Zone | null {
    let best: Zone | null = null;
    let second: Zone | null = null;
    let cost = Infinity;
    let next = Infinity;
    for (const z of this.notes) {
      const d = Math.abs(z.root - midi);
      const c = d + (d > 2.6 ? (d - 2.6) * 3 : 0) + Math.abs(z.vel - vel) * 9;
      if (c < cost) {
        [second, next] = [best, cost];
        [best, cost] = [z, c];
      } else if (c < next) [second, next] = [z, c];
    }
    // Twice in a row is never the same recording, if there's another close by.
    const again = at - this.recent[Math.round(midi) & 127]! < this.rate * 2.5;
    return again && second && next - cost < 2.4 && Math.abs(second.root - midi) < 3.2 ? second : best;
  }

  private free(): Voice {
    let quiet = this.voices[0]!;
    let least = Infinity;
    for (const v of this.voices) {
      if (!v.on) return v;
      // Old and damped goes first.
      const e = v.level * v.env * Math.exp(-(v.pos / this.pack.rate) * 1.2);
      if (e < least) [least, quiet] = [e, v];
    }
    return quiet;
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    let s = 0;
    if (this.spare && n > 0) {
      l[0]! += this.sl;
      r[0]! += this.sr;
      this.spare = false;
      s = 1;
    }
    while (s < n) {
      const half = Math.min(BLOCK, (n - s + 1) >> 1);
      this.half(half);
      const { hl, hr, dl, dr } = this;
      for (let i = 0; i < half; i++) {
        const h = (this.h + 1) & 31;
        this.h = h;
        hl[h] = hl[h + 32] = dl[i]!;
        hr[h] = hr[h + 32] = dr[i]!;
        // Ten frames back is a real one; between it and the next is a guess.
        const c = h + 32 - 10;
        let xl = 0;
        let xr = 0;
        for (let k = 0; k < 10; k++) {
          const w = HALF[k]!;
          xl += w * (hl[c - k]! + hl[c + 1 + k]!);
          xr += w * (hr[c - k]! + hr[c + 1 + k]!);
        }
        l[s]! += hl[c]!;
        r[s]! += hr[c]!;
        s++;
        if (s < n) {
          l[s]! += xl;
          r[s]! += xr;
          s++;
        } else {
          this.sl = xl;
          this.sr = xr;
          this.spare = true;
        }
      }
    }
  }

  private half(n: number): void {
    const { dl, dr, wl, wr } = this;
    dl.fill(0, 0, n);
    dr.fill(0, 0, n);
    wl.fill(0, 0, n);
    wr.fill(0, 0, n);
    const end = this.frame + n;
    for (const v of this.voices) if (v.on && v.start < end) this.voice(v, n, end);
    this.resonate(n);
    this.room.render(wl, wr, dl, dr, n);
    // The body of an upright: a little less below 180 Hz than a microphone
    // that close would have you believe.
    const { aWarm } = this;
    let { warmL, warmR } = this;
    let sum = 0;
    for (let s = 0; s < n; s++) {
      warmL += (dl[s]! - warmL) * aWarm;
      warmR += (dr[s]! - warmR) * aWarm;
      dl[s] = dl[s]! - warmL * 0.2;
      dr[s] = dr[s]! - warmR * 0.2;
      sum += dl[s]! * dl[s]! + dr[s]! * dr[s]!;
    }
    this.warmL = flush(warmL);
    this.warmR = flush(warmR);
    this.loud = sum / n;
    this.frame = end;
  }

  private voice(v: Voice, n: number, end: number): void {
    const { dl, dr, wl, wr } = this;
    const zone = v.zone!;
    const cl = zone.channels[0]!;
    const cr = zone.channels[1] ?? cl;
    const last = cl.length - 2;
    const { gl, gr, wet, rate, drop, floor } = v;
    const dry = 1 - wet * 0.5;
    const from = end - n;
    let s = Math.max(0, v.start - from);
    const lift = v.until - from;
    // The damper takes the top off first.
    if (lift < n && v.env > floor) {
      v.open = Math.max(240, v.open * (1 - 0.012 * (n / 64)));
      v.a = pole(v.open, this.rate);
    }
    const a = v.a;
    let { pos, env, l1, l2, r1, r2 } = v;
    for (; s < n; s++) {
      const i = pos | 0;
      if (i >= last || env < 2e-5) {
        v.on = false;
        break;
      }
      const f = pos - i;
      // A straight line between samples: felt has so little up there that a
      // better curve changes nothing above -80 dB, and costs twice as much.
      const xl = cl[i]! + (cl[i + 1]! - cl[i]!) * f;
      const xr = cr[i]! + (cr[i + 1]! - cr[i]!) * f;
      l1 += (xl - l1) * a;
      l2 += (l1 - l2) * a;
      r1 += (xr - r1) * a;
      r2 += (r1 - r2) * a;
      if (s >= lift && env > floor) env *= drop;
      const yl = l2 * gl * env;
      const yr = r2 * gr * env;
      dl[s]! += yl * dry;
      dr[s]! += yr * dry;
      wl[s]! += yl * wet;
      wr[s]! += yr * wet;
      pos += rate;
    }
    v.pos = pos;
    v.env = env;
    v.l1 = flush(l1);
    v.l2 = flush(l2);
    v.r1 = flush(r1);
    v.r2 = flush(r2);
  }

  private resonate(n: number): void {
    const { dl, dr, wl, wr } = this;
    // It comes up slower than the blow and goes down quicker than it fades.
    const up = pole(0.55, this.rate);
    const down = pole(3, this.rate);
    for (const o of this.strings) {
      if (!o.on) continue;
      const end = this.frame + n;
      if (o.easeAt < end && o.easeAt <= o.due) {
        o.damp = o.easeBy;
        o.floor = o.amp * o.easeTo;
        o.easeAt = Infinity;
      }
      if (o.due < end) {
        o.amp = Math.max(o.amp, Math.min(o.struck * 1.4, Math.hypot(o.amp, o.struck)));
        o.damp = 1;
        o.floor = 0;
        o.due = Infinity;
      }
      const { c, s, decay, l, r, floor } = o;
      const damp = o.damp * decay;
      let { re, im, amp, level } = o;
      for (let i = 0; i < n; i++) {
        const x = re * c - im * s;
        im = re * s + im * c;
        re = x;
        amp *= amp > floor ? damp : decay;
        level += (amp - level) * (amp > level ? up : down);
        const y = re * level;
        dl[i]! += y * l;
        dr[i]! += im * level * r;
        wl[i]! += y * 0.3;
        wr[i]! += im * level * 0.3;
      }
      // Rounding would let it drift off the circle.
      const k = 1.5 - 0.5 * (re * re + im * im);
      o.re = re * k;
      o.im = im * k;
      o.amp = amp;
      o.level = level;
      if (amp < 3e-6 && level < 3e-6 && o.due === Infinity) o.on = false;
    }
  }

  get silent(): boolean {
    for (const v of this.voices) if (v.on) return false;
    return this.loud < 1e-11 && this.room.level < 1e-11;
  }

  /** For the lab. */
  get sounding(): number {
    let c = 0;
    for (const v of this.voices) if (v.on && v.env > 1e-3) c++;
    return c;
  }
}

/** The phase of a recording's fundamental, around where its first stage is over. */
function swinging(z: Zone, rate: number): { at: number; phase: number } {
  const x = z.channels[0]!;
  const at = Math.min(1.2, (x.length / rate) * 0.55);
  const half = Math.floor(0.25 * rate);
  const mid = Math.floor(at * rate);
  const w = (2 * Math.PI * 440 * Math.pow(2, (z.root - 69) / 12)) / rate;
  let re = 0;
  let im = 0;
  for (let i = -half; i <= half; i++) {
    const v = (x[mid + i] ?? 0) * (0.5 + 0.5 * Math.cos((Math.PI * i) / half));
    re += v * Math.cos(w * i);
    im -= v * Math.sin(w * i);
  }
  return { at, phase: Math.atan2(im, re) };
}
