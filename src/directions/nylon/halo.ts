import { hz } from "../../dsp/util";
import { STRINGS } from "./fretboard";

/**
 * The strings nobody is playing. They share a bridge with the ones somebody is,
 * so a note wakes every open string that has one of its partials, and they go
 * on for a while after it. Six delay loops, tuned to the open strings, fed a
 * little of everything.
 */
const SIZE = 2048;
const MASK = SIZE - 1;

export class Halo {
  private readonly line = new Float32Array(SIZE * STRINGS);
  private readonly length = new Float64Array(STRINGS);
  private readonly gain = new Float64Array(STRINGS);
  private readonly loss = new Float64Array(STRINGS);
  private readonly z = new Float64Array(STRINGS);
  private readonly pitch = new Float64Array(STRINGS);
  private at = 0;
  private hold = 1;
  private back = 0;
  private energy = 0;
  /** Share of a played note that gets across the bridge. */
  feed = 0.011;

  constructor(private readonly rate: number) {}

  /** Set a string's open pitch. Costs nothing if it hasn't changed. */
  tune(string: number, midi: number): void {
    if (this.pitch[string] === midi) return;
    this.pitch[string] = midi;
    const f = hz(midi);
    // Low strings sing for four seconds, high ones for two; their fourth partial for much less.
    const t = 4.2 - (midi - 38) * 0.075;
    const high = Math.pow(10, -3 / (t * 0.42 * f));
    const corner = (4 * f) / Math.sqrt(1 / (high * high) - 1);
    this.loss[string] = 1 - Math.exp((-2 * Math.PI * corner) / this.rate);
    this.gain[string] = Math.pow(10, -3 / (t * f));
    // The filter in the loop is a delay too. Take it off, or the string is flat.
    this.length[string] = this.rate / f - (Math.atan(f / corner) / (2 * Math.PI * f)) * this.rate;
  }

  /** A hand on these too. They come back to life with the next note. */
  damp(over: number): void {
    this.hold = Math.pow(10, -3 / Math.max(1, over * 1.5 * this.rate));
    this.back = Math.round(over * 1.5 * this.rate);
  }

  get ringing(): boolean {
    return this.energy > 1e-11;
  }

  /** Reads what the bridge is doing, and adds the answer to both ears and the bridge's own send. */
  render(bus: Float32Array, l: Float32Array, r: Float32Array, from: number, n: number): void {
    const { line, length, gain, loss, z, pitch, feed } = this;
    let energy = 0;
    let { at } = this;
    for (let s = 0; s < n; s++) {
      const x = bus[s]! * feed + 1e-18;
      let left = 0;
      let right = 0;
      let keep = 1;
      if (this.back > 0) {
        this.back--;
        keep = this.hold;
      }
      for (let i = 0; i < STRINGS; i++) {
        if (pitch[i] === 0) continue;
        const d = length[i]!;
        const w = d | 0;
        const f = d - w;
        const base = i * SIZE;
        const a = line[base + ((at - w) & MASK)]!;
        const b = line[base + ((at - w - 1) & MASK)]!;
        const y = a + (b - a) * f;
        z[i] = (z[i]! + (y - z[i]!) * loss[i]!) * 1;
        const out = z[i]! * gain[i]! * keep;
        line[base + at] = x + out;
        left += out * (1 - i * 0.12);
        right += out * (0.4 + i * 0.12);
      }
      l[from + s] = l[from + s]! + left;
      r[from + s] = r[from + s]! + right;
      const mono = (left + right) * 0.5;
      bus[s] = bus[s]! + mono * 0.3;
      energy += mono * mono;
      at = (at + 1) & MASK;
    }
    this.at = at;
    this.energy = energy / n;
  }
}
