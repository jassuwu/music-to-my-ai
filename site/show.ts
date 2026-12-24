import type { Arrival, Gesture, Note, ReplyEvent, Scene } from "../src/core/types";
import { direction } from "../src/directions";
import { unfold, type Recording } from "../lab/replay";
import { Reader } from "../src/read/reader";
import { Stage } from "../src/stage/live";
import { score } from "../src/stage/perform";
import { Sharp } from "../src/look/sharp";
import type { Surface } from "../src/look/surface";
import { Writing } from "./writing";

/**
 * Runs a reply: words, light and sound off one clock. With sound, that clock is
 * the audio thread's and the whole reply is booked ahead, so nothing the page
 * does can make a note late. Without, the same notes are worked out here and
 * shown in silence, because a page may not make a sound until it's touched.
 */
const URLS = { worklet: "worklet.js", url: (path: string) => path };

const FAIR = 5;
export type Mood = "idle" | "playing" | "over";

export class Show {
  readonly writing: Writing;
  private stage: Stage | null = null;
  private opening: Promise<Stage> | null = null;
  private due: Note[] = [];
  private booked: ReplyEvent[] = [];
  private ends = Infinity;
  private runs = 0;
  private lastLight = 0;
  private lost = false;
  private scene: Scene = { near: 1, tired: 0, voices: 1, seat: 0, hour: new Date().getHours() };
  // Being typed.
  private reader: Reader | null = null;
  private typed: Arrival[] = [];
  private block = 0;

  /** Somewhere else for the light to go, if the words are out of sight. `k` is how far through it is, 0-1. */
  spot: ((k: number) => readonly [number, number] | null) | null = null;
  /** How far down the page is. */
  page: () => number = () => 0;
  private starts = 0;
  private lastFrame = 0;
  /** Null: as sharp as it goes, however long that takes. */
  sharp: Sharp | null = new Sharp();

  /** The same reply is the same notes, every time. For telling sounds apart; anywhere else it would wear thin. */
  fair = false;

  mood: Mood = "idle";
  onMood: (m: Mood) => void = () => {};
  /** What the reply is a reply to. Empty when you're the one talking. */
  onAsked: (what: string) => void = () => {};
  onNote: (n: Note) => void = () => {};
  onBooked: (e: ReplyEvent) => void = () => {};
  /** How the page turns its sound on, inside a click or a key. */
  wake: () => Promise<unknown> = () => this.open();
  /** The last thing said, whole, to say again. */
  last: Recording | null = null;
  private level = 1;
  /** 1 is as loud as the page is. 0 is silent, and the words still go by. */
  set volume(to: number) {
    this.level = to;
    if (this.stage) this.stage.volume = 1.35 * to;
  }

  constructor(
    readonly glass: Surface,
    /** What's left for the words: top, sides, bottom. Asked for whenever it could have changed. */
    public room: () => readonly [number, number, number],
    public sound: string,
  ) {
    this.writing = new Writing(glass, room());
    const loop = (): void => {
      requestAnimationFrame(loop);
      if (!this.lost && document.visibilityState === "visible") this.frame();
    };
    requestAnimationFrame(loop);
  }

  get loud(): boolean {
    return this.stage !== null;
  }

  /** Seconds. What's being heard now, not what's being computed. */
  now(): number {
    if (this.stage) return this.stage.now() - (this.stage.ctx.outputLatency || 0);
    return performance.now() / 1000;
  }

  /** Nothing ringing any more. */
  get quiet(): boolean {
    return (this.stage?.level ?? 0) < 0.0012;
  }

  /** Must start inside a click or a key. */
  open(): Promise<Stage> {
    this.opening ??= Stage.open({ ...URLS, volume: 1.35, seed: this.fair ? FAIR : Math.floor(Math.random() * 1e9) }).then(async (s) => {
      await s.use(this.sound);
      s.onGestures((list) => this.take(list));
      this.stage = s;
      this.volume = this.level;
      return s;
    });
    void this.opening.then((s) => s.ctx.resume());
    return this.opening;
  }

  private take(list: readonly Gesture[]): void {
    for (const g of list) if (g.type === "note") this.due.push(g);
  }

  private set(m: Mood): void {
    if (this.mood === m) return;
    this.mood = m;
    this.onMood(m);
  }

