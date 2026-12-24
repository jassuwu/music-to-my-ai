import type { Composer, Direction, End, Gesture, Instrument, Pack, ReplyEvent, Scene } from "../core/types";
import { Master } from "../dsp/master";

/**
 * A direction, sat down and ready: composer, instrument and the last knob
 * before the speaker. Runs whole on the audio thread, so a busy page can't make
 * the player stumble. No browser calls, so a test can drive it.
 *
 * Changing direction is a cross-fade: the old one finishes its ring while the
 * new one picks up the very next piece of text.
 */
interface Seat {
  readonly direction: Direction;
  readonly composer: Composer;
  readonly instrument: Instrument;
  /** Seconds this instrument's own clock is behind the band's. */
  readonly born: number;
  gain: number;
  target: number;
}

const FADE = 0.5;
const TICK = 0.008;
const IDLE_AFTER = 1.5;
/** Further ahead than this and it's a booking, not a message that hurried. */
const AHEAD = 0.05;

const sane = (g: Gesture): boolean =>
  Number.isFinite(g.at) && (g.type === "damp" || (Number.isFinite(g.midi) && Number.isFinite(g.vel) && Number.isFinite(g.pan) && g.hold >= 0));

export class Band {
  private seat: Seat | null = null;
  private leaving: Seat[] = [];
  private readonly live = new Map<string, Scene>();
  private readonly begun = new Map<string, ReplyEvent>();
  /** Replies that are over and may still be ringing. */
  private readonly rung = new Set<string>();
  /** Nothing said before this is played after it. */
  private hushed = -Infinity;
  private pending: Gesture[] = [];
  /** Events booked ahead of time: a replay. Live ones never wait here. */
  private booked: { event: ReplyEvent; scene: Scene }[] = [];
  private readonly master: Master;
  private readonly bl = new Float32Array(2048);
  private readonly br = new Float32Array(2048);
  private nextTick = 0;
  private quietSince = 0;
  private sum = 0;
  private count = 0;

  /** Called with every note as it is written, before it sounds. */
  onGesture: ((g: Gesture) => void) | null = null;

  constructor(
    private readonly rate: number,
    /** Seconds at frame zero. */
    private now = 0,
  ) {
    this.master = new Master(rate);
    this.quietSince = now;
  }

  get playing(): string | null {
    return this.seat?.direction.id ?? null;
  }

  use(direction: Direction, packs: ReadonlyMap<string, Pack>, seed: number): void {
    if (this.seat) {
      this.seat.target = 0;
      // What it had already written is its own to play: nobody else can read it.
      for (const g of this.pending) this.seat.instrument.play({ ...g, at: Math.max(0, g.at - this.seat.born) });
      this.pending = [];
      this.leaving.push(this.seat);
    }
    this.seat = {
      direction,
      composer: direction.compose(seed),
      instrument: direction.build(this.rate, packs, seed),
      born: this.now,
      gain: this.leaving.length ? 0 : 1,
      target: 1,
    };
    // Replies already under way: let the newcomer know who's talking.
    for (const [stream, scene] of this.live) {
      const begin = this.begun.get(stream);
      if (begin) this.write(this.seat.composer.hear({ ...begin, at: this.now }, scene));
    }
  }

  hear(event: ReplyEvent, scene: Scene): void {
    if (event.at > this.now + AHEAD) {
      this.booked.push({ event, scene });
      return;
    }
    // A message takes a moment to cross threads. It's never in the past.
    const e = event.at < this.now ? { ...event, at: this.now } : event;
    if (e.type === "end") {
      this.live.delete(e.stream);
      this.begun.delete(e.stream);
      this.rung.add(e.stream);
    } else {
      this.live.set(e.stream, scene);
      this.rung.delete(e.stream);
      if (e.type === "begin") this.begun.set(e.stream, e);
    }
    this.quietSince = this.now;
    if (this.seat) this.write(this.seat.composer.hear(e, scene));
  }

