import type { End, ReplyEvent, Stroke } from "../core/types";
import { join } from "../music/gather";
import { agent, plain, type Agent, type Doing, type Feed } from "./feed";
import { FRESH, land, type SoFar } from "./landing";
import type { Happening, Tool } from "./transcripts";

/**
 * Everyone who's working, and whose turn it is. What happened goes in with its
 * words; strokes come out, one at a time, when they should sound. The keys
 * agents are known by in here (session ids) never come out: outside they're
 * "one", "two", "one's helper".
 *
 * A turn is a stream: it begins with the first thing said after you spoke, and
 * ends when it finishes, stops, or asks. No clock of its own, so a test can run
 * a day through it.
 */
export interface Clock {
  /** Seconds. */
  now(): number;
  later(seconds: number, fn: () => void): void;
}

/** What a tool says about itself, when it does. "there": it's running, and that's all that can be said. */
export type Status = "busy" | "waiting" | "idle" | "there";

/** How long after its last words a reply is known to be over. */
const TELL = 0.35;
/** Between one landing and the next of the same agent. */
const REST = 0.2;
/** Still playing the last one this much later? The next is said in one breath. */
const BEHIND = 1;
/** A tool that says it's idle may only be slow to write down its last words. */
const GRACE = 4;
/** It says it's waiting a moment before it's written down what for. */
const PAUSE = 0.8;
/** Finished this long ago, and nobody says it's still there. A night, or a very long lunch. */
const GONE = 8 * 3600;
/** In the middle of something, not a word for this long, and nobody says it's still there. */
const DOUBT = 6 * 3600;
/** Strokes kept to draw for a page that opens late. */
const KEEP = 48;

interface One {
  readonly key: string;
  readonly tool: Tool;
  /** Empty until it does something you'd see. Then never anyone else's. */
  id: string;
  name: string;
  readonly of: One | null;
  /** Helpers it has had. */
  helpers: number;
  readonly seed: number;
  doing: Doing;
  /** Has said something, so the page knows it. */
  shown: boolean;
  /** Its turn: a count, and where it's got to. 0 is between turns. */
  turns: number;
  open: boolean;
  sofar: SoFar;
  /** When everything it has said will have been played. */
  free: number;
  heard: number;
  /** Has written something down since I started, so how it stops means something. */
  wrote: boolean;
  alive: boolean;
  status: Status;
  said: ReplyEvent[];
  ending: number;
  /** It has ended, and will say so once its last words have been played. */
  soon: boolean;
}

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
export const word = (n: number): string => (n < 20 ? ONES[n]! : n < 100 ? TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : "") : String(n));
const over = (d: Doing): boolean => d === "yours" || d === "done" || d === "stopped";

export class Agents {
  private readonly all = new Map<string, One>();
  private count = 0;
  private tops = 0;
  /** Whose transcript "a2" is, or whoever it's helping. */
  keyOf(id: string): string {
    for (const a of this.all.values()) if (a.id === id) return (a.of ?? a).key;
    return "";
  }

  /** Someone got their number. */
  onMet: (name: string, key: string, tool: Tool) => void = () => {};

  constructor(
    private readonly tell: (m: Feed) => void,
    private readonly clock: Clock,
    /** 0-1. Only for keys and salt, so a run can't be matched with another. */
    private readonly dice: () => number = Math.random,
    private readonly made = false,
  ) {}

  /** Several things that were written down in one go. */
  land(key: string, tool: Tool, parent: string, happenings: readonly Happening[]): void {
    if (happenings.length === 0) return;
    // Finished, and already on to the next thing you typed: two turns.
    const over = happenings.findIndex((h) => h.what === "finished" || h.what === "stopped");
    if (over >= 0 && over < happenings.length - 1) {
      this.land(key, tool, parent, happenings.slice(0, over + 1));
      this.land(key, tool, parent, happenings.slice(over + 1));
      return;
    }
    const now = this.clock.now();
    const a = this.meet(this.know(key, tool, parent));
    a.heard = now;
    a.wrote = true;
    a.ending += 1;
    a.soon = false;
    const asks = happenings.some((h) => h.what === "asked");
    const how = happenings[happenings.length - 1]!.what;
    // Helpers only let go. If theirs came home too, it would sound like the answer had.
    const last = (asks || how === "finished") && !a.of;

    const start = Math.max(now, a.free);
    const { strokes, sofar, asked } = land(happenings, this.stream(a, true), Math.floor(this.dice() * 2 ** 31), a.open ? a.sofar : FRESH);
    if (strokes.length > 0) {
      if (!a.open) this.begin(a, start - now, last);
      a.sofar = sofar;
      const breath = start - now > BEHIND ? [{ after: 0, stroke: strokes.map((s) => s.stroke).reduce(join) }] : strokes;
      for (const s of breath) this.send(a, s.stroke, start - now + s.after, last);
      a.free = start + breath[breath.length - 1]!.after + REST;
    }
    if (asks || how === "finished") this.end(a, "done", asks || asked);
    else if (how === "stopped") this.end(a, "stopped", false);
    else this.does(a, DOES[how]);
  }