  /** From the top. `from`: skip into it, seconds. */
  play(rec: Recording, scene: Partial<Scene> = {}): void {
    this.stop(0.15);
    const id = `show-${++this.runs}`;
    this.last = rec;
    const s = this.stage;
    const seed = this.fair ? FAIR : this.runs * 7919 + Math.floor(Math.random() * 1000);
    // Whoever's playing remembers what they've played, so: someone new, who doesn't.
    if (this.fair) void s?.use(this.sound);
    const sc = { ...this.scene, ...scene, hour: new Date().getHours() };
    // Working the notes out takes a moment, so in silence that comes first.
    const early = s ? [] : score(direction(this.sound), unfold(rec, 0, id, seed).events, this.fair ? FAIR : this.runs, () => sc);
    const from = (s ? s.now() : performance.now() / 1000) + 0.25;
    const { arrivals, events } = unfold(rec, from, id, seed);
    this.onAsked(rec.title);
    this.writing.margin = this.room();
    this.writing.set(arrivals);
    this.booked = events;
    this.starts = from;
    this.ends = events[events.length - 1]!.at;
    if (s) for (const e of events) s.hear(e, sc);
    else this.take(early.map((g) => ({ ...g, at: g.at + from, cause: g.cause + from })));
    this.set("playing");
  }

  /** Sit it further off, or closer, while it plays. 1: in front of you. 0: the next room. */
  move(near: number): void {
    this.scene = { ...this.scene, near };
    this.stage?.move(near);
  }

  /** Change instruments in the middle of a word. */
  async use(sound: string): Promise<void> {
    this.sound = sound;
    await this.stage?.use(sound);
  }

  stop(over = 0.4): void {
    this.stage?.hush(over);
    this.due = [];
    this.booked = [];
    this.ends = Infinity;
    this.reader = null;
    this.typed = [];
    this.writing.halt();
    this.set("idle");
  }

  /** Someone is typing. Each keystroke is a piece of the reply. */
  type(text: string): void {
    const s = this.stage;
    if (!s || text === "") return;
    const at = s.now() + 0.004;
    if (!this.reader) {
      this.stop(0.2);
      this.onAsked("");
      this.reader = new Reader(`typed-${++this.runs}`, "you", this.runs);
      const begin = this.reader.begin(at);
      s.hear(begin, this.scene);
      this.onBooked(begin);
      this.block++;
      this.set("playing");
    }
    const a: Arrival = { at, text, place: "prose", block: this.block, level: 0, ordinal: 0 };
    this.typed = [...this.typed, a];
    if (this.typed.length === 1) this.writing.margin = this.room();
    this.writing.set(this.typed);
    const stroke = this.reader.read(a);
    if (stroke) {
      s.hear(stroke, this.scene);
      this.onBooked(stroke);
    }
  }

  /** Took some letters back. The notes stay played. */
  untype(n: number): void {
    let left = n;
    while (left > 0 && this.typed.length > 0) {
      const last = this.typed[this.typed.length - 1]!;
      this.typed = this.typed.slice(0, -1);
      if (last.text.length > left) this.typed.push({ ...last, text: last.text.slice(0, -left) });
      left -= last.text.length;
    }
    this.writing.set(this.typed);
  }

  /** How far through the reply a note is, 0-1. */
  through(n: Note): number {
    return Math.min(1, Math.max(0, (n.at - this.starts) / Math.max(1, this.ends - this.starts)));
  }

  get typing(): boolean {
    return this.reader !== null;
  }

  sent(): void {
    if (!this.reader || !this.stage) return;
    const end = this.reader.end(this.stage.now() + 0.004, "done");
    this.stage.hear(end, this.scene);
    const t0 = this.typed[0]?.at ?? end.at;
    this.last = { id: "typed", title: "", site: "you", pieces: this.typed.map((a) => ({ at: a.at - t0, text: a.text })), end: { at: end.at - t0, how: "done" } };
    this.onBooked(end);
    this.reader = null;
    this.typed = [];
    this.ends = this.stage.now();
  }

  private frame(): void {
    const now = this.now();
    const t = performance.now() / 1000;
    if (this.sharp) this.glass.sharp = this.sharp.frame(t - this.lastFrame);
    if (this.glass.resize()) {
      this.writing.margin = this.room();
      this.writing.fit();
    }
    this.writing.reveal(now);
    this.writing.follow(Math.min(0.1, t - this.lastFrame), this.page(), this.glass.still);
    this.lastFrame = t;
    if (this.due.length > 0) {
      this.due.sort((a, b) => a.at - b.at);
      while (this.due.length > 0 && this.due[0]!.at <= now) {
        const n = this.due.shift()!;
        // The tab was away. Nobody needs a hundred lights at once.
        if (now - n.at < 0.4) this.writing.sound(n, this.spot?.(this.through(n)));
        this.writing.colour(n);
        this.lastLight = now;
        this.onNote(n);
      }
    }
    while (this.booked.length > 0 && this.booked[0]!.at <= now) this.onBooked(this.booked.shift()!);
    if (now > this.ends + 0.6 || (this.reader && now > (this.typed.at(-1)?.at ?? now) + 0.6)) this.writing.settle();
    if (this.mood === "playing" && now > this.ends + 0.1 && now - this.lastLight > 2.2 && this.due.length === 0) this.set("over");
    // After the end the light hangs on a little longer, as the notes do.
    this.glass.frame(t, now > this.ends ? 0.5 : 0.36);
  }
}
