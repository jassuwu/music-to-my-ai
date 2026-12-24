import type { Arrival, Stroke } from "../core/types";
import { join } from "../music/gather";
import { Markdown } from "../read/markdown";
import { Reader } from "../read/reader";
import type { Happening } from "./transcripts";

/**
 * A message lands whole. What does that sound like?
 *
 * Not like typing: it wasn't, and pretending would break the one rule. It's a
 * phrase, played on landing, over in about a second, and every note in it is
 * caused by text that is already there.
 *
 * I put landings through all three directions three ways and read the scores:
 *
 *   one stroke       felt and fingers play a rolled chord, raga a single note.
 *                    a question sounds like a statement, a list like a paragraph
 *   six even slices  fine for a sentence or two. for a page of text every slice
 *                    is a lump of its own: felt rolls six deep chords in a second
 *   weight and tail  one lump, which all three have a gesture for, then the last
 *                    sentence said lightly. 6 notes where slices gave 31, and
 *                    you still hear how it left off
 *
 * So: short text is a phrase, long text is one weight and its last sentence.
 * Blocks (items, rows) are kept whole, because their steps are the news.
 */

/** Seconds from the first stroke of a landing to its last. */
export const SPAN = 1;
/** Strokes in one landing. More than this in a second and hands can't. */
export const MOST = 7;
/** From here up the directions hear a lump. There's one in a landing, and it's first. */
const HEAVY = 110;
/** About six words: what one note stands for when a sentence is read aloud. */
const PIECE = 32;
/** Code comes in at most this many handfuls of lines. */
const HANDFULS = 4;
/** Longer than anything worth reading closely. The rest is counted, not read. */
const PLENTY = 20_000;

export interface Timed {
  /** Seconds after it landed. */
  readonly after: number;
  readonly stroke: Stroke;
}

/** Where the turn had got to. Numbers, so nothing said is kept between landings. */
export interface SoFar {
  readonly total: number;
  readonly block: number;
}
export const FRESH: SoFar = { total: 0, block: 0 };

export interface Landing {
  readonly strokes: readonly Timed[];
  readonly sofar: SoFar;
  /** The last thing said was a question. */
  readonly asked: boolean;
}

/**
 * `salt` goes into the one number that's made from the words, so it can't be
 * matched against a guess. `most` shrinks when there's no time.
 */
export function land(happenings: readonly Happening[], stream: string, salt: number, sofar: SoFar = FRESH, most = MOST): Landing {
  // One reader per landing. It holds the sentence it's in, and goes when this returns.
  const reader = new Reader(stream, "", salt);
  let block = 0;
  const parts: Stroke[][] = [];
  const last = (): Stroke | undefined => parts[parts.length - 1]?.[0];

  for (const h of happenings) {
    if (!("text" in h) || h.text.trim() === "") continue;
    if (h.what === "thought" || h.what === "ran") {
      const s = gist(reader, h.text, h.what === "thought" ? "thinking" : "tool", ++block);
      if (!s) continue;
      // Four commands at once are one tap.
      if (last()?.place === s.place) parts[parts.length - 1] = [join(last()!, s)];
      else parts.push([s]);
    } else if (h.what === "wrote") {
      const s = code(reader, h.text, ++block);
      if (last()?.place === "code") parts[parts.length - 1]!.push(...s);
      else if (s.length > 0) parts.push(s);
    } else {
      const arrivals = new Markdown().write(0, `${h.text.slice(-PLENTY)}\n`);
      const strokes = arrivals.flatMap((a) => pieces({ ...a, block: block + a.block })).flatMap((a) => reader.read(a) ?? []);
      block += arrivals[arrivals.length - 1]?.block ?? 0;
      if (strokes.length > 0) parts.push(strokes);
    }
  }

  const small = parts.filter((p) => p.length === 1).length;
  const big = Math.max(1, parts.length - small);
  const room = Math.max(1, Math.floor((most - small) / big));
  const strokes = parts.flatMap((p) => (p.length === 1 ? p : p[0]!.place === "code" ? handfuls(p, Math.min(room, HANDFULS)) : phrase(p, room)));

  const waits = strokes.slice(1).map((_, i) => rest(strokes[i]!));
  const long = waits.reduce((a, b) => a + b, 0);
  const squeeze = Math.min(1, SPAN / Math.max(SPAN, long));
  let after = 0;
  let { total } = sofar;
  const timed = strokes.map((s, i): Timed => {
    if (i > 0) after += waits[i - 1]! * squeeze;
    const stroke = { ...s, total, block: s.block + sofar.block };
    total += s.chars;
    return { after, stroke };
  });
  return {
    strokes: timed,
    sofar: { total, block: sofar.block + block },
    asked: reader.end(0, "done").asked,
  };
}

