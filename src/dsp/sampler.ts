import type { Gesture, Note, Pack, Zone } from "../core/types";
import { clamp, db, fall, flush, pole } from "./util";

/**
 * Plays recorded notes. Picks the take nearest in pitch and strength, bends it
 * the rest of the way, and keeps loudness and brightness tied together so a
 * soft note is a softly played one and not a loud one turned down.
 */
export interface SamplerShape {
  /** Level of a note at vel 1, dBFS RMS over its first 400 ms. */
  readonly loud: number;
  /** How far below that vel 0 sits, dB. */
  readonly range: number;
  /** Seconds to fall 60 dB after being let go. */
  readonly release: number;
  /** Lowpass at vel 0 and vel 1, Hz. */
  readonly dark: number;
  readonly bright: number;
  /** Seconds of fade-in. 0.002 keeps the attack, 0.05 takes the edge off. */
  readonly soften: number;
  /** Share sent to the room when close and when in the next room. */
  readonly wetNear: number;
  readonly wetFar: number;
  /** dB quieter in the next room. */
  readonly far: number;
  readonly voices: number;
}

export const SAMPLER: SamplerShape = {
  loud: -20,
  range: 26,
  release: 0.5,
  dark: 1400,
  bright: 9000,
  soften: 0.002,
  wetNear: 0.25,
  wetFar: 0.6,
  far: 9,
  voices: 48,
};

class Voice {
  on = false;
  stream = "";
  zone: Zone | null = null;
  pos = 0;
  rate = 1;
  start = 0;
  letGo = Infinity;
  released = false;
  gl = 0;
  gr = 0;
  wet = 0;
  env = 1;
  drop = 1;
  rise = 0;
  climb = 1;
  a = 1;
  z1l = 0;
  z2l = 0;
  z1r = 0;
  z2r = 0;
  level = 0;
}

export class Sampler {
  private readonly voices: Voice[] = [];
  private readonly notes: Zone[];
  private readonly takes = new Map<number, number>();
  private frame = 0;

  constructor(
    private readonly rate: number,
    private readonly pack: Pack,
    readonly shape: SamplerShape = SAMPLER,
  ) {
    this.notes = pack.zones.filter((z) => z.kind === "note");
    for (let i = 0; i < shape.voices; i++) this.voices.push(new Voice());
  }

  /** Times in gestures are on the same clock as `render` has counted. */
  play(g: Gesture): void {
    if (g.type === "damp") {
      const at = g.at * this.rate;
      for (const v of this.voices) {
        if (v.on && v.stream === g.stream && v.start < at) {
          v.letGo = Math.min(v.letGo, at);
          if (!v.released) v.drop = fall(g.over * 1.6, this.rate);
        }
      }
      return;
    }
    const zone = this.choose(g.midi, g.vel);
    if (!zone) return;
    this.strike(g, zone, 0);
  }

  strike(g: Note, zone: Zone, trimDb: number): void {
    const { shape, rate } = this;
    const v = this.free();
    v.on = true;
    v.stream = g.stream;
    v.zone = zone;
    v.pos = 0;
    v.rate = (Math.pow(2, (g.midi - zone.root) / 12) * this.pack.rate) / rate;
    v.start = Math.max(this.frame, Math.round(g.at * rate));
    v.letGo = g.at * rate + g.hold * rate;
    v.released = false;
    v.env = 1;
    v.drop = fall(shape.release, rate);
    v.rise = 0;
    v.climb = 1 / Math.max(1, shape.soften * rate);
    const near = clamp(g.near, 0, 1);
    const target = shape.loud - shape.range * (1 - clamp(g.vel, 0, 1)) - shape.far * (1 - near);
    const gain = db(target - zone.level + trimDb);
    // Constant power, and never hard to one side: this lives in headphones.
    const p = (clamp(g.pan, -1, 1) * 0.8 + 1) * (Math.PI / 4);
    v.gl = gain * Math.cos(p) * Math.SQRT2;
    v.gr = gain * Math.sin(p) * Math.SQRT2;
    v.wet = shape.wetFar + (shape.wetNear - shape.wetFar) * near;
    const open = shape.dark * Math.pow(shape.bright / shape.dark, clamp(g.vel, 0, 1));
    v.a = pole(open * (0.45 + 0.55 * near), rate);
    v.z1l = v.z2l = v.z1r = v.z2r = 0;
    v.level = gain;
  }