  /** The tool's own word for how a session is. Only what the transcript can't say. */
  status(key: string, status: Status): void {
    // Someone who needs you, or is in the middle of something, is worth knowing about even if they've written nothing since I started.
    const a = this.all.get(key) ?? (status === "waiting" || status === "busy" ? this.know(key, "claude", "") : null);
    if (!a) return;
    a.alive = true;
    if (status === "there") return;
    const was = a.status;
    a.status = status;
    if (status === "waiting") {
      // If it was a question, the question is on its way and speaks for itself.
      this.clock.later(PAUSE, () => {
        if (a.status === "waiting" && a.doing !== "yours") this.needs(a);
      });
    } else if (status === "busy") {
      if (!a.shown || a.doing === "yours") this.does(a, "working");
    } else if (a.soon) return;
    else if (a.open || (a.shown && !over(a.doing)) || (a.doing === "yours" && was === "waiting")) {
      // Idle in the middle of a turn: you pressed escape. Unless its last words are still on their way.
      const mark = ++a.ending;
      const { heard, doing } = a;
      this.clock.later(GRACE, () => {
        if (a.ending !== mark || a.heard !== heard || !(a.open || a.doing === doing)) return;
        // Not a word from it since I came in: it was nearly done then, and now it is.
        this.end(a, a.wrote ? "stopped" : "done", false);
      });
    }
  }

  /**
   * It wants a yes before it goes on. What it's asking about is the last thing
   * it wrote down, so that's what the question is made of.
   */
  private needs(a: One): void {
    this.meet(a);
    const about = a.said[a.said.length - 1];
    if (a.open && about?.type === "stroke") {
      const now = this.clock.now();
      const start = Math.max(now, a.free);
      const ask: Stroke = { ...about, place: "prose", opens: true, begins: true, stop: "question", past: 0, asking: true, ordinal: 0, level: 0, lines: 0, indent: 0 };
      this.send(a, ask, start - now, true);
      a.free = start + REST;
    }
    this.end(a, "done", true);
  }

  /** The process went away without a word. */
  lost(key: string): void {
    const a = this.all.get(key);
    if (!a) return;
    a.alive = false;
    const asked = a.status === "waiting";
    a.status = "idle";
    if (!a.shown) return;
    if (a.open) this.end(a, "lost", false);
    else if (!over(a.doing)) this.does(a, "stopped");
    // Nobody's left to answer. If it had asked for a yes it never got to finish; if it had asked out loud, it had.
    else if (a.doing === "yours") this.does(a, asked ? "stopped" : "done");
    this.dismiss(a);
  }

  /**
   * Forget whoever finished a long time ago. Never someone who's in the middle
   * of something: a command can take an hour and say nothing. Only when it's
   * been most of a day, and nobody says they're still there, is it called off.
   */
  sweep(): void {
    const now = this.clock.now();
    for (const [key, a] of this.all) {
      if (a.alive) continue;
      if (!over(a.doing)) {
        if (now - a.heard < DOUBT || (a.of && a.of.alive && !over(a.of.doing))) continue;
        if (a.open) this.end(a, "lost", false);
        else if (a.shown) this.does(a, "stopped");
        continue;
      }
      if (now - a.heard < GONE || [...this.all.values()].some((x) => x.of === a)) continue;
      if (a.open) this.end(a, "lost", false);
      this.all.delete(key);
      if (a.shown) this.tell({ t: "gone", id: a.id });
    }
  }

