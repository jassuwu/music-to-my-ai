/**
 * A working day, played through every direction in a minute. Half nine to half
 * six: bursts of work, a couple of meetings, lunch, somebody's playlist, two or
 * three tabs at once, and most of it while looking at something else.
 *
 *   nice bun lab/day.ts [direction…] [--seed 1] [--no-house] [--audio]
 *
 * This is where "pleasant for a minute, unbearable by lunch" would show.
 */
import { Glob } from "bun";
import type { Composer, Direction, Gesture, Note, ReplyEvent, Scene } from "../src/core/types";
import { AT_HAND } from "../src/core/types";
import { DIRECTIONS, direction } from "../src/directions";
import { rng, type Rng } from "../src/music/rng";
import { House } from "../src/stage/house";
import { render } from "../src/stage/perform";
import { loudness } from "./ears";
import { loadPacks } from "./packs";
import { events, recording, type Piece, type Recording } from "./streams";
import { wav } from "./wav";

export interface Reply {
  readonly n: number;
  readonly id: string;
  readonly stream: string;
  readonly from: number;
  readonly until: number;
  readonly events: readonly ReplyEvent[];
}
interface Fact {
  readonly at: number;
  readonly what: "event" | "look" | "outside";
  readonly event?: ReplyEvent;
  readonly stream?: string;
  readonly on?: boolean;
}
export interface Day {
  readonly replies: readonly Reply[];
  readonly facts: readonly Fact[];
}

const H = 3600;
const START = 9.5 * H;
/** From, to, and whether another tab is making sound. */
const AWAY: [number, number, boolean][] = [
  [10.75 * H, 11.4 * H, true], // standup that wasn't
  [13 * H, 13.85 * H, false], // lunch
  [15.5 * H, 16 * H, true], // call
  [16.9 * H, 17.15 * H, true], // three songs from somewhere
];

export async function day(seed: number): Promise<Day> {
  const r = rng(seed * 7919 + 11);
  const ids = [...new Glob("*.md").scanSync(`${import.meta.dir}/replies`)].map((f) => f.slice(0, -3)).sort();
  // Short ones and code happen a lot. A migration guide doesn't.
  const often: Record<string, number> = { done: 4, yes: 2, error: 3, sql: 2, agent: 4, code: 3, question: 2, which: 2, long: 0.6, poem: 0.4, hindi: 0.5, japanese: 0.5, stopped: 0.8, lost: 0.3 };
  const bag = ids.flatMap((id) => Array.from({ length: Math.round((often[id] ?? 1) * 5) }, () => id));
  const cache = new Map<string, Recording>();
  const rec = async (id: string, s: number): Promise<Recording> => {
    const key = `${id}${s % 3}`;
    if (!cache.has(key)) cache.set(key, await recording(id, { seed: s % 3 }));
    return cache.get(key)!;
  };
  /** An agent at work: minutes of it, in one reply, with waits where it runs things. */
  const run = async (s: number): Promise<Recording> => {
    const pieces: Piece[] = [];
    let t = 0;
    for (let i = 0, n = 4 + Math.floor(r() * 9); i < n; i++) {
      const part = await rec(["agent", "refactor", "error", "code", "sql", "why", "long", "done"][Math.floor(r() * 8)]!, s + i);
      for (const p of part.pieces) pieces.push({ ...p, at: p.at + t, ...(p === part.pieces[0] ? { text: `\n\n${p.text}` } : {}) });
      t = pieces[pieces.length - 1]!.at + 1.5 + r() * 14;
    }
    return { id: "run", title: "an agent, working", site: "claude", pieces, end: { at: pieces[pieces.length - 1]!.at + 0.25, how: "done" } };
  };
  const replies: Reply[] = [];
  const facts: Fact[] = [];
  let conversation = 1;
  let at = START + 120;
  while (at < 18.5 * H) {
    // A stretch of work, then something else for a while.
    const stretch = at + (12 + r() * 40) * 60;
    conversation = Math.floor(r() * 1e6);
    while (at < stretch && at < 18.5 * H) {
      const busy = AWAY.find(([a, b]) => at >= a && at < b);
      // In a meeting you still answer an agent now and then. At lunch you don't.
      if (busy && !busy[2]) {
        at = busy[1] + r() * 200;
        continue;
      }
      let end = at;
      const together = r() < 0.16 ? 2 : r() < 0.06 ? 3 : 1;
      for (let t = 0; t < together; t++) {
        const id = r() < (busy ? 0.3 : 0.13) ? "run" : bag[Math.floor(r() * bag.length)]!;
        const n = replies.length;
        const stream = `r${n}`;
        const from = at + t * (3 + r() * 9);
        const ev = events(id === "run" ? await run(n) : await rec(id, n), from, stream, t === 0 ? conversation : Math.floor(r() * 1e6));
        const until = ev[ev.length - 1]!.at;
        replies.push({ n, id, stream, from, until, events: ev });
        for (const event of ev) facts.push({ at: event.at, what: "event", event });
        // Second and third tabs are never the one in front.
        if (t > 0) facts.push({ at: from + 0.001, what: "look", stream, on: false });
        else if (r() < 0.62) {
          facts.push({ at: from + 1 + r() * 5, what: "look", stream, on: false });
          if (r() < 0.35) facts.push({ at: from + (until - from) * (0.6 + r() * 0.4), what: "look", stream, on: true });
        }
        end = Math.max(end, until);
      }
      at = end + 12 + -Math.log(1 - r() * 0.98) * (busy ? 300 : 120);
    }
    at += (4 + r() * 14) * 60;
  }
  for (const [a, b, sound] of AWAY) if (sound) facts.push({ at: a, what: "outside", on: true }, { at: b, what: "outside", on: false });
  facts.sort((a, b) => a.at - b.at);
  return { replies, facts };
}