  /** For what was booked before anyone knew how far off it would be heard from. */
  move(near: number): void {
    this.booked = this.booked.map((b) => ({ ...b, scene: { ...b.scene, near } }));
  }

  /** Everyone stops, gently. For mute, a call starting, a tab closing. */
  hush(over = 0.4): void {
    this.booked = [];
    for (const [stream] of this.live) {
      const e: End = { type: "end", stream, at: this.now, how: "lost", asked: false };
      this.seat?.composer.hear(e, { near: 0, tired: 0, voices: 1, seat: 0, hour: 0 });
      this.rung.add(stream);
    }
    // The last chord of a reply that's over goes on for seconds. Not through a call.
    this.hushed = this.now;
    this.pending = this.pending.filter((g) => g.type === "damp" || g.at <= this.now);
    for (const stream of this.rung) this.write([{ type: "damp", stream, at: this.now, over, cause: this.now }]);
    this.rung.clear();
    this.live.clear();
    this.begun.clear();
  }

  set volume(v: number) {
    this.master.volume = v;
  }

  private write(gestures: readonly Gesture[]): void {
    if (gestures.length === 0) return;
    for (const g of gestures) {
      // One bad number in a reverb is silence for the rest of the day.
      if (!sane(g) || (g.type === "note" && g.cause < this.hushed)) continue;
      this.pending.push(g);
      this.onGesture?.(g);
    }
    this.pending.sort((a, b) => a.at - b.at);
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    const seat = this.seat;
    l.fill(0, 0, n);
    r.fill(0, 0, n);
    const end = this.now + n / this.rate;
    while (this.booked.length > 0 && this.booked[0]!.event.at <= this.now) {
      const { event, scene } = this.booked.shift()!;
      this.hear(event, scene);
    }
    if (seat && this.now >= this.nextTick) {
      this.nextTick = this.now + TICK;
      this.write(seat.composer.tick(this.now));
    }
    while (seat && this.pending.length > 0 && this.pending[0]!.at < end) {
      const g = this.pending.shift()!;
      seat.instrument.play({ ...g, at: Math.max(0, g.at - seat.born) });
    }
    if (seat) this.mix(seat, l, r, n);
    for (const old of this.leaving) this.mix(old, l, r, n);
    if (this.leaving.length && this.leaving[0]!.gain <= 0) this.leaving.shift();
    this.master.render(l, r, n);
    for (let i = 0; i < n; i++) this.sum += l[i]! * l[i]! + r[i]! * r[i]!;
    this.count += n;
    this.now = end;
    if (this.rung.size > 0 && this.live.size === 0 && this.pending.length === 0 && seat?.instrument.silent) this.rung.clear();
    if (this.live.size > 0 || this.pending.length > 0 || this.booked.length > 0 || (seat && !seat.instrument.silent)) this.quietSince = end;
  }

  private mix(seat: Seat, l: Float32Array, r: Float32Array, n: number): void {
    if (seat.gain === 1 && seat.target === 1) {
      seat.instrument.render(l, r, n);
      return;
    }
    const { bl, br } = this;
    bl.fill(0, 0, n);
    br.fill(0, 0, n);
    seat.instrument.render(bl, br, n);
    const step = (seat.target > seat.gain ? 1 : -1) / (FADE * this.rate);
    for (let i = 0; i < n; i++) {
      seat.gain = Math.max(0, Math.min(1, seat.gain + step));
      const g = Math.sin(seat.gain * Math.PI * 0.5);
      l[i] = l[i]! + bl[i]! * g;
      r[i] = r[i]! + br[i]! * g;
    }
  }

  /** RMS since last asked, and whether the clock can stop. */
  level(): { rms: number; idle: boolean } {
    const rms = Math.sqrt(this.sum / Math.max(1, this.count * 2));
    this.sum = 0;
    this.count = 0;
    return { rms, idle: this.live.size === 0 && this.booked.length === 0 && this.now - this.quietSince > IDLE_AFTER };
  }
}
