import type { Composer, Gesture, ReplyEvent, Scene } from "../core/types";
import { direction } from "../directions";

/**
 * The band before anyone has clicked: it writes the notes and nobody plays
 * them. Browsers don't let a page make a sound until it's touched. Nobody said
 * anything about light.
 */
const TICK = 0.01;
/** Whatever a stroke was going to cause, it has caused by now. */
const RINGS = 5;

export class Silent {
  private composer: Composer;
  private timer = 0;
  private last = 0;
  private until = 0;

  constructor(
    sound: string,
    private readonly now: () => number,
    private readonly take: (g: readonly Gesture[]) => void,
  ) {
    this.composer = direction(sound).compose(1);
  }

  use(sound: string): void {
    this.composer = direction(sound).compose(1);
  }

  hear(event: ReplyEvent, scene: Scene): void {
    this.catchUp();
    this.take(this.composer.hear(event, scene));
    this.until = this.now() + RINGS;
    this.timer ||= setInterval(() => this.catchUp(), 40) as unknown as number;
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = 0;
  }

  private catchUp(): void {
    const now = this.now();
    // It's been resting, or the tab has.
    if (now - this.last > 0.5) this.last = now - TICK;
    const out: Gesture[] = [];
    for (; this.last < now; this.last += TICK) out.push(...this.composer.tick(this.last));
    if (out.length > 0) this.take(out);
    if (now > this.until) this.stop();
  }
}