interface Said {
  readonly event: ReplyEvent;
  readonly scene: Scene;
}

/** The day as the house lets it through, playing as it goes so it can get tired. */
export function perform(composer: Composer, d: Day, housed: boolean): { notes: Note[]; all: Gesture[]; said: Said[]; quieted: number[] } {
  const house = new House();
  const all: Gesture[] = [];
  const said: Said[] = [];
  const level: number[] = [];
  let now = d.facts[0]?.at ?? 0;
  let sounding = 0;
  const take = (gs: readonly Gesture[]): void => {
    for (const g of gs) {
      all.push(g);
      if (g.type !== "note") continue;
      // Roughly what the stage would report: it's audible for a second or two.
      const until = g.at + 1.4;
      if (until > sounding) house.sounded(until - Math.max(sounding, g.at), g.at);
      sounding = Math.max(sounding, until);
    }
  };
  for (const f of d.facts) {
    const until = Math.min(f.at, now + 6);
    for (; now < until; now += 0.01) take(composer.tick(now));
    now = Math.max(now, f.at);
    take(composer.tick(now));
    if (f.what === "outside") {
      if (housed && house.outside(f.on!, f.at)) all.push({ type: "damp", stream: "", at: f.at, over: 0.5, cause: f.at });
    } else if (f.what === "look") {
      if (housed) house.look(f.stream!, f.on!, f.at);
    } else {
      const out = housed ? house.admit(f.event!, f.at, f.at / H) : [{ event: f.event!, scene: { ...AT_HAND, hour: f.at / H } }];
      for (const s of out) {
        said.push(s);
        level.push(20 * Math.log10(house.level(f.at) / house.level(0) || 1));
        take(composer.hear(s.event, s.scene));
      }
    }
  }
  for (const stop = now + 6; now < stop; now += 0.01) take(composer.tick(now));
  all.sort((a, b) => a.at - b.at);
  // Leaning on a note, or letting go of one, isn't playing another.
  return { notes: all.filter((g): g is Note => g.type === "note" && g.art !== "lean" && g.art !== "off"), all, said, quieted: level };
}

