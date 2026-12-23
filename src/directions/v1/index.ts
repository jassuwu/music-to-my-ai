import type { Composer, Direction, Gesture, Instrument, Note, Pack, ReplyEvent, Stroke } from "../../core/types";
import { Room } from "../../dsp/room";
import { SAMPLER, Sampler } from "../../dsp/sampler";

/**
 * The first version, ported so it can be measured and heard beside whatever
 * replaces it. Not on the menu. The original is in video/score/v1.
 */
const PENT = [0, 2, 4, 7, 9];
const BASE = 69;

class V1Composer implements Composer {
  private degree = 0;
  private last = -99;

  hear(e: ReplyEvent): Gesture[] {
    if (e.type === "begin") return [];
    if (e.type === "end") {
      this.degree = Math.floor(this.degree / 2);
      return [0, 1, 2].map((i) => this.note(e.stream, e.at + i * 0.09, e.at, BASE + PENT[i]! + 12, 0.5 - i * 0.08));
    }
    return this.stroke(e);
  }

  private stroke(e: Stroke): Gesture[] {
    this.degree = Math.max(0, Math.min(13, this.degree + (e.grain > 0.44 ? 1 : -1)));
    const weight = Math.min(1, Math.max(0, Math.log10(Math.max(1, e.chars) / 8) / 2));
    let midi = BASE + PENT[this.degree % 5]! + 12 * Math.floor(this.degree / 5);
    if (weight > 0.5) midi -= 12;
    let gain = 0.85 + 0.5 * weight;
    const gap = e.at - this.last;
    if (gap < 0.09) gain *= 0.5;
    else if (gap < 0.18) gain *= 0.75;
    if (e.stop === "sentence" || e.stop === "question") gain *= 1.15;
    this.last = e.at;
    const out = [this.note(e.stream, e.at, e.at, midi, gain)];
    if (weight > 0.8) out.push(this.note(e.stream, e.at, e.at, midi - 12, gain * 0.55));
    return out;
  }

  private note(stream: string, at: number, cause: number, midi: number, gain: number): Note {
    const vel = 1 + (20 * Math.log10(gain / 1.35)) / 24;
    return { type: "note", stream, at, midi, vel, hold: 0, role: "lead", pan: 0, near: 1, cause };
  }

  tick(): Gesture[] {
    return [];
  }
}

class V1Instrument implements Instrument {
  private readonly sampler: Sampler;
  private readonly room: Room;
  private readonly wl = new Float32Array(1024);
  private readonly wr = new Float32Array(1024);

  constructor(rate: number, pack: Pack) {
    this.sampler = new Sampler(rate, pack, {
      ...SAMPLER, loud: -24, range: 24, release: 0.62, dark: 5000, bright: 5000, wetNear: 0.32,
    });
    this.room = new Room(rate, { tail: 1.6, high: 0.95, low: 1, size: 1.2, gap: 0.001, cut: 20 });
  }
  play(g: Gesture): void {
    this.sampler.play(g);
  }
  render(l: Float32Array, r: Float32Array, n: number): void {
    this.wl.fill(0, 0, n);
    this.wr.fill(0, 0, n);
    this.sampler.render(l, r, this.wl, this.wr, n);
    this.room.render(this.wl, this.wr, l, r, n);
  }
  get silent(): boolean {
    return this.sampler.sounding === 0 && this.room.level < 1e-9;
  }
}

export const v1: Direction = {
  id: "v1",
  name: "what it was",
  packs: ["v1-kalimba"],
  compose: () => new V1Composer(),
  build: (rate, packs) => new V1Instrument(rate, packs.get("v1-kalimba")!),
};
