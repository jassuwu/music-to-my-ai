import type { Gesture, Stroke } from "../core/types";
import { Bars, type Sizes } from "./bars";
import { noteLight, shown, type Rgb } from "./colour";

/**
 * A reply as thin lit bars, drawn with a 2D canvas. For `bun run listen`, which
 * has one of these per agent: a browser only gives a page so many webgl ones.
 * The popup has just the one, and that's `pool.ts`.
 */
interface Lamp {
  x: number;
  y: number;
  readonly at: number;
  readonly colour: Rgb;
  readonly power: number;
  readonly reach: number;
  /** Seconds to fall to a third. */
  readonly ring: number;
}

const LINE = 13;
const SIZES: Sizes = { char: 2.5, gap: 3, line: LINE, tall: 5, least: 2, heading: 2.5, code: 1, pad: 16, top: 20, step: 11, dent: 6, dot: 2.6, apart: 1.55 };
const MAX_LAMPS = 28;

export class Lines {
  private readonly bars = new Bars(SIZES, () => this.wide - SIZES.pad);
  private lamps: Lamp[] = [];
  private scroll = 0;
  private g: CanvasRenderingContext2D;
  private frame = 0;
  private wide = 0;
  private high = 0;
  private last = 0;
  /** Skip the glow and the scroll. Bars still light. */
  calm = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly clock: () => number,
  ) {
    this.g = canvas.getContext("2d")!;
    this.fit();
  }

  fit(): void {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.wide = this.canvas.clientWidth;
    this.high = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.wide * dpr);
    this.canvas.height = Math.round(this.high * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.wake();
  }

  clear(): void {
    this.bars.clear();
    this.lamps = [];
    this.scroll = 0;
    this.wake();
  }

  /** `at` on whatever clock the gestures use. */
  stroke(s: Stroke, at = s.at): void {
    this.bars.add(s, at);
    this.wake();
  }

  note(g: Gesture): void {
    if (g.type !== "note") return;
    // The latest piece that had landed when this note was called for.
    const { pieces } = this.bars;
    const bar = (pieces[this.bars.by(g.cause + 0.012)] ?? pieces[pieces.length - 1])?.bars.at(-1);
    if (!bar) return;
    const low = g.role === "bass";
    this.lamps.push({
      x: bar.x + bar.w * 0.5,
      y: bar.y + (low ? 12 : 2),
      at: g.at,
      colour: noteLight(g.midi),
      power: (low ? 0.55 : 1) * (0.35 + g.vel) * (0.55 + 0.45 * g.near),
      reach: low ? 46 : 20,
      ring: low ? 1.5 : 0.85,
    });
    if (this.lamps.length > MAX_LAMPS) this.lamps.shift();
    this.wake();
  }

  private wake(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    this.frame = 0;
    const { g, wide, high } = this;
    const now = this.clock();
    const real = performance.now() / 1000;
    const dt = Math.min(0.1, real - this.last);
    this.last = real;
    const want = Math.max(0, this.bars.y + LINE * 2 - high);
    this.scroll = this.calm ? want : this.scroll + (want - this.scroll) * (1 - Math.exp(-dt * 5));
    const top = this.scroll;

    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#0b0a12";
    g.fillRect(0, 0, wide, high);

    this.lamps = this.lamps.filter((l) => now - l.at < l.ring * 5);
    const live = this.lamps
      .filter((l) => l.at <= now)
      .map((l) => ({ ...l, y: l.y - top, on: l.power * Math.exp(-(now - l.at) / l.ring) * Math.min(1, (now - l.at) / 0.02 + 0.3) }));

    if (!this.calm) {
      g.globalCompositeOperation = "lighter";
      for (const l of live) {
        const r = l.reach * 3.2;
        const [cr, cg, cb] = l.colour;
        const wash = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, r);
        const at = (k: number): string => `rgb(${shown(cr * l.on * k)} ${shown(cg * l.on * k)} ${shown(cb * l.on * k)})`;
        wash.addColorStop(0, at(0.16));
        wash.addColorStop(0.35, at(0.035));
        wash.addColorStop(0.7, at(0.004));
        wash.addColorStop(1, "#000");
        g.fillStyle = wash;
        g.fillRect(l.x - r, l.y - r, r * 2, r * 2);
      }
      g.globalCompositeOperation = "source-over";
    }

    const lit = (x: number, y: number): string => {
      let r = 0.022;
      let gr = 0.021;
      let b = 0.032;
      for (const l of live) {
        const dx = (x - l.x) / l.reach;
        const dy = ((y - l.y) * 1.3) / l.reach;
        const k = (l.on * 1.5) / (1 + (dx * dx + dy * dy) * 2.2) ** 1.6;
        r += l.colour[0] * k;
        gr += l.colour[1] * k;
        b += l.colour[2] * k;
      }
      return `rgb(${shown(r)} ${shown(gr)} ${shown(b)})`;
    };
    for (const bar of this.bars.pieces.flatMap((p) => p.bars)) {
      const y = bar.y - top;
      if (y < -10 || y > high + 4) continue;
      const fill = g.createLinearGradient(bar.x, 0, bar.x + bar.w, 0);
      fill.addColorStop(0, lit(bar.x, y));
      fill.addColorStop(0.5, lit(bar.x + bar.w / 2, y));
      fill.addColorStop(1, lit(bar.x + bar.w, y));
      g.globalAlpha = Math.min(1, Math.max(0, (y + 4) / 22));
      g.fillStyle = fill;
      g.beginPath();
      g.roundRect(bar.x, y, bar.w, bar.h, Math.min(2.4, bar.h / 2));
      g.fill();
      // The top edge catches the light. That's what makes it glass.
      g.globalAlpha *= 0.55;
      g.fillStyle = lit(bar.x + bar.w / 2, y - 6);
      g.fillRect(bar.x + 1.4, y, Math.max(0, bar.w - 2.8), 0.8);
    }
    g.globalAlpha = 1;
    if (this.lamps.length > 0 || Math.abs(want - this.scroll) > 0.3) this.wake();
  }
}