const pct = (a: number, b: number): number => (b === 0 ? 0 : (100 * a) / b);
const mean = (x: readonly number[]): number => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0);
const round = (x: number, p = 1): number => Math.round(x * 10 ** p) / 10 ** p;

/** How often a thing in the list has been heard before today. */
function again(list: readonly string[]): number {
  const seen = new Set<string>();
  let n = 0;
  for (const x of list) {
    if (seen.has(x)) n++;
    seen.add(x);
  }
  return pct(n, list.length);
}

export function measure(d: Day, { notes, said }: { notes: Note[]; said: Said[] }): Record<string, number> {
  const by = new Map<string, Note[]>();
  for (const n of notes) {
    if (!by.has(n.stream)) by.set(n.stream, []);
    by.get(n.stream)!.push(n);
  }
  const heard = d.replies.filter((r) => (by.get(r.stream)?.length ?? 0) > 0);
  const tune = (r: Reply): Note[] => by.get(r.stream)!.filter((n) => n.role === "lead");
  // Shape, not key: the same tune a tone higher is still the same tune.
  const shape = (ns: readonly Note[]): string => ns.slice(1).map((n, i) => `${Math.round(n.midi - ns[i]!.midi)}`).join(" ");
  const pcs = (ns: readonly Note[]): string => [...new Set(ns.map((n) => ((Math.round(n.midi) % 12) + 12) % 12))].sort((a, b) => a - b).join(".");
  let sound = 0;
  let last = -9;
  let longest = 0;
  let run = 0;
  for (const n of notes) {
    if (n.at - last > 8) run = n.at;
    longest = Math.max(longest, n.at - run);
    sound += Math.min(1.4, Math.max(0, n.at - last));
    last = Math.max(last, n.at);
  }
  const hours = new Map<number, Note[]>();
  for (const n of notes) {
    const h = Math.floor(n.at / H);
    if (!hours.has(h)) hours.set(h, []);
    hours.get(h)!.push(n);
  }
  const rate = (rs: readonly Reply[]): number =>
    mean(rs.map((r) => new Set(by.get(r.stream)!.map((n) => Math.round(n.at * 25))).size / Math.max(3, r.until - r.from)));
  const touch = (rs: readonly Reply[]): number => mean(rs.flatMap((r) => by.get(r.stream)!.map((n) => n.vel)));
  const long = heard.filter((r) => r.until - r.from > 12);
  const figures = heard.flatMap((r) => {
    const t = tune(r);
    return t.slice(5).map((_, i) => shape(t.slice(i, i + 6)));
  });
  const bass = heard.flatMap((r) => {
    const t = by.get(r.stream)!.filter((n) => n.role === "bass");
    return t.slice(3).map((_, i) => t.slice(i, i + 4).map((n) => ((Math.round(n.midi) % 12) + 12) % 12).join(" "));
  });
  const during = AWAY.filter((a) => a[2]);
  const rude = notes.filter((n) => during.some(([a, b]) => n.at > a + 1 && n.at < b)).length;
  const near = notes.filter((n) => n.near > 0.6).length;
  const words = d.replies.reduce((a, r) => a + r.events.reduce((b, e) => b + (e.type === "stroke" ? e.words : 0), 0), 0);
  return {
    "replies in the day": d.replies.length,
    "replies heard": heard.length,
    "minutes writing": round(d.replies.reduce((a, r) => a + r.until - r.from, 0) / 60),
    "minutes of sound": round(sound / 60),
    "longest without 8 s rest, min": round(longest / 60),
    notes: notes.length,
    "words per note": round(words / Math.max(1, notes.length)),
    "notes over someone else": rude,
    "notes near you %": round(pct(near, notes.length)),
    "onsets/s, first ten": round(rate(long.slice(0, 10)), 2),
    "onsets/s, last ten": round(rate(long.slice(-10)), 2),
    "touch, first ten": round(touch(heard.slice(0, 10)), 2),
    "touch, last ten": round(touch(heard.slice(-10)), 2),
    "openings heard before %": round(again(heard.filter((r) => tune(r).length > 4).map((r) => shape(tune(r).slice(0, 5))))),
    "endings heard before %": round(again(heard.filter((r) => tune(r).length > 4).map((r) => shape(tune(r).slice(-5))))),
    "six-note figures again %": round(again(figures)),
    "bass lines again %": round(again(bass)),
    "last chords, different": new Set(heard.map((r) => pcs(by.get(r.stream)!.slice(-5)))).size,
    "most used pitch class %": round(
      Math.max(...Array.from({ length: 12 }, (_, pc) => pct(notes.filter((n) => ((Math.round(n.midi) % 12) + 12) % 12 === pc).length, notes.length))),
    ),
    "pitch classes used": new Set(notes.map((n) => ((Math.round(n.midi) % 12) + 12) % 12)).size,
    "busiest minute, onsets": (() => {
      let most = 0;
      for (let i = 0, j = 0; j < notes.length; j++) {
        while (notes[j]!.at - notes[i]!.at > 60) i++;
        most = Math.max(most, new Set(notes.slice(i, j + 1).map((n) => Math.round(n.at * 25))).size);
      }
      return most;
    })(),
    "most tired": round(Math.max(...said.map((s) => s.scene.tired)), 2),
    "tired at the end": round(said[said.length - 1]!.scene.tired, 2),
  };
}

