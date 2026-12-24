import type { Composer, Gesture, Note, ReplyEvent, Stroke } from "../../core/types";
import { clamp } from "../../dsp/util";

/**
 * The first version's mapping, kept the way it was: one note per chunk, the
 * moment it lands, never smoothed or moved. `test/original.test.ts` holds it
 * against the old code, note for note.
 */
export interface Tuning {
  /** MIDI note the walk starts from. */
  readonly base: number;
  /** Share sent to the room. */
  readonly reverb: number;
  /** Seconds an ordinary note takes to die away. */
  readonly release: number;
  /** Levels the six against each other. Measured, tracker/tickets/0015. */
  readonly trim: number;
}

/** Major pentatonic: it can't sound wrong. */
const SCALE = [0, 2, 4, 7, 9];
const TOP = 13;
/** Every voice is recorded at these, two to an octave. */
export const SAMPLED = [36, 43, 48, 55, 60, 67, 72, 79, 84];
/** Bent further than this, semitones, and it sounds like it. */
const BUDGET = 5;

/**
 * A chunk is everything one look at the page found. The reader sends it a block
 * at a time, so pieces this close together, in seconds, are one chunk. Less
 * than a frame, and no later than the old one's timer made it.
 */
const SAME = 0.012;

interface Chunk {
  readonly stream: string;
  readonly at: number;
  readonly grain: number;
  chars: number;
  code: boolean;
  /** It leaves off at the end of a sentence. */
  ends: boolean;
}

/** How big a chunk is: 0 at about 8 characters, 1 at about 800. */
const weightOf = (chars: number): number => clamp(Math.log10(Math.max(1, chars) / 8) / 2, 0, 1);

const shift = (midi: number): number => Math.min(...SAMPLED.map((s) => Math.abs(s - midi)));
/** Down an octave, unless that bends the recording too far and staying wouldn't. */
const canDrop = (midi: number): boolean => shift(midi - 12) <= BUDGET || shift(midi) > BUDGET;

export class Walk implements Composer {
  private degree = 0;
  private last = -99;
  private held: Chunk | null = null;

  constructor(private readonly tuning: Tuning) {}

  hear(e: ReplyEvent): Gesture[] {
    if (e.type === "begin") return [];
    if (e.type === "stroke") return this.gather(e);
    const out = this.strike();
    this.degree = Math.floor(this.degree / 2);
    this.last = -99;
    if (e.how === "lost") return out;
    const { base, release, trim } = this.tuning;
    for (let i = 0; i < 3; i++) {
      out.push(this.note(e.stream, e.at + i * 0.09, e.at, base + SCALE[i]! + 12, trim * (0.5 - i * 0.08), 1.2, release));
    }
    return out;
  }

  tick(now: number): Gesture[] {
    return this.held && now - this.held.at >= SAME ? this.strike() : [];
  }

  private gather(s: Stroke): Gesture[] {
    const ends = (s.stop === "sentence" || s.stop === "question") && s.past <= 2;
    const h = this.held;
    if (h && h.stream === s.stream && s.at - h.at < SAME) {
      h.chars += s.chars;
      h.code ||= s.place === "code";
      h.ends = ends;
      return [];
    }
    const out = this.strike();
    this.held = { stream: s.stream, at: s.at, grain: s.grain, chars: s.chars, code: s.place === "code", ends };
    return out;
  }

  private strike(): Gesture[] {
    const c = this.held;
    if (!c) return [];
    this.held = null;
    const { base, release, trim } = this.tuning;
    this.degree = clamp(this.degree + (c.grain > 0.44 ? 1 : -1), 0, TOP);
    const weight = weightOf(c.chars);
    let midi = base + SCALE[this.degree % 5]! + 12 * Math.floor(this.degree / 5);
    if (weight > 0.5 && canDrop(midi)) midi -= 12;

    let gain = trim * (0.85 + 0.5 * weight);
    // Back to back, they duck, so a flood stays pleasant.
    const gap = c.at - this.last;
    if (gap < 0.09) gain *= 0.5;
    else if (gap < 0.18) gain *= 0.75;
    if (c.ends) gain *= 1.15;
    this.last = c.at;

    const rings = release * (1 + 1.2 * weight);
    const out = [this.note(c.stream, c.at, c.at, midi, gain, (c.code ? 1.6 : 1) + 0.6 * weight, rings)];
    if (weight > 0.8 && canDrop(midi)) out.push(this.note(c.stream, c.at, c.at, midi - 12, gain * 0.55, 1, rings, "bass"));
    return out;
  }

  private note(stream: string, at: number, cause: number, midi: number, gain: number, bright: number, hold: number, role: Note["role"] = "lead"): Note {
    // The old code's own numbers go to the instrument. `vel` is for anyone else reading along.
    const vel = clamp(gain / (this.tuning.trim * 1.6), 0.02, 1);
    return { type: "note", stream, at, midi, vel, hold, role, pan: 0, near: 1, cause, hint: { gain, bright } };
  }
}
