/**
 * Renders the film's soundtrack by running the extension.
 *
 * Nothing here composes anything. `src/core/mapping` decides every pitch and
 * gain, `src/core/sampler` plays every note through the same convolver and
 * limiter a browser tab gets, `src/instruments` supplies the same tuned
 * constants, and `flourishNotes` is imported from `src/core/engine` so the tag
 * that closes a stream is the shipped one rather than a copy of it.
 *
 * The only thing this file replaces is `Engine`'s 25ms drain loop, which
 * exists to schedule notes against a wall clock that an OfflineAudioContext
 * does not have. Notes are absolute-timed either way.
 *
 *   bun run score
 *
 * Writes video/public/score.wav (the mux source) and video/src/score.generated.ts
 * (the note events the picture reacts to).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { OfflineAudioContext } from "node-web-audio-api";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

/* The Sampler fetches through chrome.runtime.getURL, which is a browser API,
   and through fetch(), which cannot read a file path. Both are pointed at the
   repo's own assets/ directory; the sample bytes are byte-identical to the
   ones the extension ships. Same shim shape as site/demo.ts. */
(globalThis as unknown as { chrome: unknown }).chrome = {
  runtime: { getURL: (path: string) => join(repo, "assets", path) },
};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: unknown) => {
  if (typeof input === "string" && !input.startsWith("http")) {
    const bytes = readFileSync(input);
    return new Response(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
  }
  return realFetch(input as string, init as RequestInit);
}) as typeof fetch;

const { Sampler } = await import("../../src/core/sampler");
const { initMapping, mapChunk, releaseScale } = await import("../../src/core/mapping");
const { flourishNotes, carryState, auditionNotes } = await import("../../src/core/engine");
const { getInstrument, INSTRUMENTS } = await import("../../src/instruments");
const { buildTimeline } = await import("../src/timeline");
import type { MappingState } from "../../src/core/mapping";

const SAMPLE_RATE = 48000;
/** Room for the last tag's reverb tail to decay rather than being cut off. */
const TAIL_SEC = 1.5;

const timeline = buildTimeline();
const length = Math.ceil((timeline.duration + TAIL_SEC) * SAMPLE_RATE);

const ctx = new OfflineAudioContext({
  numberOfChannels: 2,
  length,
  sampleRate: SAMPLE_RATE,
}) as unknown as OfflineAudioContext & AudioContext;

const master = ctx.createGain();
master.connect(ctx.destination);

/* The popup's volume slider and its ⌘⇧M mute both land here. A muted stretch
   is silence made the way the product makes it, not a gap in the score.

   Engine.setVolume uses setTargetAtTime(v, t, 0.02); node-web-audio-api's
   implementation of that curve returns garbage on the order of 1e38 (verified
   against the same graph driven by setValueAtTime, which is correct), so this
   substitutes a 60ms linear ramp. A 20ms exponential approach is ~95% of the
   way there in 60ms, which is the same move to the ear and the only place in
   this renderer that is not the shipped code path. */
let level = timeline.volume[0]?.to ?? 0.6;
master.gain.setValueAtTime(level, 0);
for (const move of timeline.volume.slice(1)) {
  master.gain.setValueAtTime(level, move.t);
  master.gain.linearRampToValueAtTime(move.to, move.t + 0.06);
  level = move.to;
}

const sampler = new Sampler(ctx, master);
await Promise.all(INSTRUMENTS.map((inst) => sampler.load(inst)));

/** What the picture reacts to: one entry per note the sampler was asked for. */
export interface ScoreNote {
  readonly t: number;
  readonly midi: number;
  readonly gain: number;
  readonly bright: number;
  readonly chars: number;
  /** The extra note the mapping writes under a Chunk past 318 characters. */
  readonly sub: boolean;
  readonly scene: number;
  readonly chunk: number;
  readonly instrument: string;
  /** True while the master is muted — struck, scheduled, and inaudible. */
  readonly silent: boolean;
}

const volumeAt = (t: number): number => {
  let value = timeline.volume[0]?.to ?? 0.6;
  for (const move of timeline.volume) if (move.t <= t + 1e-6) value = move.to;
  return value;
};

const notes: ScoreNote[] = [];
let state: MappingState = initMapping();

const push = (
  note: { atSec: number; midi: number; gain: number; bright: number },
  meta: Pick<ScoreNote, "chars" | "sub" | "scene" | "chunk" | "instrument">,
) => {
  notes.push({
    t: Math.round(note.atSec * 1000) / 1000,
    midi: note.midi,
    gain: Math.round(note.gain * 1000) / 1000,
    bright: Math.round(note.bright * 1000) / 1000,
    ...meta,
    silent: volumeAt(note.atSec) === 0,
  });
};

/* Picking a Voice plays it, so the film's picks sound. Same phrase the popup
   plays, imported rather than copied. */
for (const pick of timeline.auditions) {
  const inst = getInstrument(pick.instrument);
  for (const note of auditionNotes(pick.t, inst)) {
    sampler.play(note, inst, inst.release);
    push(note, {
      chars: 0,
      sub: false,
      scene: 0,
      chunk: -1,
      instrument: inst.id,
    });
  }
}

