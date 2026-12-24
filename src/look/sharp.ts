/**
 * How sharp to draw, by how it's going. A machine that can't keep up gets fewer
 * pixels. If that didn't help, the pixels weren't the trouble, and it gets them
 * back for good: something else is busy, or the screen only goes this fast.
 */
const ENOUGH = 1 / 42;
const LEAST = 0.5;
const FRAMES = 40;

export class Sharp {
  level = 1;
  private took: number[] = [];
  private tried: { from: number; at: number } | null = null;
  private settled = false;

  /** `dt`: seconds since the last frame. */
  frame(dt: number): number {
    // Longer than that and nobody was looking.
    if (this.settled || dt <= 0 || dt > 0.25) return this.level;
    this.took.push(dt);
    if (this.took.length < FRAMES) return this.level;
    const usual = this.took.sort((a, b) => a - b)[FRAMES >> 1]!;
    this.took = [];
    if (this.tried && usual > this.tried.at * 0.88) {
      this.level = this.tried.from;
      this.settled = true;
      return this.level;
    }
    this.tried = null;
    if (usual > ENOUGH && this.level > LEAST) {
      this.tried = { from: this.level, at: usual };
      this.level = Math.max(LEAST, this.level * 0.72);
    }
    return this.level;
  }
}
