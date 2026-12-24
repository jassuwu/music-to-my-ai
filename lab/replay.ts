/**
 * Recordings of replies arriving. The text is ours and made up; the timing is
 * drawn from what was measured on the live sites (tracker/tickets/0006):
 *
 *   claude.ai     4.8 callbacks a second, median 33 characters, records in clumps
 *   chatgpt.com   6.6 a second, median 3 characters, p90 43, half the gaps < 50 ms
 *
 * Same file, same seed, same stream, every time.
 */
import type { Arrival, ReplyEvent } from "../src/core/types";
import { rng, type Rng } from "../src/music/rng";
import { Markdown } from "../src/read/markdown";
import { Reader } from "../src/read/reader";

export interface Piece {
  readonly at: number;
  readonly text: string;
  readonly channel?: "thinking" | "tool";
}

export interface Recording {
  readonly id: string;
  readonly title: string;
  readonly site: string;
  readonly pieces: readonly Piece[];
  readonly end: { readonly at: number; readonly how: "done" | "stopped" | "lost" };
}

interface Pace {
  /** Next piece size in characters. */
  readonly size: (r: Rng) => number;
  /** Seconds until the piece after it. */
  readonly gap: (r: Rng) => number;
  /** Seconds between the last text and anyone knowing it was the last. */
  readonly tell: number;
}

const normal = (r: Rng): number => Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(2 * Math.PI * r());
const lognormal = (r: Rng, median: number, sigma: number): number => median * Math.exp(sigma * normal(r));

export const PACES: Record<string, Pace> = {
  claude: {
    size: (r) => Math.max(1, lognormal(r, 30, 0.45)),
    gap: (r) => Math.min(1.2, lognormal(r, 0.19, 0.45)),
    tell: 0.25,
  },
  chatgpt: {
    size: (r) => (r() < 0.62 ? lognormal(r, 3, 0.5) : lognormal(r, 22, 0.6)),
    gap: (r) => (r() < 0.55 ? 0.016 + r() * 0.035 : Math.min(1, lognormal(r, 0.24, 0.5))),
    tell: 0.9,
  },
  /** A frame-by-frame renderer on a quick model: a piece every frame or two. */
  frames: {
    size: (r) => lognormal(r, 5, 0.5),
    gap: (r) => 0.0167 * (1 + Math.floor(r() * 2.5)),
    tell: 0.9,
  },
  /** A big model taking its time: a word or two, then a word or two. */
  slow: {
    size: (r) => lognormal(r, 7, 0.35),
    gap: (r) => Math.min(0.7, lognormal(r, 0.27, 0.35)),
    tell: 0.25,
  },
  /** Fifty characters a second, which is about as fast as anyone reads. */
  steady: {
    size: (r) => lognormal(r, 9, 0.4),
    gap: (r) => Math.min(0.6, lognormal(r, 0.195, 0.28)),
    tell: 0.25,
  },
  /** Thousands of tokens a second. The whole reply in a handful of lumps. */
  instant: {
    size: (r) => lognormal(r, 700, 0.5),
    gap: (r) => 0.05 + r() * 0.12,
    tell: 0.9,
  },
};

export function stream(source: string, pace: Pace, seed: number): { pieces: Piece[]; last: number } {
  const r = rng(seed);
  const pieces: Piece[] = [];
  let at = 0;
  let channel: Piece["channel"];
  const parts = source.split(/(<thinking>\n?|<\/thinking>\n?|<!-- wait [\d.]+ -->\n?)/);
  for (const part of parts) {
    if (part.startsWith("<thinking>")) { channel = "thinking"; continue; }
    if (part.startsWith("</thinking>")) { channel = undefined; continue; }
    const wait = /^<!-- wait ([\d.]+) -->/.exec(part);
    if (wait) { at += Number(wait[1]); continue; }
    // An emoji is several characters that only mean something together.
    const whole = /[^\x00-\u02ff\u2000-\u206f]/.test(part) ? new Set([...new Intl.Segmenter().segment(part)].map((s) => s.index)) : null;
    for (let i = 0; i < part.length; ) {
      // Tokens end on word edges far more often than inside words.
      let j = Math.min(part.length, i + Math.max(1, Math.round(pace.size(r))));
      if (j < part.length && r() < 0.8) while (j < part.length && /\w/.test(part[j]!) && /\w/.test(part[j - 1]!)) j++;
      while (whole && j < part.length && !whole.has(j)) j++;
      pieces.push({ at, text: part.slice(i, j), ...(channel ? { channel } : {}) });
      i = j;
      at += pace.gap(r);
    }
  }
  return { pieces, last: pieces[pieces.length - 1]?.at ?? 0 };
}

/** A reply file, `front matter` and all, as a recording. */
export function record(id: string, text: string, over: { site?: string; seed?: number } = {}): Recording {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`${id}.md has no front matter`);
  const meta = Object.fromEntries(m[1]!.split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  const site = over.site ?? meta.site ?? "claude";
  const pace = PACES[site]!;
  const seed = over.seed ?? [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
  const { pieces, last } = stream(m[2]!.trimEnd(), pace, seed);
  const how = (meta.end ?? "done") as Recording["end"]["how"];
  return { id, title: meta.title ?? id, site, pieces, end: { at: last + (how === "done" ? pace.tell : 0.3), how } };
}

/** What lands and what a composer hears of it, side by side. */
export function unfold(rec: Recording, from = 0, streamId = rec.id, seed = 1): { arrivals: Arrival[]; events: ReplyEvent[] } {
  const md = new Markdown();
  const reader = new Reader(streamId, rec.site, seed);
  const events: ReplyEvent[] = [reader.begin(from + (rec.pieces[0]?.at ?? 0))];
  const arrivals: Arrival[] = [];
  for (const p of rec.pieces) {
    for (const a of md.write(from + p.at, p.text, p.channel)) {
      arrivals.push(a);
      const s = reader.read(a);
      if (s) events.push(s);
    }
  }
  events.push(reader.end(from + rec.end.at, rec.end.how));
  return { arrivals, events };
}

/** The recording as a composer hears it, starting at `from` seconds. */
export const events = (rec: Recording, from = 0, streamId = rec.id, seed = 1): ReplyEvent[] => unfold(rec, from, streamId, seed).events;
