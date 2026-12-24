import type { End, Place, ReplyEvent, Stop } from "../core/types";

/**
 * What the page is told. This is the wall: everything that crosses is built
 * here field by field, out of numbers and the few words below. A path or a
 * sentence has no way to be in it, even by mistake.
 */
export type Doing =
  | "working" // it's its turn, and nothing has landed yet
  | "thinking"
  | "talking"
  | "code"
  | "tool"
  | "yours" // it asked, or needs a yes
  | "done"
  | "stopped";

export interface Agent {
  /** "a1". Counted, not taken from anything. */
  readonly id: string;
  /** "one", or "one's helper". */
  readonly name: string;
  /** Whose helper it is. */
  readonly of: string | null;
  readonly doing: Doing;
}

export type Feed =
  /** Everyone there is, the last of what they said, and how many seconds ago that was, for a page that just opened. */
  | { readonly t: "hello"; readonly made: boolean; readonly agents: readonly (Agent & { readonly quiet: number; readonly said: readonly ReplyEvent[] })[] }
  | { readonly t: "agent"; readonly agent: Agent }
  /** `last`: its turn ends with this landing. Whoever plays it can let it step forward. */
  | { readonly t: "event"; readonly id: string; readonly event: ReplyEvent; readonly last: boolean }
  | { readonly t: "gone"; readonly id: string };

const PLACES: readonly Place[] = ["thinking", "prose", "heading", "list", "quote", "table", "code", "tool"];
const STOPS: readonly Stop[] = ["none", "word", "clause", "line", "sentence", "question"];
const HOWS: readonly End["how"][] = ["done", "stopped", "lost"];
const DOINGS: readonly Doing[] = ["working", "thinking", "talking", "code", "tool", "yours", "done", "stopped"];

const num = (x: number): number => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : 0);
const one = <T extends string>(of: readonly T[], x: T): T => of[Math.max(0, of.indexOf(x))]!;
const id = (x: string): string => (/^a\d+(\.\d+)?$/.test(x) ? x : "a0");
const NAME = /^([a-z]+(-[a-z]+)?|\d{3,6})('s helper( \d+)?)?$/;

/** The only way an event gets out. */
export function plain(e: ReplyEvent): ReplyEvent {
  if (e.type === "begin") return { type: "begin", stream: id(e.stream), at: 0, from: e.from === "codex" ? "codex" : "claude", seed: num(e.seed) };
  if (e.type === "end") return { type: "end", stream: id(e.stream), at: 0, how: one(HOWS, e.how), asked: e.asked === true };
  return {
    type: "stroke", stream: id(e.stream), at: 0, chars: num(e.chars), words: num(e.words), lines: num(e.lines),
    place: one(PLACES, e.place), level: num(e.level), ordinal: num(e.ordinal), opens: e.opens === true, begins: e.begins === true,
    stop: one(STOPS, e.stop), past: num(e.past), indent: num(e.indent), asking: e.asking === true, sentence: num(e.sentence),
    block: num(e.block), sofar: num(e.sofar), total: num(e.total), grain: num(e.grain),
  };
}

export const agent = (a: Agent): Agent => ({
  id: id(a.id), name: NAME.test(a.name) ? a.name : "someone", of: a.of === null ? null : id(a.of), doing: one(DOINGS, a.doing),
});

/** One message, as the browser wants it. */
export const sse = (m: Feed): string => `data: ${JSON.stringify(m)}\n\n`;
