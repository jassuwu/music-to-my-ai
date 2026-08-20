import type { Chunk, InstrumentDefinition, Note } from "./types";
import { initMapping, mapChunk, releaseScale, type MappingState } from "./mapping";
import { Sampler } from "./sampler";

/**
 * Wires the mapping to the sampler through a small lookahead queue.
 *
 * The queue exists for sample-accurate timing rather than smoothing — notes
 * are still emitted the instant a Chunk lands.
 */
const LOOKAHEAD_SEC = 0.12;
const TICK_MS = 25;

export class Engine {
  private state: MappingState = initMapping();
  private queue: Array<{ note: Note; release: number }> = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private instrument: InstrumentDefinition;

  constructor(
    private readonly ctx: AudioContext,
    private readonly sampler: Sampler,
    instrument: InstrumentDefinition,
    private readonly master: GainNode,
  ) {
    this.instrument = instrument;
  }

  start(): void {
    this.timer ??= setInterval(() => this.drain(), TICK_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.queue = [];
  }

  setInstrument(inst: InstrumentDefinition): void {
    this.instrument = inst;
  }

  setVolume(volume: number): void {
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02);
  }

  /** One Chunk in, one sound out. */
  onChunk(chunk: Chunk): void {
    const { state, notes } = mapChunk(this.state, chunk, this.instrument);
    this.state = state;
    const release = this.instrument.release * releaseScale(chunk.chars);
    for (const note of notes) this.queue.push({ note, release });
  }

  /** A finished response gets a short rising flourish. */
  onStreamEnd(): void {
    for (const note of flourishNotes(this.ctx.currentTime, this.instrument)) {
      this.queue.push({ note, release: this.instrument.release });
    }
    this.state = carryState(this.state);
  }

  private drain(): void {
    const horizon = this.ctx.currentTime + LOOKAHEAD_SEC;
    const due = this.queue.filter((q) => q.note.atSec < horizon);
    this.queue = this.queue.filter((q) => q.note.atSec >= horizon);
    for (const { note, release } of due) {
      this.sampler.play(note, this.instrument, release);
    }
  }
}

/**
 * The three-note phrase the popup plays when a Voice is picked.
 *
 * A single note says too little to choose by. Lives here rather than in the
 * popup so anything auditioning an Instrument — the popup, or the film in
 * `video/` — plays the same phrase.
 */
export function auditionNotes(
  atSec: number,
  inst: InstrumentDefinition,
): Note[] {
  return [0, 2, 4].map((degree, i) => ({
    atSec: atSec + i * 0.13,
    midi: inst.base + (inst.scale[degree % inst.scale.length] ?? 0),
    gain: inst.gainTrim * 0.6,
    bright: 1,
  }));
}

/**
 * The rising three-note tag that closes a Stream.
 *
 * Pulled out of the class so anything driving this engine outside a live page
 * — the offline score renderer in `video/` — ends a stream with the same
 * sound rather than a copy of it that can drift.
 */
export function flourishNotes(
  atSec: number,
  inst: InstrumentDefinition,
): Note[] {
  const notes: Note[] = [];
  for (let i = 0; i < 3; i++) {
    notes.push({
      atSec: atSec + i * 0.09,
      midi: inst.base + (inst.scale[i] ?? 0) + 12,
      gain: inst.gainTrim * (0.5 - i * 0.08),
      bright: 1.2,
    });
  }
  return notes;
}

/**
 * The mapping state a finished Stream leaves for the next one.
 *
 * Carry half the walked height rather than all of it. The walk climbs on
 * average and reflects at its top wall, so carrying degree whole meant long
 * sessions parked an octave or two above base (the 0015 measurement). Halving
 * keeps continuity between replies but lets each one start lower and climb
 * again.
 */
export function carryState(state: MappingState): MappingState {
  return { ...initMapping(), degree: Math.floor(state.degree / 2) };
}
