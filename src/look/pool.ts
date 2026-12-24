import type { Gesture, Note, Stroke } from "../core/types";
import { Bars, type Piece, type Sizes } from "./bars";
import { light, noteLight, type Rgb } from "./colour";
import { surface, type Surface } from "./surface";

/**
 * The popup's picture: a pill of glass where each piece of the reply landed,
 * lying in the same lit water as the site's words. A pill takes the colour of
 * its note and keeps it. With nothing to play there's still the water. Left
 * alone it slows down, lies still and stops costing anything.
 */
export const SIZES: Sizes = { char: 3.9, gap: 5, line: 20, tall: 11, least: 11, heading: 3, code: 2, pad: 16, top: 17, step: 17, dent: 13, dot: 8, apart: 1.45 };
/** Room for the switch, top right: the first lines go round it. */
const SWITCH = { wide: 84, tall: 42 };
/** Seconds of nothing before it starts to settle, and how long that takes. */
const AWAKE = 14;
const SETTLE = 5;
const PLAIN: Rgb = [0.6, 0.57, 0.74];

export class Pool {
  private readonly bars: Bars;
  private readonly glass: Surface;
  private stains = new WeakMap<Piece, { heard: number; colours: (Rgb | undefined)[] }>();
  private due: Note[] = [];
  /** Booked ahead, for a reply that's played again. Each lies down when it's its turn. */
  private coming: { readonly s: Stroke; readonly at: number }[] = [];
  private up = 0;
  /** How far the bottom has gone by. It never jumps back, so starting again doesn't shake the water. */
  private gone = 0;
  private frame = 0;
  /** The water's own time. It runs slower than ours when nothing happens. */
  private time = 60 + Math.random() * 600;
  private pace = 1;
  private last = 0;
  private stirred = 0;
  private poured = 0;
  private stale = true;
  private hand: { x: number; y: number; at: number } | null = null;
  private asleep = false;
  /** No webgl2. */
  private readonly plain: boolean;

  constructor(
    private readonly pane: HTMLElement,
    /** What the gestures' times mean, now. Seconds. */
    private readonly clock: () => number,
    /** Reduced motion: lights come and go, nothing drifts. */
    private readonly calm: boolean,
    glass?: Surface,
  ) {
    const canvas = pane.querySelector("canvas")!;
    this.glass = glass ?? surface(canvas);
    // It was swapped for one that can't bend light. The painted water behind it shows through.
    this.plain = !canvas.isConnected;
    pane.classList.toggle("plain", this.plain);
    // The graphics card went away. The painted one is still there.
    canvas.addEventListener("webglcontextlost", () => (canvas.hidden = true));
    this.glass.still = calm;
    this.glass.size = 34;
    this.glass.ripple = 1.9;
    this.bars = new Bars(SIZES, (y) => this.glass.wide - SIZES.pad - (y < SWITCH.tall ? SWITCH.wide : 0), 400);
    pane.addEventListener("pointermove", (e) => this.stir(e));
    window.addEventListener("resize", () => this.wake());
    this.pour(1);
    this.last = performance.now() / 1000;
    this.paint();
    this.wake();
  }

  /** The words go. The light they left stays where it is. */
  clear(): void {
    this.bars.clear();
    this.due = [];
    this.coming = [];
    this.up = 0;
    this.stale = true;
    this.wake();
  }

  /** `at` on whatever clock the gestures use. */
  stroke(s: Stroke, at = s.at): void {
    this.coming.push({ s, at });
    this.wake();
  }

  note(g: Gesture): void {
    if (g.type !== "note") return;
    this.due.push(g);
    this.wake();
  }

  /** One that's over, all at once, and what was played for it. */
  lay(strokes: readonly Stroke[], notes: readonly Gesture[]): void {
    this.clear();
    for (const s of strokes) this.bars.add(s);
    for (const n of notes) if (n.type === "note") this.stain(n);
    // It was here before anything that's still to come.
    this.bars.pieces = this.bars.pieces.map((p) => {
      const was = { ...p, at: -Infinity };
      const stain = this.stains.get(p);
      if (stain) this.stains.set(was, stain);
      return was;
    });
    this.up = this.want();
    this.stale = true;
    // It's over, but the water under it is still warm.
    for (const p of this.bars.pieces) {
      const b = p.bars[p.bars.length >> 1]!;
      const c = this.stains.get(p)?.colours[p.bars.length >> 1];
      if (c && b.y > this.up - 10) this.glass.light(b.x + b.w / 2, b.y - this.up + 8, times(c, 0.09), 24);
    }
    this.paint();
  }

