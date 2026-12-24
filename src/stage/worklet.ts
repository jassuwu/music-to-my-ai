import type { Gesture, Pack, ReplyEvent, Scene } from "../core/types";
import { direction } from "../directions";
import { Band } from "./band";

/** The audio thread. Everything that makes sound happens in here. */
declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: unknown): void;

export type ToWorklet =
  | { t: "pack"; pack: Pack }
  | { t: "use"; id: string; seed: number }
  | { t: "hear"; event: ReplyEvent; scene: Scene }
  | { t: "hush"; over: number }
  | { t: "move"; near: number }
  | { t: "volume"; to: number };

export type FromWorklet =
  | { t: "ready" }
  | { t: "using"; id: string }
  | { t: "gestures"; list: Gesture[] }
  | { t: "level"; rms: number; idle: boolean }
  | { t: "trouble"; what: string };

class Player extends AudioWorkletProcessor {
  private band: Band | null = null;
  private readonly packs = new Map<string, Pack>();
  private readonly waiting: ToWorklet[] = [];
  private written: Gesture[] = [];
  private blocks = 0;
  private broken = false;
  private readonly spare = new Float32Array(2048);

  constructor() {
    super();
    // Messages wait for the next block: `currentTime` only means something there.
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => this.waiting.push(e.data);
    this.say({ t: "ready" });
  }

  private say(m: FromWorklet): void {
    this.port.postMessage(m);
  }

  private take(m: ToWorklet, band: Band): void {
    if (m.t === "pack") this.packs.set(m.pack.id, m.pack);
    else if (m.t === "hear") band.hear(m.event, m.scene);
    else if (m.t === "hush") band.hush(m.over);
    else if (m.t === "move") band.move(m.near);
    else if (m.t === "volume") band.volume = m.to;
    else {
      band.use(direction(m.id), this.packs, m.seed);
      this.say({ t: "using", id: m.id });
    }
  }

  process(_in: Float32Array[][], outputs: Float32Array[][]): boolean {
    const l = outputs[0]?.[0];
    if (!l || this.broken) return !this.broken;
    const r = outputs[0]![1] ?? this.spare;
    try {
      let band = this.band;
      if (!band) {
        band = this.band = new Band(sampleRate, currentTime);
        band.onGesture = (g) => this.written.push(g);
      }
      for (let m = this.waiting.shift(); m; m = this.waiting.shift()) this.take(m, band);
      band.render(l, r, l.length);
      if (this.written.length > 0) {
        this.say({ t: "gestures", list: this.written });
        this.written = [];
      }
      if (++this.blocks % 24 === 0) this.say({ t: "level", ...band.level() });
    } catch (error) {
      // Silence is the only acceptable way to fail in someone's headphones.
      this.broken = true;
      l.fill(0);
      r.fill(0);
      this.say({ t: "trouble", what: String((error as Error)?.stack ?? error) });
    }
    return true;
  }
}

registerProcessor("player", Player);
