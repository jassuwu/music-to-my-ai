import { flush, pole } from "../../dsp/util";

/**
 * One string over a curved bridge.
 *
 * A digital waveguide: the string's shape runs round a delay line one period
 * long, losing a little each lap, more at the top than the bottom. What makes
 * it Indian is the bridge. A flat, barely curved bridge doesn't hold the string
 * at a point; the string rolls along it as it swings, so its length changes
 * within every single swing and energy keeps climbing back into the high
 * partials. That's jawari, and it's why a veena blooms after the pluck where a
 * guitar only fades.
 *
 * The bridge is Kartofelev, Stulov, Lehtonen and Valimaki, "Modeling a
 * vibrating string terminated against a bridge with arbitrary geometry"
 * (SMAC 2013), eq. 7: wherever the string would go through the bridge, the wave
 * turns round there instead, at the height of the bridge. Written out for a
 * wave u arriving at points k samples apart along a parabola of height h[k]:
 *
 *     reflected[n] = max over k of ( h[k] - u[n-k] )
 *
 * One line, no solver, and it can't blow up: it never returns more than came in.
 * Soft notes only touch one point and ring clean. Loud ones roll.
 *
 * Left alone, a note rolls until it's nearly gone, and a whole reply of them is
 * one long buzz. So the bridge is open when the string is struck and closes
 * under it as it rings: the bloom is at the front of the note and what's left
 * is the string.
 */
export class PluckedString {
  private readonly line: Float32Array;
  private readonly mask: number;
  private at = 0;
  /** Samples a full lap should take, now and where it's heading. */
  private lap = 300;
  private lapTo = 300;

  // The bridge.
  private u1 = 0;
  private u2 = 0;
  private u3 = 0;
  private u4 = 0;
  private h1 = 0;
  private h2 = 0;
  private open = 0;
  private shut = 0;
  private closing = 0;
  private lastF = 0;

  // Losses round the loop.
  private g = 0.99;
  private a = 0.1;
  private gTo = 0.99;
  private aTo = 0.1;
  private f1 = 0;
  private f2 = 0;
  private drift = 0;
  private readonly leak: number;

  // The pluck: one lap of a triangle, rounded by whatever did the plucking.
  private phase = 2;
  private step = 0;
  private spot = 0.12;
  private size = 0;
  private round = 0.2;
  private e1 = 0;
  private e2 = 0;
  private hold = 1;

  /** Peak at the bridge, let down slowly: one block can be shorter than a swing. */
  level = 0;

  /** `coupling`: how hard a shaking bridge moves this one. */
  constructor(private readonly rate: number, private readonly coupling = 0, lowest = 36) {
    let n = 1;
    while (n < rate / lowest + 16) n <<= 1;
    this.line = new Float32Array(n);
    this.mask = n - 1;
    this.leak = pole(LEAK, rate);
  }

  /**
   * `open`: how loud a note has to be before it rolls, as it's struck. Smaller
   * buzzes sooner. `shut`: the same once it has been ringing, `over` seconds
   * to get most of the way there.
   */
  shape(open: number, shut = open, over = 1): void {
    this.open = open;
    this.shut = shut;
    this.closing = pole(1 / (2 * Math.PI * over), this.rate / BLOCK);
    this.h1 = -shut;
    this.h2 = -4 * shut;
  }

  /** Once a block: open while it's being struck, and closing after. A pull doesn't open it again. */
  private bridge(n: number): void {
    const struck = this.phase < 1 && this.hold < 1;
    if (!struck && -this.h1 > this.shut * 0.99) return;
    const by = struck ? 0.5 : (this.closing * n) / BLOCK;
    // Twice as shut sounds like as big a change wherever it starts from.
    this.h1 *= Math.pow((struck ? this.open : this.shut) / -this.h1, Math.min(1, by));
    this.h2 = 4 * this.h1;
  }

