import type { Rgb } from "./colour";
import { shown } from "./colour";
import { Glass } from "./glass";

/** What the words are written on. Glass when the browser can, painted light when it can't. */
export interface Surface {
  readonly paper: HTMLCanvasElement;
  readonly pen: CanvasRenderingContext2D;
  readonly wide: number;
  readonly tall: number;
  readonly dpr: number;
  size: number;
  still: boolean;
  down: number;
  lit: number;
  ripple: number;
  sharp: number;
  resize(): boolean;
  written(): void;
  slide(by: number): void;
  light(x: number, y: number, colour: Rgb, reach: number, push?: readonly [number, number]): void;
  frame(now: number, fade: number): void;
}

export function surface(canvas: HTMLCanvasElement): Surface {
  try {
    return new Glass(canvas);
  } catch {
    // A canvas that has once been asked for webgl won't do 2d, so: a new one.
    const fresh = canvas.cloneNode() as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    return new Paint(fresh);
  }
}

/** No webgl2: the same words and lights, without the bending. */
class Paint implements Surface {
  readonly paper = document.createElement("canvas");
  readonly pen = this.paper.getContext("2d")!;
  private readonly out: CanvasRenderingContext2D;
  private lamps: { x: number; y: number; c: Rgb; r: number; at: number }[] = [];
  private now = 0;
  wide = 0;
  tall = 0;
  dpr = 1;
  size = 48;
  still = true;
  down = 0;
  lit = 1;
  ripple = 1;
  sharp = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.out = canvas.getContext("2d")!;
    this.resize();
  }
  resize(): boolean {
    this.wide = this.canvas.clientWidth;
    this.tall = this.canvas.clientHeight;
    this.dpr = this.sharp * Math.min(devicePixelRatio || 1, 2);
    const [w, h] = [Math.round(this.wide * this.dpr), Math.round(this.tall * this.dpr)];
    if (w === this.canvas.width && h === this.canvas.height) return false;
    this.canvas.width = this.paper.width = w;
    this.canvas.height = this.paper.height = h;
    return true;
  }
  written(): void {}
  slide(by: number): void {
    for (const l of this.lamps) l.y -= by;
  }
  light(x: number, y: number, c: Rgb, r: number): void {
    this.lamps.push({ x, y, c, r, at: this.now });
    if (this.lamps.length > 40) this.lamps.shift();
  }
  frame(now: number, fade: number): void {
    this.now = now;
    const { out, dpr } = this;
    out.setTransform(dpr, 0, 0, dpr, 0, 0);
    out.globalCompositeOperation = "source-over";
    out.fillStyle = "#0b0a12";
    out.fillRect(0, 0, this.wide, this.tall);
    out.globalCompositeOperation = "lighter";
    this.lamps = this.lamps.filter((l) => fade ** (now - l.at) > 0.02);
    for (const l of this.lamps) {
      const k = fade ** (now - l.at) * 0.5 * this.lit;
      const g = out.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r * 2.5);
      g.addColorStop(0, `rgb(${l.c.map((c) => shown(c * k)).join(" ")})`);
      g.addColorStop(1, "#000");
      out.fillStyle = g;
      out.fillRect(l.x - l.r * 2.5, l.y - l.r * 2.5, l.r * 5, l.r * 5);
    }
    out.globalCompositeOperation = "lighter";
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.drawImage(this.paper, 0, 0);
  }
}