  /** Off: the water comes to rest, and stays there. */
  set on(on: boolean) {
    if (on !== this.asleep) return;
    this.asleep = !on;
    if (on) this.wake();
    else this.stirred = Math.min(this.stirred, performance.now() / 1000 - AWAKE);
  }

  /** The note's pills take its colour. A chord is shared out along them. Returns the pill it's under. */
  private stain(n: Note): Piece["bars"][number] | null {
    const { pieces } = this.bars;
    let i = this.bars.by(n.cause + 0.012);
    if (i < 0) i = pieces.length - 1;
    const piece = pieces[i];
    if (!piece) return null;
    const it = this.stainOf(piece);
    const colour = noteLight(n.midi);
    const from = Math.min(it.heard++, piece.bars.length - 1);
    if (n.role !== "bass" || !it.colours[from]) for (let k = from; k < piece.bars.length; k++) it.colours[k] = colour;
    // One note can stand for several pieces.
    for (let p = i - 1; p >= 0; p--) {
      const before = this.stainOf(pieces[p]!);
      if (before.colours.length > 0) break;
      before.colours = pieces[p]!.bars.map(() => colour);
    }
    this.stale = true;
    return piece.bars[from]!;
  }
  private stainOf(p: Piece): { heard: number; colours: (Rgb | undefined)[] } {
    let it = this.stains.get(p);
    if (!it) this.stains.set(p, (it = { heard: 0, colours: [] }));
    return it;
  }

  /** A note sounds: its light goes under the pill it belongs to. */
  private sound(n: Note, late: number): void {
    const bar = this.stain(n);
    // The tab was away. Nobody needs a hundred lights at once.
    if (!bar || late > 0.4) return;
    const low = n.role === "bass";
    const soft = n.role === "inner";
    const power = (low ? 0.38 : soft ? 0.45 : 1) * (0.25 + n.vel) * (0.35 + 0.65 * n.near);
    const rise = Math.max(-1, Math.min(1, (n.midi - 62) / 18));
    const lean = ((n.midi * 37) % 7) / 3 - 1;
    this.glass.light(bar.x + bar.w / 2, bar.y - this.up + bar.h / 2 + (low ? 9 : 2), times(noteLight(n.midi), power), low ? 42 : soft ? 13 : 17, [lean * 34, -rise * 70 * (0.4 + n.vel)]);
  }

  /** A hand in it. Pills it goes over light up in their own colour. */
  private stir(e: PointerEvent): void {
    if (this.asleep) return;
    const box = this.pane.getBoundingClientRect();
    const [x, y, at] = [e.clientX - box.x, e.clientY - box.y, performance.now() / 1000];
    const was = this.hand;
    this.hand = { x, y, at };
    if (!was || at - was.at > 0.12) return;
    const dt = Math.max(0.008, at - was.at);
    const [vx, vy] = [(x - was.x) / dt, (y - was.y) / dt];
    // By how far it went, so a mouse that reports more often isn't a brighter one.
    const k = Math.min(1, Math.hypot(x - was.x, y - was.y) / 14);
    const under = this.under(x, y);
    this.glass.light(x, y, times(under ?? light(0.7, 0.14, 295 + 40 * Math.sin(at)), k * (under ? 0.13 : 0.04)), under ? 17 : 22, [vx * 0.3, vy * 0.3]);
    this.wake();
  }
  private under(x: number, y: number): Rgb | undefined {
    for (const p of this.bars.pieces) {
      const k = p.bars.findIndex((b) => x >= b.x - 2 && x <= b.x + b.w + 2 && y + this.up >= b.y - 3 && y + this.up <= b.y + b.h + 3);
      if (k >= 0) return this.stains.get(p)?.colours[k];
    }
    return undefined;
  }

  /** The room's own light, so there's always water to see. `k` 1 is all of it, from nothing. */
  private pour(k: number): void {
    this.poured = this.time;
    if (this.plain) return;
    const { wide, tall } = this.glass;
    // Glass turns lights down for whoever asked for less movement. This one isn't a flash, so it needn't be.
    const all = k * (this.calm ? 2.2 : 1);
    for (let i = 0; i < 4; i++) {
      const a = this.time * (0.05 + i * 0.013) + i * 1.9;
      const x = wide * (0.5 + 0.46 * Math.sin(a + i));
      const y = tall * (0.5 + 0.5 * Math.cos(a * 1.3 + i * 2));
      this.glass.light(x, y, times(light(0.62, 0.16, 236 + i * 34 + 14 * Math.sin(a * 0.7)), (i % 2 ? 0.05 : 0.075) * all), i % 2 ? 120 : 70);
    }
  }

