import { flush, pole } from "../../dsp/util";

/**
 * The wood. A scooped jackfruit bowl, a flat top and a gourd: a handful of
 * broad resonances, and above them not much. One for each ear, tuned slightly
 * apart, because a real one is a foot wide and you're sitting in front of it.
 *
 * The balance was set by comparing long-term spectra with a veena recorded close
 * in a small studio (L. Ramakrishnan, Kiravani, CC0, on Wikimedia Commons), then
 * turned down above 1.5 kHz, twice. That recording is of someone performing. This
 * has to sit beside someone working.
 */
const MODES: readonly (readonly [hz: number, q: number, gain: number])[] = [
  [104, 3.2, 0.3],
  [186, 3.5, 0.44],
  [268, 4, 0.46],
  [395, 4.5, 0.5],
  [560, 5, 0.46],
  [790, 5, 0.46],
  [1120, 4, 0.5],
  [1650, 3.2, 0.42],
  [2350, 2.6, 0.2],
];
const APART = [1.021, 0.982, 1.026, 0.978, 1.019, 0.985, 1.023, 0.981, 1.017];

export class Body {
  private readonly b: Float64Array;
  private readonly a1: Float64Array;
  private readonly a2: Float64Array;
  private readonly z1 = new Float64Array(MODES.length);
  private readonly z2 = new Float64Array(MODES.length);
  private readonly sum = new Float64Array(256);
  private lp1 = 0;
  private lp2 = 0;
  private hp = 0;
  private readonly aTop: number;
  private readonly aLow: number;

  constructor(rate: number, side: 0 | 1, private readonly plain: number, top: number) {
    const n = MODES.length;
    this.b = new Float64Array(n);
    this.a1 = new Float64Array(n);
    this.a2 = new Float64Array(n);
    MODES.forEach(([hz, q, gain], i) => {
      const f = hz * (side ? APART[i]! : 1);
      const w = (2 * Math.PI * f) / rate;
      const al = Math.sin(w) / (2 * q);
      const a0 = 1 + al;
      this.b[i] = (4 * gain * al * (side && i % 3 === 2 ? 0.9 : 1)) / a0;
      this.a1[i] = (-2 * Math.cos(w)) / a0;
      this.a2[i] = (1 - al) / a0;
    });
    this.aTop = pole(top, rate);
    this.aLow = pole(70, rate);
  }

  /** In place. A mode at a time, which a processor likes better than a sample at a time. */
  render(x: Float32Array, n: number): void {
    const { b, a1, a2, z1, z2, plain, aTop, aLow, sum } = this;
    for (let s = 0; s < n; s++) sum[s] = x[s]! * plain;
    for (let i = 0; i < b.length; i++) {
      const bi = b[i]!;
      const a1i = a1[i]!;
      const a2i = a2[i]!;
      let p = z1[i]!;
      let q = z2[i]!;
      for (let s = 0; s < n; s++) {
        // Band-pass, transposed form: b0 = -b2, b1 = 0.
        const v = bi * x[s]!;
        const o = v + p;
        p = q - a1i * o;
        q = -v - a2i * o;
        sum[s] = sum[s]! + o;
      }
      z1[i] = flush(p);
      z2[i] = flush(q);
    }
    let { lp1, lp2, hp } = this;
    for (let s = 0; s < n; s++) {
      lp1 += (sum[s]! - lp1) * aTop;
      lp2 += (lp1 - lp2) * aTop;
      hp += (lp2 - hp) * aLow;
      x[s] = lp2 - hp;
    }
    this.lp1 = flush(lp1);
    this.lp2 = flush(lp2);
    this.hp = flush(hp);
  }
}