let nextEnd = 0;
for (const chunk of timeline.chunks) {
  // Tags fire between chunks, in time order, exactly as a real session ends
  // one stream and starts the next.
  while (
    nextEnd < timeline.ends.length &&
    (timeline.ends[nextEnd]?.t ?? Infinity) <= chunk.t
  ) {
    const end = timeline.ends[nextEnd]!;
    const inst = getInstrument(end.instrument);
    for (const note of flourishNotes(end.t, inst)) {
      sampler.play(note, inst, inst.release);
      push(note, {
        chars: 0,
        sub: false,
        scene: end.index,
        chunk: -1,
        instrument: inst.id,
      });
    }
    state = carryState(state);
    nextEnd += 1;
  }

  const inst = getInstrument(chunk.instrument);
  const mapped = mapChunk(
    state,
    {
      text: chunk.text,
      chars: chunk.chars,
      // Nothing in the film arrives inside a code block, so `bright` never
      // takes the code path. The field is part of the Chunk contract.
      isCode: false,
      endsSentence: chunk.endsSentence,
      at: chunk.t,
    },
    inst,
  );
  state = mapped.state;
  const release = inst.release * releaseScale(chunk.chars);
  mapped.notes.forEach((note, index) => {
    sampler.play(note, inst, release);
    push(note, {
      chars: chunk.chars,
      // mapChunk only ever returns a second note, and only for the heaviest
      // arrivals. Index 1 is the sub-octave.
      sub: index > 0,
      scene: chunk.scene,
      chunk: chunk.i,
      instrument: inst.id,
    });
  });
}

for (; nextEnd < timeline.ends.length; nextEnd++) {
  const end = timeline.ends[nextEnd]!;
  const inst = getInstrument(end.instrument);
  for (const note of flourishNotes(end.t, inst)) {
    sampler.play(note, inst, inst.release);
    push(note, {
      chars: 0,
      sub: false,
      scene: end.index,
      chunk: -1,
      instrument: inst.id,
    });
  }
  state = carryState(state);
}

const rendered = await ctx.startRendering();

/**
 * 16-bit PCM, brought up to a delivery level.
 *
 * The Sampler's limiter already shaped the dynamics; this is one flat gain so
 * the file peaks just under full scale instead of at the popup's default
 * volume, which is a listening level rather than a broadcast one. A flat gain
 * cannot change the balance the mapping produced, including the volume-slider
 * move partway through.
 */
const PEAK_TARGET = 0.89; // ≈ -1 dBFS

function toWav(buffer: AudioBuffer): Uint8Array {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  const bytes = new ArrayBuffer(44 + frames * channels * 2);
  const view = new DataView(bytes);
  const ascii = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + frames * channels * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, frames * channels * 2, true);
  let peak = 0;
  for (let c = 0; c < channels; c++) {
    const channel = data[c];
    if (!channel) continue;
    for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(channel[i] ?? 0));
  }
  const makeup = peak > 0 ? PEAK_TARGET / peak : 1;

  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = (data[c]?.[i] ?? 0) * makeup;
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(at, clamped * 0x7fff, true);
      at += 2;
    }
  }
  console.log(
    `rendered peak ${(20 * Math.log10(peak || 1e-9)).toFixed(2)} dBFS, ` +
      `makeup +${(20 * Math.log10(makeup)).toFixed(2)} dB`,
  );
  return new Uint8Array(bytes);
}

writeFileSync(join(here, "../public/score.wav"), toWav(rendered as unknown as AudioBuffer));

const generated = `/**
 * Generated by video/score/render-score.ts — do not edit.
 *
 * One entry per note src/core/mapping asked the sampler for while rendering
 * score.wav. The picture reads this so a mark on screen and a note in the
 * soundtrack are the same event, not two things timed to agree.
 *
 * Regenerate with: bun run score
 */
export interface ScoreNote {
  readonly t: number;
  readonly midi: number;
  readonly gain: number;
  readonly bright: number;
  readonly chars: number;
  /** The extra note the mapping writes under a Chunk past 318 characters. */
  readonly sub: boolean;
  readonly scene: number;
  readonly chunk: number;
  readonly instrument: string;
  readonly silent: boolean;
}

export const SCORE_DURATION = ${(timeline.duration + TAIL_SEC).toFixed(3)};

export const SCORE: readonly ScoreNote[] = ${JSON.stringify(notes, null, 0)
  .replace(/\},\{/g, "},\n  {")
  .replace(/^\[/, "[\n  ")
  .replace(/\]$/, ",\n]")};
`;
writeFileSync(join(here, "../src/score.generated.ts"), generated);

console.log(
  `score.wav ${(timeline.duration + TAIL_SEC).toFixed(2)}s — ${notes.length} notes, ` +
    `${timeline.chunks.length} chunks, ${timeline.auditions.length} auditions, ` +
    `${timeline.ends.length} tags`,
);
