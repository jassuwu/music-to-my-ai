import type { Gesture, Pack, ReplyEvent, Scene, Zone } from "../core/types";
import { direction } from "../directions";
import type { FromWorklet, ToWorklet } from "./worklet";

/**
 * The band, in a browser. The one place that knows about AudioContext. The
 * extension's offscreen page, the site and `bun run listen` all use this.
 *
 * Make it inside a click where a page needs one; the extension doesn't.
 */
export interface StageOptions {
  /** Where the built worklet.js is. */
  readonly worklet: string;
  /** Turns "packs/felt/60-40-0.ogg" into something fetch understands. */
  readonly url: (path: string) => string;
  readonly volume?: number;
  readonly seed?: number;
}

export class Stage {
  private readonly listeners = new Set<(g: readonly Gesture[]) => void>();
  private readonly loaded = new Map<string, Promise<void>>();
  private idle = true;
  private asked = "";
  /** RMS of the last sixteenth of a second, linear. For anything that glows. */
  level = 0;
  onTrouble: (what: string) => void = (what) => console.warn("[music to my ai]", what);
  onIdle: (() => void) | null = null;

  private constructor(
    readonly ctx: AudioContext,
    readonly out: AudioNode,
    private readonly node: AudioWorkletNode,
    private readonly opts: StageOptions,
  ) {
    node.port.onmessage = (e: MessageEvent<FromWorklet>) => this.told(e.data);
    if (opts.volume !== undefined) this.volume = opts.volume;
  }

  static async open(opts: StageOptions): Promise<Stage> {
    // One rate everywhere: what was measured offline is what plays here.
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    await ctx.audioWorklet.addModule(opts.worklet);
    const node = new AudioWorkletNode(ctx, "player", { numberOfInputs: 0, outputChannelCount: [2] });
    node.connect(ctx.destination);
    return new Stage(ctx, node, node, opts);
  }

  /** Seconds on the clock events are stamped with. */
  now(): number {
    return this.ctx.currentTime;
  }

  /** Load a direction and switch to it, mid-reply if need be. */
  async use(id: string): Promise<void> {
    this.asked = id;
    const d = direction(id);
    await Promise.all(d.packs.map((p) => this.pack(p)));
    // Someone may have picked another while this one loaded.
    if (this.asked === id) this.tell({ t: "use", id, seed: this.opts.seed ?? 1 });
  }

  hear(event: ReplyEvent, scene: Scene): void {
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.idle = false;
    this.tell({ t: "hear", event, scene });
  }

  hush(over = 0.4): void {
    this.tell({ t: "hush", over });
  }

  set volume(v: number) {
    this.tell({ t: "volume", to: v });
  }

  onGestures(fn: (g: readonly Gesture[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async close(): Promise<void> {
    this.node.disconnect();
    await this.ctx.close();
  }

  private tell(m: ToWorklet, transfer: Transferable[] = []): void {
    this.node.port.postMessage(m, transfer);
  }

  private told(m: FromWorklet): void {
    if (m.t === "gestures") for (const fn of this.listeners) fn(m.list);
    else if (m.t === "trouble") this.onTrouble(m.what);
    else if (m.t === "level") {
      this.level = m.rms;
      // Nothing ringing and nobody talking: stop the clock, cost nothing.
      if (m.idle && !this.idle) {
        this.idle = true;
        void this.ctx.suspend();
        this.onIdle?.();
      }
    }
  }

  private pack(id: string): Promise<void> {
    let it = this.loaded.get(id);
    if (!it) {
      it = this.fetchPack(id);
      this.loaded.set(id, it);
      it.catch(() => this.loaded.delete(id));
    }
    return it;
  }

  private async fetchPack(id: string): Promise<void> {
    const at = (file: string): string => this.opts.url(`packs/${id}/${file}`);
    const json = (await (await fetch(at("pack.json"))).json()) as {
      zones: { file: string; root: number; vel: number; take?: number; kind?: Zone["kind"]; level: number }[];
    };
    const zones = await Promise.all(
      json.zones.map(async (z): Promise<Zone | null> => {
        try {
          const audio = await this.ctx.decodeAudioData(await (await fetch(at(z.file))).arrayBuffer());
          const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c).slice());
          return { root: z.root, vel: z.vel, take: z.take ?? 0, kind: z.kind ?? "note", channels, level: z.level };
        } catch {
          return null; // One missing note: its neighbour covers for it.
        }
      }),
    );
    const pack: Pack = { id, rate: this.ctx.sampleRate, zones: zones.filter((z) => z !== null) };
    this.tell({ t: "pack", pack }, pack.zones.flatMap((z) => z.channels.map((c) => c.buffer as ArrayBuffer)));
  }
}