  /** Hz. `now` jumps, otherwise it slides over the next block. */
  tune(freq: number, now = false): void {
    const lap = this.rate / freq;
    // Reading and the filter each hold a wave for one sample, the bridge for two, and the leak
    // that stops the string wandering off hurries it along by a hair.
    this.lapTo = lap - 4 + (LEAK * lap * lap) / (2 * Math.PI * this.rate);
    if (now) this.lap = this.lapTo;
  }

  /** Seconds to fall 60 dB at the bottom, and at 2.5 kHz. */
  ring(low: number, high: number, freq: number, now = false): void {
    const lap = 1 / freq;
    const g = Math.pow(10, (-3 * lap) / low);
    const top = Math.pow(10, (-3 * lap) / Math.min(high, low));
    this.gTo = g;
    this.aTo = Math.min(0.24, (1 - top / g) / (2 * (1 - Math.cos((2 * Math.PI * 2500) / this.rate))));
    if (now) {
      this.g = this.gTo;
      this.a = this.aTo;
    }
  }

  /**
   * `size` how far it's pulled, `spot` where along it (0.5 the middle),
   * `soft` Hz above which the finger is too blunt to say anything,
   * `keep` how much of what was ringing survives being touched.
   */
  pluck(size: number, spot: number, soft: number, keep: number, freq: number): void {
    this.phase = 0;
    this.step = freq / this.rate;
    this.size = size;
    this.spot = spot * 0.5;
    this.round = pole(soft, this.rate);
    this.hold = keep;
  }

  /** Adds the force on the bridge into `out`. `drive` shakes the bridge back at it. */
  render(out: Float32Array, n: number, drive: Float32Array | null = null): void {
    if (this.open !== this.shut) this.bridge(n);
    if (this.phase >= 1 && Math.abs(this.lapTo - this.lap) < 1e-7 && Math.abs(this.e2) < 1e-9 && this.gTo === this.g) {
      this.steady(out, n, drive);
      return;
    }
    const { coupling, line, mask, h1, h2, round, spot, size, step, hold, leak } = this;
    let { at, lap, u1, u2, u3, u4, lastF, g, a, f1, f2, drift, phase, e1, e2 } = this;
    const slide = (this.lapTo - lap) / n;
    const dg = (this.gTo - g) / n;
    const da = (this.aTo - a) / n;
    let peak = 0;
    for (let s = 0; s < n; s++) {
      lap += slide;
      g += dg;
      a += da;
      // Third order Lagrange, so bending it neither clicks nor dulls it.
      const whole = Math.floor(lap) - 1;
      const x = lap - whole;
      const i = at - whole;
      const y0 = line[i & mask]!;
      const y1 = line[(i - 1) & mask]!;
      const y2 = line[(i - 2) & mask]!;
      const y3 = line[(i - 3) & mask]!;
      const x1 = x - 1;
      const x2 = x - 2;
      const x3 = x - 3;
      let u = (-y0 * x1 * x2 * x3 + y3 * x * x1 * x2) / 6 + (y1 * x * x2 * x3 - y2 * x * x1 * x3) / 2;

      let e = 0;
      if (phase < 1) {
        // Bent to a corner at `spot`, seen from the bridge as it unbends.
        const p = phase < 0.5 ? phase : 1 - phase;
        e = p < spot ? p / spot : (0.5 - p) / (0.5 - spot);
        if (phase >= 0.5) e = -e;
        e *= size;
        // Touching it takes a moment, and so does letting go.
        const touch = phase < 0.15 ? phase / 0.15 : phase > 0.85 ? (1 - phase) / 0.15 : 1;
        u *= 1 - (1 - hold) * touch;
        phase += step;
      }
      e1 += (e - e1) * round;
      e2 += (e1 - e2) * round;
      u += e2;
      if (drive !== null) u += drive[s]! * coupling;

      // The bridge.
      let q = -u2;
      if (h1 - u1 > q) q = h1 - u1;
      if (h1 - u3 > q) q = h1 - u3;
      if (h2 - u > q) q = h2 - u;
      if (h2 - u4 > q) q = h2 - u4;
      const f = u2 - q;
      const v = f - lastF;
      lastF = f;
      out[s] = out[s]! + v;
      if (v > peak) peak = v;
      else if (-v > peak) peak = -v;
      u4 = u3;
      u3 = u2;
      u2 = u1;
      u1 = u;

      // Round again, a little less of it.
      const y = g * (f1 + a * (q - 2 * f1 + f2));
      f2 = f1;
      f1 = q;
      drift += (y - drift) * leak;
      at = (at + 1) & mask;
      line[at] = drift - y;
    }
    this.at = at;
    this.u1 = flush(u1);
    this.u2 = flush(u2);
    this.u3 = flush(u3);
    this.u4 = flush(u4);
    this.lastF = lastF;
    this.f1 = flush(f1);
    this.f2 = flush(f2);
    this.drift = flush(drift);
    this.lap = this.lapTo;
    this.g = this.gTo;
    this.a = this.aTo;
    this.phase = phase;
    this.e1 = flush(e1);
    this.e2 = flush(e2);
    this.level = Math.max(peak, this.level * 0.9);
  }