  private choose(midi: number, vel: number): Zone | null {
    let best: Zone | null = null;
    let cost = Infinity;
    const key = Math.round(midi);
    const turn = (this.takes.get(key) ?? -1) + 1;
    this.takes.set(key, turn);
    for (const z of this.notes) {
      const d = Math.abs(z.root - midi);
      // Pitch first; a far-bent sample is worse than a wrong dynamic.
      let c = d + (d > 3.5 ? d * 2 : 0) + Math.abs(z.vel - vel) * 6;
      c += ((z.take + turn) % 7) * 0.05;
      if (c < cost) {
        cost = c;
        best = z;
      }
    }
    return best;
  }

  private free(): Voice {
    let quiet = this.voices[0]!;
    for (const v of this.voices) {
      if (!v.on) return v;
      if (v.level * v.env < quiet.level * quiet.env) quiet = v;
    }
    return quiet;
  }

  /** Adds into the dry pair and the room pair. */
  render(dl: Float32Array, dr: Float32Array, wl: Float32Array, wr: Float32Array, n: number): void {
    const end = this.frame + n;
    for (const v of this.voices) {
      if (!v.on || v.start >= end) continue;
      const zone = v.zone!;
      const cl = zone.channels[0]!;
      const cr = zone.channels[1] ?? cl;
      const last = cl.length - 3;
      let s = Math.max(0, v.start - this.frame);
      const { gl, gr, wet, a, rate } = v;
      let { pos, env, rise, z1l, z2l, z1r, z2r } = v;
      for (; s < n; s++) {
        const i = pos | 0;
        if (i >= last || env < 1e-5) {
          v.on = false;
          break;
        }
        const f = pos - i;
        const k = i > 0 ? i - 1 : 0;
        let xl = hermite(cl[k]!, cl[i]!, cl[i + 1]!, cl[i + 2]!, f);
        let xr = cr === cl ? xl : hermite(cr[k]!, cr[i]!, cr[i + 1]!, cr[i + 2]!, f);
        z1l += (xl - z1l) * a;
        z2l += (z1l - z2l) * a;
        z1r += (xr - z1r) * a;
        z2r += (z1r - z2r) * a;
        if (rise < 1) rise = Math.min(1, rise + v.climb);
        if (this.frame + s >= v.letGo) {
          env *= v.drop;
          v.released = true;
        }
        // The last 30 ms of any recording fade out, however it was cut.
        const tail = last - i;
        const e = env * rise * (tail < 1440 ? tail / 1440 : 1);
        xl = z2l * gl * e;
        xr = z2r * gr * e;
        dl[s] = dl[s]! + xl * (1 - wet * 0.5);
        dr[s] = dr[s]! + xr * (1 - wet * 0.5);
        wl[s] = wl[s]! + xl * wet;
        wr[s] = wr[s]! + xr * wet;
        pos += rate;
      }
      v.pos = pos;
      v.env = env;
      v.rise = rise;
      v.z1l = flush(z1l);
      v.z2l = flush(z2l);
      v.z1r = flush(z1r);
      v.z2r = flush(z2r);
    }
    this.frame = end;
  }

  get sounding(): number {
    let c = 0;
    for (const v of this.voices) if (v.on) c++;
    return c;
  }
}

export function hermite(a: number, b: number, c: number, d: number, f: number): number {
  const c1 = 0.5 * (c - a);
  const c2 = a - 2.5 * b + 2 * c - 0.5 * d;
  const c3 = 0.5 * (d - a) + 1.5 * (b - c);
  return ((c3 * f + c2) * f + c1) * f + b;
}
