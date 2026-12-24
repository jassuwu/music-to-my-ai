import { AT_HAND, type Composer, type Direction, type Gesture, type Instrument, type Pack, type ReplyEvent, type Scene } from "../core/types";
import { Master } from "../dsp/master";

/**
 * Plays a list of events through a direction with nobody watching the clock.
 * The same composer, instrument and master the extension runs live, so a
 * number measured here is a number about the thing that ships.
 */
const TICK = 0.01;

/** Just the notes. Fast enough to compose a whole working day. */
export function score(
  direction: Direction,
  events: readonly ReplyEvent[],
  seed: number,
  scene: (e: ReplyEvent) => Scene = () => AT_HAND,
  after = 6,
): Gesture[] {
  return compose(direction.compose(seed), events, scene, after);
}

export function compose(
  composer: Composer,
  events: readonly ReplyEvent[],
  scene: (e: ReplyEvent) => Scene,
  after = 6,
): Gesture[] {
  const out: Gesture[] = [];
  let now = events[0]?.at ?? 0;
  for (const e of events) {
    // Between replies nothing is owed, so there is nothing to tick for.
    const until = Math.min(e.at, now + after);
    for (; now < until; now += TICK) out.push(...composer.tick(now));
    now = Math.max(now, e.at);
    out.push(...composer.tick(now), ...composer.hear(e, scene(e)));
  }
  const stop = now + after;
  for (; now < stop; now += TICK) out.push(...composer.tick(now));
  return out.sort((a, b) => a.at - b.at);
}

export interface Rendered {
  readonly l: Float32Array;
  readonly r: Float32Array;
  readonly rate: number;
  /** Most the limiter pulled down, dB. 0 is right. */
  readonly limited: number;
}

interface RenderOptions {
  readonly rate: number;
  readonly from: number;
  readonly seconds: number;
  readonly volume?: number;
}

/** Notes to samples. `from` seconds is frame 0. */
export function render(instrument: Instrument, gestures: readonly Gesture[], opts: RenderOptions): Rendered {
  const it = rendering(instrument, gestures, opts);
  for (;;) {
    const step = it.next();
    if (step.done) return step.value;
  }
}

/** The same, a second at a time, for a page that has to stay awake. Yields 0-1. */
export function* rendering(instrument: Instrument, gestures: readonly Gesture[], opts: RenderOptions): Generator<number, Rendered> {
  const { rate, from, seconds, volume = 1 } = opts;
  const total = Math.ceil(seconds * rate);
  const l = new Float32Array(total);
  const r = new Float32Array(total);
  const master = new Master(rate);
  master.jump(volume);
  const block = 128;
  let g = 0;
  for (let at = 0; at < total; at += block) {
    const n = Math.min(block, total - at);
    // Handed over as they come due, exactly as the live stage does.
    while (g < gestures.length && gestures[g]!.at - from < (at + n) / rate) {
      const it = gestures[g++]!;
      instrument.play({ ...it, at: Math.max(0, it.at - from) });
    }
    const bl = l.subarray(at, at + n);
    const br = r.subarray(at, at + n);
    instrument.render(bl, br, n);
    master.render(bl, br, n);
    if (Math.floor((at + n) / rate) > Math.floor(at / rate)) yield (at + n) / total;
  }
  return { l, r, rate, limited: master.worst };
}

export type { Pack };
