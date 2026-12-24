import type { Gesture, Player } from "../src/core/types";

/** Cymbal and glockenspiel aren't on the line, so they light nothing. */
const SECTION: Partial<Record<Player, string>> = {
  violins: "strings", violas: "strings", celli: "strings", basses: "strings",
  flute: "winds", oboe: "winds", clarinet: "winds", bassoon: "winds",
  harp: "harp",
  horn: "brass", trumpet: "brass", trombone: "brass", tuba: "brass",
  timpani: "timpani",
};

/** A plucked or struck note has no length of its own. Long enough to see. */
const LEAST = 0.3;

interface Sounding {
  readonly word: HTMLElement;
  readonly stream: string;
  readonly from: number;
  to: number;
  /** A desk plays one held note at a time. */
  readonly line: number | undefined;
}

/** Who's playing, from the notes the engine wrote and nothing else. */
export class Players {
  private readonly words = new Map<string, HTMLElement>();
  private notes: Sounding[] = [];
  private frame = 0;

  constructor(line: HTMLElement, private readonly now: () => number) {
    for (const word of line.querySelectorAll<HTMLElement>("span")) this.words.set(word.textContent!, word);
  }

  hear(gestures: readonly Gesture[]): void {
    for (const g of gestures) {
      if (g.type === "damp") {
        for (const n of this.notes) if (n.stream === g.stream && n.from <= g.at) n.to = Math.min(n.to, g.at + g.over);
        continue;
      }
      if (g.art === "lean") continue;
      const line = g.hint?.["line"];
      if (line !== undefined) for (const n of this.notes) if (n.line === line) n.to = Math.min(n.to, g.at);
      const word = g.who && g.art !== "off" && this.words.get(SECTION[g.who] ?? "");
      if (word) this.notes.push({ word, stream: g.stream, from: g.at, to: g.at + Math.max(LEAST, g.hold), line });
    }
    if (this.notes.length > 0 && !this.frame) this.frame = requestAnimationFrame(this.draw);
  }

  clear(): void {
    this.notes = [];
    this.draw();
  }

  private readonly draw = (): void => {
    const now = this.now();
    this.notes = this.notes.filter((n) => n.to > now);
    const on = new Set(this.notes.filter((n) => n.from <= now).map((n) => n.word));
    for (const word of this.words.values()) word.classList.toggle("on", on.has(word));
    this.frame = this.notes.length > 0 ? requestAnimationFrame(this.draw) : 0;
  };
}