  /** How far up it has to go for the last line to be in sight. */
  private want(): number {
    return Math.max(0, this.bars.y + SIZES.tall + 16 - this.glass.tall);
  }

  private wake(): void {
    if (!this.asleep) this.stirred = performance.now() / 1000;
    if (!this.frame) {
      this.last = performance.now() / 1000;
      this.frame = requestAnimationFrame(this.loop);
    }
  }
  private readonly loop = (): void => {
    this.paint();
    // At rest, the last frame is as good as the next one would be.
    const more = performance.now() / 1000 - this.stirred < AWAKE + SETTLE || this.due.length > 0 || this.coming.length > 0;
    this.frame = more ? requestAnimationFrame(this.loop) : 0;
  };

  private paint(): void {
    const real = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, real - this.last));
    this.last = real;
    const left = AWAKE + SETTLE - (real - this.stirred);
    const pace = this.calm ? 1 : Math.min(1, Math.max(0, left / SETTLE));
    this.pace += (pace - this.pace) * (1 - Math.exp(-dt * 6));
    this.time += dt * this.pace;

    const { glass } = this;
    if (glass.resize()) this.stale = true;
    const now = this.clock();
    while (this.coming.length > 0 && this.coming[0]!.at <= now + 0.02) {
      const { s, at } = this.coming.shift()!;
      this.bars.add(s, at);
      this.stale = true;
    }
    if (this.due.length > 0) {
      this.due.sort((a, b) => a.at - b.at);
      while (this.due.length > 0 && this.due[0]!.at <= now) {
        const n = this.due.shift()!;
        this.sound(n, now - n.at);
      }
    }
    if (this.time - this.poured > 0.2) this.pour(Math.min(1, (this.time - this.poured) * 0.105));
    const want = this.want();
    const before = this.up;
    this.up = this.calm || Math.abs(want - this.up) < 0.3 ? want : this.up + (want - this.up) * (1 - Math.exp(-dt * 7));
    if (this.up !== before) {
      glass.slide(this.up - before);
      this.gone += this.up - before;
      this.stale = true;
    }
    if (this.stale) this.write();
    glass.down = this.gone;
    glass.frame(this.time, 0.36);
  }

  private write(): void {
    this.stale = false;
    const { pen, dpr, paper, wide, tall } = this.glass;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, paper.width, paper.height);
    pen.setTransform(dpr, 0, 0, dpr, 0, -this.up * dpr);
    for (const p of this.bars.pieces) {
      const last = p.bars[p.bars.length - 1];
      if (!last || last.y < this.up - 20 || p.bars[0]!.y > this.up + tall + 4) continue;
      const colours = this.stains.get(p)?.colours;
      const on = p.place === "thinking" || p.place === "tool" ? 0.72 : 1;
      p.bars.forEach((b, k) => {
        const c = colours?.[k];
        const most = c ? Math.max(...c) : 1;
        // Stained, not painted: the colour at full strength, with a little of the room in it.
        const tint = PLAIN.map((q, i) => Math.round(255 * Math.min(1, (c ? (c[i]! / most) * 0.86 + q * 0.16 : q * 0.8) * on)));
        pen.fillStyle = `rgb(${tint.join(" ")})`;
        pen.beginPath();
        pen.roundRect(b.x, b.y, b.w, b.h, b.h / 2);
        pen.fill();
      });
    }
    if (this.up > 0) {
      // What has gone up goes under the switch and is gone.
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = pen.createLinearGradient(0, 0, 0, 30);
      g.addColorStop(0, "#000");
      g.addColorStop(1, "#0000");
      pen.globalCompositeOperation = "destination-out";
      pen.fillStyle = g;
      pen.fillRect(0, 0, wide, 30);
      // Further down on the side the switch is on.
      pen.setTransform(dpr * SWITCH.wide * 0.86, 0, 0, dpr * SWITCH.tall * 1.35, dpr * (wide - SWITCH.wide / 2), 0);
      const round = pen.createRadialGradient(0, 0, 0.72, 0, 0, 1);
      round.addColorStop(0, "#000");
      round.addColorStop(1, "#0000");
      pen.fillStyle = round;
      pen.fillRect(-1, 0, 2, 1);
      pen.globalCompositeOperation = "source-over";
    }
    this.glass.written();
  }
}

const times = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
