import type { Gesture, Instrument, Note, Pack, Zone } from "../../core/types";
import { Room, type RoomShape } from "../../dsp/room";
import { clamp, db, fall, flush } from "../../dsp/util";

/**
 * The first version's sampler, without the browser: the nearest recording at an
 * adjusted speed, a lowpass, and a fade to nothing. What Web Audio did for it is
 * done here the way Web Audio does it.
 */

/** Notes at once. A flood of small chunks can have a hundred still fading. */
const VOICES = 96;
/** Where a note is over: the old fade's last value. */
const NOTHING = 0.0001;
/** The lowpass has a touch of resonance, which is what Web Audio does unless told not to: 1 dB. */
const Q = db(1);

/**
 * The old room was 2.2 seconds of fading noise. Set like this, `Room` is within
 * 1.5 dB of it on the way down to -30 dB, and within 5% in brightness (2.36 kHz
 * against 2.41 for what gets through the lowpass).
 */
const ROOM: RoomShape = { tail: 3.2, high: 1.5, low: 1, size: 1.3, gap: 0.001, cut: 10 };
/** And as loud as it. */
const WET = db(-4);
/** The old limiter turned everything up by 2.7 dB, and its volume started at 0.6. */
const LEVEL = 0.6 * db(2.7);

class Voice {
  on = false;
  stream = "";
  zone: Zone | null = null;
  start = 0;
  end = 0;
  pos = 0;
  step = 1;
  gain = 0;
  fade = 1;
  /** A hand on the strings. */
  damped = Infinity;
  damp = 1;
  b = 0;
  a1 = 0;
  a2 = 0;
  readonly mem = new Float64Array(8);
}

export class Recorded implements Instrument {
  private readonly voices = Array.from({ length: VOICES }, () => new Voice());
  private readonly room: Room;
  private readonly wl = new Float32Array(2048);
  private readonly wr = new Float32Array(2048);
  private readonly rl = new Float32Array(2048);
  private readonly rr = new Float32Array(2048);
  /** How much of the room is let through. A hush quiets the room too. */
  private open = 1;
  /** What a hush takes off per sample. 1 when there isn't one. */
  private hush = 1;
  private frame = 0;
  private sounding = 0;

  constructor(
    private readonly rate: number,
    private readonly pack: Pack,
    private readonly reverb: number,
  ) {
    this.room = new Room(rate, ROOM);
  }

  play(g: Gesture): void {
    if (g.type === "damp") {
      const at = g.at * this.rate;
      this.hush = fall(g.over, this.rate);
      for (const v of this.voices) {
        if (!v.on || v.stream !== g.stream || v.start >= at) continue;
        v.damped = Math.min(v.damped, at);
        v.damp = fall(g.over, this.rate);
      }
      return;
    }
    this.strike(g);
  }

  private strike(n: Note): void {
    const zone = this.nearest(n.midi);
    if (!zone) return;
    const { rate } = this;
    this.hush = 1;
    const v = this.free();
    const gain = Math.max(NOTHING, n.hint?.gain ?? n.vel);
    const rings = Math.max(0.01, n.hold) * rate;
    v.on = true;
    v.stream = n.stream;
    v.zone = zone;
    v.start = Math.max(this.frame, Math.round(n.at * rate));
    v.end = v.start + rings;
    v.pos = 0;
    v.step = (Math.pow(2, (n.midi - zone.root) / 12) * this.pack.rate) / rate;
    v.gain = gain;
    v.fade = Math.pow(NOTHING / gain, 1 / rings);
    v.damped = Infinity;
    const w = (2 * Math.PI * Math.min(18000, 3200 * (n.hint?.bright ?? 1), rate * 0.49)) / rate;
    const alpha = Math.sin(w) / (2 * Q);
    v.b = (1 - Math.cos(w)) / 2 / (1 + alpha);
    v.a1 = (-2 * Math.cos(w)) / (1 + alpha);
    v.a2 = (1 - alpha) / (1 + alpha);
    v.mem.fill(0);
  }

  private nearest(midi: number): Zone | null {
    let best: Zone | null = null;
    for (const z of this.pack.zones) if (!best || Math.abs(z.root - midi) < Math.abs(best.root - midi)) best = z;
    return best;
  }

  private free(): Voice {
    let quiet = this.voices[0]!;
    for (const v of this.voices) {
      if (!v.on) return v;
      if (v.gain < quiet.gain) quiet = v;
    }
    return quiet;
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    const { wl, wr, rl, rr, hush, reverb } = this;
    wl.fill(0, 0, n);
    wr.fill(0, 0, n);
    const until = this.frame + n;
    this.sounding = 0;
    for (const v of this.voices) {
      if (!v.on) continue;
      this.sounding++;
      if (v.start >= until) continue;
      const cl = v.zone!.channels[0]!;
      const cr = v.zone!.channels[1] ?? cl;
      const last = cl.length - 2;
      const m = v.mem;
      const { b, a1, a2, step, fade, damp } = v;
      let { pos, gain } = v;
      for (let s = Math.max(0, v.start - this.frame); s < n; s++) {
        const i = pos | 0;
        const f = this.frame + s;
        if (i >= last || f >= v.end || gain < 1e-6) {
          v.on = false;
          break;
        }
        const k = pos - i;
        const xl = cl[i]! + (cl[i + 1]! - cl[i]!) * k;
        const xr = cr[i]! + (cr[i + 1]! - cr[i]!) * k;
        const yl = b * (xl + 2 * m[0]! + m[1]!) - a1 * m[2]! - a2 * m[3]!;
        const yr = b * (xr + 2 * m[4]! + m[5]!) - a1 * m[6]! - a2 * m[7]!;
        m[1] = m[0]!;
        m[0] = xl;
        m[3] = m[2]!;
        m[2] = yl;
        m[5] = m[4]!;
        m[4] = xr;
        m[7] = m[6]!;
        m[6] = yr;
        const g = gain * LEVEL;
        l[s] = l[s]! + yl * g;
        r[s] = r[s]! + yr * g;
        wl[s] = wl[s]! + yl * g;
        wr[s] = wr[s]! + yr * g;
        gain *= fade;
        if (f >= v.damped) gain *= damp;
        pos += step;
      }
      v.pos = pos;
      v.gain = gain;
      for (let i = 0; i < 8; i++) m[i] = flush(m[i]!);
    }
    const send = reverb * WET;
    for (let s = 0; s < n; s++) {
      wl[s] = clamp(wl[s]! * send, -8, 8);
      wr[s] = clamp(wr[s]! * send, -8, 8);
    }
    rl.fill(0, 0, n);
    rr.fill(0, 0, n);
    this.room.render(wl, wr, rl, rr, n);
    const lift = 20 / this.rate;
    for (let s = 0; s < n; s++) {
      this.open = hush < 1 ? this.open * hush : Math.min(1, this.open + lift);
      l[s] = l[s]! + rl[s]! * this.open;
      r[s] = r[s]! + rr[s]! * this.open;
    }
    this.open = flush(this.open);
    this.frame = until;
  }

  get silent(): boolean {
    return this.sounding === 0 && this.room.level < 1e-9;
  }
}
