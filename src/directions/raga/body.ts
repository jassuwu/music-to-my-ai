import { flush, pole } from "../../dsp/util";

/**
 * The wood. A scooped jackfruit bowl, a flat top and a gourd: a handful of
 * broad resonances, and above them not much. One for each ear, tuned slightly
 * apart, because a real one is a foot wide and you're sitting in front of it.
 *
 * The balance was set by comparing long-term spectra with a veena recorded close
 * in a small studio (L. Ramakrishnan, Kiravani, CC0, on Wikimedia Commons), then
 * turned down above 2 kHz. That recording is of someone performing. This has
 * to sit beside someone working.
 */
const MODES: readonly (readonly [hz: number, q: number, gain: number])[] = [
  [104, 3.2, 0.34],
  [186, 3.5, 0.5],
  [268, 4, 0.46],
  [395, 4.5, 0.5],
  [560, 5, 0.42],
  [790, 5, 0.38],
  [1120, 4.5, 0.3],
  [1650, 4, 0.22],
];
const APART = [1.021, 0.982, 1.026, 0.978, 1.019, 0.985, 1.023, 0.981];

export class Body {
  private readonly b: Float64Array;
  private readonly a1: Float64Array;
  private readonly a2: Float64Array;
  private readonly z1 = new Float64Array(MODES.length);
  private readonly z2 = new Float64Array(MODES.length);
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
      this.b[i] = (gain * al * (side && i % 3 === 2 ? 0.9 : 1)) / a0;
      this.a1[i] = (-2 * Math.cos(w)) / a0;
      this.a2[i] = (1 - al) / a0;
    });
    this.aTop = pole(top, rate);
    this.aLow = pole(70, rate);
  }

  /** In place. */
  render(x: Float32Array, n: number): void {
    const { b, a1, a2, z1, z2, plain, aTop, aLow } = this;
    const m = MODES.length;
    let { lp1, lp2, hp } = this;
    for (let s = 0; s < n; s++) {
      const v = x[s]!;
      let y = v * plain;
      for (let i = 0; i < m; i++) {
        // Band-pass, transposed form: b0 = -b2, b1 = 0.
        const o = b[i]! * v + z1[i]!;
        z1[i] = z2[i]! - a1[i]! * o;
        z2[i] = -b[i]! * v - a2[i]! * o;
        y += o * 4;
      }
      lp1 += (y - lp1) * aTop;
      lp2 += (lp1 - lp2) * aTop;
      hp += (lp2 - hp) * aLow;
      x[s] = lp2 - hp;
    }
    for (let i = 0; i < m; i++) {
      z1[i] = flush(z1[i]!);
      z2[i] = flush(z2[i]!);
    }
    this.lp1 = flush(lp1);
    this.lp2 = flush(lp2);
    this.hp = flush(hp);
  }
}
