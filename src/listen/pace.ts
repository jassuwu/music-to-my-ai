/**
 * When to draw. This page is open all day, so mostly it shouldn't: words that
 * are moving get every frame, water on its own gets thirty a second, and a few
 * seconds after the last thing happened the water slows down, comes to rest,
 * and nothing is drawn at all until something wakes it.
 */

/** Seconds the water takes to come to rest. */
export const SETTLE = 3;
/** Frames a second, at most, for words and for water. */
const WORDS = 60;
const WATER = 30;

export interface Beat {
  /** Seconds since the last frame, ours. */
  readonly dt: number;
  /** The water's clock, and how far it just moved. It can run slower than ours. */
  readonly at: number;
  readonly flow: number;
}

export interface Ticker {
  now(): number;
  frame(fn: () => void): number;
  later(fn: () => void, ms: number): number;
  drop(frame: number, timer: number): void;
}
const REAL: Ticker = {
  now: () => performance.now() / 1000,
  frame: (fn) => requestAnimationFrame(fn),
  later: (fn, ms) => setTimeout(fn, ms) as unknown as number,
  drop: (f, t) => {
    cancelAnimationFrame(f);
    clearTimeout(t);
  },
};

export class Pace {
  private frame = 0;
  private timer = 0;
  private last = 0;
  private until = 0;
  private at = 0;
  private speed = 0;
  private quick = false;
  private away = false;
  /** Frames drawn, ever. To see what it costs. */
  drawn = 0;

  constructor(
    /** Draw one. True: something other than water is still moving. */
    private readonly draw: (b: Beat) => boolean,
    private readonly real: Ticker = REAL,
  ) {}

  get resting(): boolean {
    return this.frame === 0 && this.timer === 0;
  }

  /** Something happened. The water moves for this long, and then settles. */
  wake(seconds = 5): void {
    this.until = Math.max(this.until, this.real.now() + seconds);
    this.start();
  }

  /** Something's different, but nothing happened: one frame, with the water where it was. */
  once(): void {
    if (this.resting && !this.away) this.show(this.real.now(), 0);
  }

  /** Nobody can see it. */
  hide(hidden: boolean): void {
    this.away = hidden;
    if (hidden) {
      this.real.drop(this.frame, this.timer);
      this.frame = this.timer = 0;
    }
  }

  private start(): void {
    if (this.away || this.frame !== 0) return;
    // Waiting for the next slow frame, or for nothing.
    this.real.drop(0, this.timer);
    this.timer = 0;
    this.frame = this.real.frame(this.tick);
  }

  private show(now: number, flow: number): void {
    // After a rest the first step is a small one.
    const dt = Math.min(0.05, Math.max(0.001, now - this.last));
    this.last = now;
    this.at += flow;
    this.drawn++;
    this.quick = this.draw({ dt, at: this.at, flow });
    if (this.quick && this.resting) this.start();
  }

  private readonly tick = (): void => {
    this.frame = 0;
    const now = this.real.now();
    const gap = now - this.last;
    // Faster screens than sixty exist, and nobody needs glass at a hundred and twenty.
    if (gap < (this.quick ? 1 / WORDS : 1 / WATER) * 0.8) {
      this.frame = this.real.frame(this.tick);
      return;
    }
    const dt = Math.min(0.05, gap);
    this.speed = now < this.until || this.quick ? Math.min(1, this.speed + dt * 5) : Math.max(0, this.speed - dt / SETTLE);
    this.show(now, dt * this.speed);
    if (this.away || (this.speed === 0 && !this.quick)) return;
    if (this.quick) this.start();
    else
      this.timer = this.real.later(() => {
        this.timer = 0;
        this.start();
      }, 1000 / WATER - 9);
  };
}
