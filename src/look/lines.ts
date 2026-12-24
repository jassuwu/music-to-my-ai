import type { Gesture, Stroke } from "../core/types";
import { noteLight, shown, type Rgb } from "./colour";

/**
 * A reply, as much of it as the player knows: how long each piece was, where
 * the lines broke, what was a list and what was code. No words, because it was
 * never given any. Each bar is glass, and lights up as its note sounds.
 */
interface Bar {
  x: number;
  y: number;
  w: number;
  h: number;
  at: number;
}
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

const CHAR = 2.5;
const LINE = 13;
const TALL = 5;
const PAD = 16;
const MAX_LAMPS = 28;

export class Lines {
  private bars: Bar[] = [];
  private lamps: Lamp[] = [];
  private x = PAD;
  private y = PAD + 4;
  private left = PAD;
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
    this.bars = [];
    this.lamps = [];
    this.x = this.left = PAD;
    this.y = PAD + 4;
    this.scroll = 0;
    this.wake();
  }

  /** `at` on whatever clock the gestures use. */
  stroke(s: Stroke, at = s.at): void {
    if (s.opens && this.bars.length > 0) this.newline(s.place === "list" || s.place === "table" ? 1 : 1.55);
    if (s.opens) {
      this.left = PAD + (s.place === "list" ? 11 * Math.max(1, s.level) : s.place === "quote" ? 10 : 0);
      this.x = this.left;
      if (s.place === "list") this.bars.push({ x: this.left - 8, y: this.y + 1.2, w: 2.6, h: 2.6, at });
    }
    if (s.place === "code" && s.begins) this.x = Math.max(this.x, PAD + 6 + s.indent * 6);
    const tall = s.place === "heading" ? TALL + 2.5 : s.place === "code" ? TALL - 1 : TALL;
    const edge = this.wide - PAD;
    const words = Math.max(1, Math.min(s.words, 40));
    let spare = Math.max(1, s.chars);
    for (let i = 0; i < words; i++) {
      // Even shares, unevened by the one trace the text left.
      const share = i === words - 1 ? spare : Math.max(1, Math.round((s.chars / words) * (0.55 + ((s.grain * 7919 * (i + 1)) % 0.9))));
      const w = Math.min(edge - this.left, Math.max(2, Math.min(spare, share) * CHAR - 2));
      spare = Math.max(1, spare - share);
      if (this.x + w > edge) this.newline(1);
      this.bars.push({ x: this.x, y: this.y, w, h: tall, at });
      this.x += w + 3;
      if (s.lines > 1 && i % Math.ceil(words / s.lines) === 0) this.newline(1);
    }
    if (s.lines > 0) {
      this.newline(1);
      this.x = PAD + 6 + s.indent * 6;
    }
    if (this.bars.length > 900) this.bars.splice(0, this.bars.length - 900);
    this.wake();
  }

  note(g: Gesture): void {
    if (g.type !== "note") return;
    // The latest piece that had landed when this note was called for.
    let bar = this.bars[this.bars.length - 1];
    for (let i = this.bars.length - 1; i >= 0; i--) {
      if (this.bars[i]!.at <= g.cause + 0.012) {
        bar = this.bars[i];
        break;
      }
    }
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

  private newline(by: number): void {
    this.x = this.left;
    this.y += LINE * by;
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
    const want = Math.max(0, this.y + LINE * 2 - high);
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
    for (const bar of this.bars) {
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