  hello(): Feed {
    const now = this.clock.now();
    const shown = [...this.all.values()].filter((a) => a.shown);
    return { t: "hello", made: this.made, agents: shown.map((a) => ({ ...facts(a), quiet: Math.max(0, Math.round(now - a.heard)), said: a.said })) };
  }

  private know(key: string, tool: Tool, parent: string): One {
    let a = this.all.get(key);
    if (a) return a;
    const of = parent && parent !== key ? this.know(parent, tool, "") : null;
    a = {
      // A helper's helper is still that agent's.
      key, tool, id: "", name: "", of: of?.of ?? of, helpers: 0,
      seed: Math.floor(this.dice() * 2 ** 31),
      doing: "working", shown: false, turns: 0, open: false, sofar: FRESH, free: 0, heard: this.clock.now(), wrote: false, alive: false, status: "busy", said: [], ending: 0, soon: false,
    };
    this.all.set(key, a);
    return a;
  }

  /** It's about to do something you'd see, so it needs a name. Counted up, and never handed on. */
  private meet(a: One): One {
    if (a.id) return a;
    if (a.of) this.meet(a.of);
    const n = a.of ? ++a.of.helpers : ++this.tops;
    a.id = `a${++this.count}`;
    a.name = a.of ? `${a.of.name}'s helper${n > 1 ? ` ${n}` : ""}` : word(n);
    if (!a.of) this.onMet(a.name, a.key, a.tool);
    return a;
  }

  /** Its helpers stopped when it did. One that hadn't will say something, and be back. */
  private dismiss(a: One): void {
    for (const x of this.all.values()) {
      if (x.of !== a || over(x.doing)) continue;
      if (x.open) this.end(x, "lost", false);
      else if (x.shown) this.does(x, "stopped");
    }
  }

  private stream(a: One, next = false): string {
    return `${a.id}.${a.turns + (next && !a.open ? 1 : 0)}`;
  }

  private begin(a: One, wait: number, last: boolean): void {
    a.turns += 1;
    a.open = true;
    a.sofar = FRESH;
    this.send(a, { type: "begin", stream: this.stream(a), at: 0, from: a.tool, seed: a.seed }, wait, last);
  }

  private end(a: One, how: End["how"], asked: boolean): void {
    a.ending += 1;
    const doing: Doing = how === "done" ? (asked && !a.of ? "yours" : "done") : "stopped";
    if (doing === "stopped" && !a.of) this.dismiss(a);
    if (!a.open) {
      // It asked with nothing said, or it's over and nothing was heard.
      this.does(a, doing);
      return;
    }
    a.open = false;
    const now = this.clock.now();
    const wait = Math.max(now, a.free - REST) - now + (how === "done" ? TELL : 0);
    this.send(a, { type: "end", stream: this.stream(a), at: 0, how: a.of && how === "done" ? "lost" : how, asked: asked && !a.of }, wait, !a.of);
    a.free = now + wait + REST;
    const mark = a.ending;
    a.soon = true;
    this.clock.later(wait, () => {
      if (a.ending !== mark || a.open) return;
      a.soon = false;
      this.does(a, doing);
    });
  }

  private does(a: One, doing: Doing): void {
    this.meet(a);
    if (a.doing === doing && a.shown) return;
    a.doing = doing;
    this.show(a);
  }

  private show(a: One): void {
    this.meet(a);
    if (a.of && !a.of.shown) this.show(a.of);
    a.shown = true;
    this.tell({ t: "agent", agent: facts(a) });
  }

  private send(a: One, event: ReplyEvent | Stroke, wait: number, last: boolean): void {
    const e = plain(event);
    const go = (): void => {
      if (!a.shown) this.show(a);
      a.said.push(e);
      if (a.said.length > KEEP) a.said.shift();
      this.tell({ t: "event", id: a.id, event: e, last });
    };
    if (wait <= 0.001) go();
    else this.clock.later(wait, go);
  }
}

const DOES = { busy: "working", thought: "thinking", said: "talking", wrote: "code", ran: "tool", asked: "yours", finished: "done", stopped: "stopped" } as const satisfies Record<Happening["what"], Doing>;
const facts = (a: One): Agent => agent({ id: a.id, name: a.name, of: a.of?.id ?? null, doing: a.doing });