  /** The same string when nobody is touching it, which is nearly always. */
  private steady(out: Float32Array, n: number, drive: Float32Array | null): void {
    const { coupling, line, mask, h1, h2, leak, g, a, lap } = this;
    let { at, u1, u2, u3, u4, lastF, f1, f2, drift } = this;
    const whole = Math.floor(lap) - 1;
    const x = lap - whole;
    const c0 = (-(x - 1) * (x - 2) * (x - 3)) / 6;
    const c1 = (x * (x - 2) * (x - 3)) / 2;
    const c2 = (-x * (x - 1) * (x - 3)) / 2;
    const c3 = (x * (x - 1) * (x - 2)) / 6;
    const ga = g * a;
    const gb = g * (1 - 2 * a);
    const shaken = drive !== null;
    // This sample's four neighbours are last sample's, moved along by one.
    let i = at - whole;
    let y1 = line[(i - 1) & mask]!;
    let y2 = line[(i - 2) & mask]!;
    let y3 = line[(i - 3) & mask]!;
    let peak = 0;
    for (let s = 0; s < n; s++) {
      const y0 = line[i & mask]!;
      i++;
      let u = c0 * y0 + c1 * y1 + c2 * y2 + c3 * y3;
      y3 = y2;
      y2 = y1;
      y1 = y0;
      if (shaken) u += drive[s]! * coupling;
      let q = -u2;
      const q1 = h1 - (u1 < u3 ? u1 : u3);
      if (q1 > q) q = q1;
      const q2 = h2 - (u < u4 ? u : u4);
      if (q2 > q) q = q2;
      const f = u2 - q;
      const v = f - lastF;
      lastF = f;
      out[s] = out[s]! + v;
      if (v > peak) peak = v;
      else if (-v > peak) peak = -v;
      u4 = u3;
      u3 = u2;
      u2 = u1;
      u1 = u;
      const y = ga * (q + f2) + gb * f1;
      f2 = f1;
      f1 = q;
      drift += (y - drift) * leak;
      at = (at + 1) & mask;
      line[at] = drift - y;
    }
    this.at = at;
    this.u1 = flush(u1);
    this.u2 = flush(u2);
    this.u3 = flush(u3);
    this.u4 = flush(u4);
    this.lastF = lastF;
    this.f1 = flush(f1);
    this.f2 = flush(f2);
    this.drift = flush(drift);
    this.level = Math.max(peak, this.level * 0.9);
  }

  get busy(): boolean {
    return this.phase < 1;
  }

  still(): void {
    this.line.fill(0);
    this.u1 = this.u2 = this.u3 = this.u4 = this.lastF = this.f1 = this.f2 = this.drift = this.e1 = this.e2 = 0;
    this.phase = 2;
    this.level = 0;
  }
}

/** What `shape` counts in. */
const BLOCK = 64;
/** Hz. A string held up by a bridge on one side slowly creeps upward. */
const LEAK = 0.7;