/** Render the nth reply as it would have sounded, and weigh it. */
async function weigh(d: Direction, dayOf: Day, played: ReturnType<typeof perform>, which: readonly number[], housed: boolean): Promise<string[]> {
  const packs = await loadPacks(d.packs);
  const out: string[] = [];
  for (const n of which) {
    const r = dayOf.replies[n]!;
    const until = Math.min(r.until, r.from + 25);
    const gs = played.all.filter((g) => g.at >= r.from - 0.1 && g.at < until + 4);
    if (!gs.some((g) => g.type === "note")) {
      out.push("quiet");
      continue;
    }
    const i = played.said.findIndex((s) => s.event.at >= r.from);
    const volume = housed ? 10 ** ((played.quieted[i] ?? 0) / 20) : 1;
    const { l, r: right } = render(d.build(48000, packs, 1), gs, { rate: 48000, from: r.from - 0.2, seconds: until - r.from + 5, volume });
    const file = `.out/day-${d.id}-${n}.wav`;
    await Bun.write(file, wav(l, right, 48000));
    out.push(((await loudness(file))["loudness LUFS"] ?? NaN).toFixed(1));
  }
  return out;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = (f: string): boolean => args.includes(f);
  const seed = Number(args[args.indexOf("--seed") + 1]) || 1;
  const housed = !flag("--no-house");
  const names = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--seed");
  const chosen = names.length ? names.map(direction) : DIRECTIONS;
  const d = await day(seed);
  const rows: Record<string, (number | string)[]> = {};
  const which = [0, 0.2, 0.4, 0.6, 0.8, 0.98].map((k) => Math.floor(k * d.replies.length));
  for (const dir of chosen) {
    const t = performance.now();
    const played = perform(dir.compose(seed), d, housed);
    for (const [k, v] of Object.entries(measure(d, played))) (rows[k] ??= []).push(v);
    if (flag("--audio")) (rows[`LUFS of replies ${which.join(" ")}`] ??= []).push((await weigh(dir, d, played, which, housed)).join(" "));
    console.error(`${dir.id}: ${((performance.now() - t) / 1000).toFixed(1)}s`);
  }
  const wide = flag("--audio") ? 38 : 12;
  console.log("".padEnd(34) + chosen.map((x) => x.id.padStart(wide)).join(""));
  for (const [k, v] of Object.entries(rows)) console.log(k.padEnd(34) + v.map((x) => String(x).padStart(wide)).join(""));
}