/** The breath after a stroke. A thought or a weight wants a moment. */
const rest = (s: Stroke): number => (s.place === "thinking" ? 0.3 : s.chars >= HEAVY && s.place !== "code" ? 0.36 : 0.165);

/** One stroke for the lot: how much it was, and nothing about it. */
function gist(reader: Reader, text: string, place: "thinking" | "tool", block: number): Stroke | null {
  const head = text.trim().slice(0, 300);
  const s = reader.read({ at: 0, text: head, place, block, level: 0, ordinal: 0 });
  return s && { ...s, chars: text.length, words: Math.max(1, Math.round((s.words * text.length) / head.length)) };
}

/** A line is the unit and the indent is the tune, so lines stay whole. */
function code(reader: Reader, text: string, block: number): Stroke[] {
  const lines = text.slice(0, PLENTY * 4).split("\n").filter((l) => l.trim() !== "");
  return lines.flatMap((l) => reader.read({ at: 0, text: `${l}\n`, place: "code", block, level: 0, ordinal: 0 }) ?? []);
}

/** Cut on spaces, or anywhere in a script that has none. */
function pieces(a: Arrival): Arrival[] {
  const out: Arrival[] = [];
  let from = 0;
  while (from < a.text.length) {
    let to = Math.min(a.text.length, from + PIECE);
    while (to < a.text.length && to < from + PIECE * 1.6 && !/\s/.test(a.text[to - 1]!)) to++;
    // A scrap at the end belongs to the piece before it.
    if (a.text.length - to < 9) to = a.text.length;
    out.push({ ...a, text: a.text.slice(from, to) });
    from = to;
  }
  return out;
}

const all = (s: readonly Stroke[]): Stroke => s.reduce(join);

function handfuls(lines: readonly Stroke[], most: number): Stroke[] {
  const n = Math.min(most, lines.length);
  return Array.from({ length: n }, (_, i) => {
    const some = lines.slice(Math.floor((i * lines.length) / n), Math.floor(((i + 1) * lines.length) / n));
    // It's the first line of a handful that says how far in it is.
    return { ...all(some), indent: some[0]!.indent };
  });
}

function phrase(strokes: readonly Stroke[], most: number): Stroke[] {
  const blocks: Stroke[][] = [];
  for (const s of strokes) {
    if (s.opens || blocks.length === 0) blocks.push([]);
    blocks[blocks.length - 1]!.push(s);
  }
  let units: Stroke[] = [...strokes];
  if (blocks.length >= 3) {
    units = blocks.map(all);
    if (units[units.length - 1]!.chars >= HEAVY) units.splice(-1, 1, ...blocks[blocks.length - 1]!);
  }
  if (units.length <= most && units.every((u) => u.chars < HEAVY)) return units;
  let first = units.length;
  while (first > 1 && units.length - first < most - 1 && units[first - 1]!.chars < HEAVY) first--;
  let k = first;
  if (blocks.length < 3 || first === units.length) {
    // Where the last sentence starts, if that's near enough. Otherwise its last few words.
    k = Math.max(first, units.length - 3);
    for (let j = first; j < units.length - 1; j++) if (units[j]!.begins || units[j]!.opens) k = j;
  }
  return [all(units.slice(0, k)), ...units.slice(k)];
}
