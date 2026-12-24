/**
 * Made-up working days for manners.ts, half nine to half six: what other tabs
 * did, second by second, as Chrome would report it, and replies arriving all
 * the while. Then how often the floor was free when it shouldn't have been, and
 * how often it wasn't when it should.
 *
 *   nice bun test/third/day.ts      the tables
 */
import { rng, type Rng } from "../../src/music/rng";
import { left, noise, QUIET, type Noise } from "../../src/stage/manners";

type Span = readonly [from: number, to: number];
/** Chrome goes on calling a tab audible for this long after it has stopped. */
const TAIL = 2;
const H = 3600;
const START = 9.5 * H;
const END = 18.5 * H;

export interface Day {
  /** What came out of other tabs. */
  readonly sound: readonly Span[];
  /** While these last you're with someone. Nothing should play. */
  readonly calls: readonly Span[];
  /** A video, songs, a feed: something you're listening to. Silence is right here too. */
  readonly busy: readonly Span[];
  readonly replies: readonly Span[];
}
/** You mostly talk; you talk and they hardly say a word; you mostly listen; you present and they're all on mute. */
export type Kind = "talk" | "terse" | "listen" | "present";
export interface Parts {
  readonly pings?: "bunched" | "lively" | "single" | "none";
  readonly calls?: readonly Kind[];
  readonly videos?: number;
  readonly feeds?: number;
  readonly music?: boolean;
  readonly chimes?: boolean;
}

const wait = (r: Rng, mean: number): number => -Math.log(1 - r() * 0.9999) * mean;
const between = (r: Rng, a: number, b: number): number => a + r() * (b - a);

/** Somebody else's half of a call. Yours is silent: it's your microphone. */
function call(r: Rng, from: number, to: number, kind: Kind): Span[] {
  const out: Span[] = [[from, from + 1]]; // the chime when you join
  // Hello, how are you, can you see my screen.
  let t = from + between(r, 3, 10);
  for (let i = 0; i < 6; i++) {
    const d = between(r, 0.6, 5);
    out.push([t, t + d]);
    t += d + between(r, 1, 8);
  }
  while (t < to) {
    // You.
    const mine = kind === "listen" ? between(r, 2, 20) : kind === "present" ? between(r, 240, 900) : Math.min(300, 20 + wait(r, kind === "talk" ? 50 : 80));
    // "mm-hm." "right." When you're presenting they're all on mute.
    const nod = kind === "terse" ? 60 : 25;
    if (kind !== "present") for (let u = t + wait(r, nod); u < t + mine; u += wait(r, nod)) out.push([u, u + between(r, 0.3, 1.2)]);
    t += mine;
    // Them. People breathe, but not for two seconds.
    const theirs = kind === "listen" ? between(r, 15, 120) : kind === "terse" ? between(r, 0.4, 5) : between(r, 1, 15);
    out.push([t, Math.min(to, t + theirs)]);
    t += theirs + between(r, 0.2, 1.5);
  }
  return out.filter(([a]) => a < to).map(([a, b]) => [a, Math.min(b, to)]);
}

export function day(seed: number, parts: Parts): Day {
  const r = rng(seed * 7919 + 5);
  const sound: Span[] = [];
  const calls: Span[] = [];
  const busy: Span[] = [];
  if (parts.pings === "bunched" || parts.pings === "lively") {
    // A group chat: half a dozen messages in half a minute, then nothing for a while. Less of a while when it's lively.
    const lull = parts.pings === "lively" ? 150 : 900;
    for (let t = START + wait(r, 600); t < END; t += 60 + wait(r, lull)) {
      let u = t;
      for (let i = 0, n = 2 + Math.floor(r() * 9); i < n; i++, u += 0.8 + wait(r, 5)) sound.push([u, u + between(r, 0.3, 1.1)]);
      t = u;
    }
  } else if (parts.pings === "single") for (let t = START + wait(r, 300); t < END; t += 5 + wait(r, 300)) sound.push([t, t + between(r, 0.3, 1.1)]);
  (parts.calls ?? []).forEach((kind, i) => {
    const from = [10.5 * H, 15 * H, 12 * H][i % 3]! + between(r, 0, 600);
    const to = from + 45 * 60;
    if (parts.chimes) sound.push([from - 600, from - 597.5]);
    calls.push([from, to]);
    sound.push(...call(r, from, to, kind));
  });
  const free = (a: number, b: number): boolean => ![...calls, ...busy].some(([x, y]) => a < y + 60 && b > x - 60);
  const put = (n: number, long: () => number, fill: (a: number, b: number) => void): void => {
    for (let i = 0, tries = 0; i < n && tries < 200; tries++) {
      const a = between(r, START, END - 900);
      const b = a + long();
      if (!free(a, b)) continue;
      busy.push([a, b]);
      fill(a, b);
      i++;
    }
  };
  put(parts.videos ?? 0, () => between(r, 40, 420), (a, b) => void sound.push([a, b]));
  // Each one plays as it scrolls into view, with a gap while the thumb moves.
  put(parts.feeds ?? 0, () => between(r, 240, 600), (a, b) => {
    for (let t = a; t < b; ) {
      const d = between(r, 3, 25);
      sound.push([t, Math.min(b, t + d)]);
      t += d + between(r, 1, 12);
    }
  });
  if (parts.music) {
    const [a, b] = [13.5 * H, 14.9 * H];
    busy.push([a, b]);
    for (let t = a; t < b; ) {
      const d = between(r, 150, 280);
      sound.push([t, Math.min(b, t + d)]);
      t += d + between(r, 0.3, 4);
    }
  }
  const replies: Span[] = [];
  for (let t = START + wait(r, 60); t < END; t += wait(r, 100)) {
    const d = Math.min(120, 5 + wait(r, 25));
    replies.push([t, t + d]);
    t += d;
  }
  return { sound, calls, busy, replies };
}

/** What Chrome would say, and when: true and false in turn. */
export function reported(sound: readonly Span[]): { at: number; on: boolean }[] {
  const out: { at: number; on: boolean }[] = [];
  let until = -1;
  for (const [a, b] of [...sound].sort((x, y) => x[0] - y[0])) {
    if (a > until) {
      if (until >= 0) out.push({ at: until, on: false });
      out.push({ at: a, on: true });
    }
    until = Math.max(until, b + TAIL);
  }
  if (until >= 0) out.push({ at: until, on: false });
  return out;
}

export interface Rules {
  readonly noise: (n: Noise, on: boolean, now: number) => Noise;
  readonly left: (n: Noise, now: number) => number;
}
export const NOW: Rules = { noise, left };

/** When nobody else had the floor. */
export function open(d: Day, rules: Rules): Span[] {
  const out: Span[] = [];
  let n = QUIET;
  let from = START;
  for (const { at, on } of reported(d.sound)) {
    if (on && at > from) out.push([from, at]);
    n = rules.noise(n, on, at);
    from = on ? Infinity : at + rules.left(n, at);
  }
  if (from < END) out.push([from, END]);
  return out;
}

const shared = (a: readonly Span[], b: readonly Span[]): number => {
  let s = 0;
  for (const [x, y] of a) for (const [p, q] of b) s += Math.max(0, Math.min(y, q) - Math.max(x, p));
  return s;
};

export interface Score {
  /** Minutes of a call with the floor free, so any reply would be heard. */
  readonly exposed: number;
  /** Minutes of music there really was over a call. */
  readonly over: number;
  /** Replies that came when nobody was using their ears, and how many weren't heard at all. */
  readonly fair: number;
  readonly missed: number;
  /** The longest it went without being able to play, with no call and nothing on, minutes. */
  readonly drought: number;
}
/** The average day, and the worst drought of any. */
export interface Average extends Score {
  readonly worst: number;
}
export function judge(d: Day, rules: Rules = NOW): Score {
  const free = open(d, rules);
  const taken = [...d.calls, ...d.busy];
  const fair = d.replies.filter((x) => shared([x], taken) === 0);
  // The gaps between the times it could play, less whatever was really on.
  let drought = 0;
  let last = START;
  for (const [a, b] of [...free, [END, END] as const]) {
    drought = Math.max(drought, a - last - shared([[last, a]], taken));
    last = b;
  }
  return {
    exposed: shared(free, d.calls) / 60,
    over: shared(d.replies.flatMap((x) => free.map(([a, b]): Span => [Math.max(a, x[0]), Math.min(b, x[1])]).filter(([a, b]) => b > a)), d.calls) / 60,
    fair: fair.length,
    missed: fair.filter((x) => shared([x], free) < 1).length,
    drought: drought / 60,
  };
}

/** The same rules with the numbers let out, and a few small changes that can be switched on. */
export interface Numbers {
  readonly PING: number; readonly BLIP: number; readonly EACH: number; readonly TALK: number; readonly FADES: number; readonly WAIT: number; readonly LONGEST: number; readonly OVER: number;
  /** How much talk there must have been lately before coming back makes the next wait longer. It's TALK now. */
  readonly DOUBLE: number;
  /** The most `lately` can be. */
  readonly CAP: number;
  /** A new conversation is counted from the last talk, not the last ping. */
  readonly fresh: boolean;
  /** A ping only starts the wait again if there has been talk this lately, seconds. Otherwise what was owed is still owed, and no more. */
  readonly nods: number;
}
export const AS_IS: Numbers = { PING: 4, BLIP: 3.6, EACH: 15, TALK: 10, FADES: 300, WAIT: 90, LONGEST: 600, OVER: 1800, DOUBLE: 10, CAP: Infinity, fresh: false, nods: Infinity };
export function rules(over: Partial<Numbers> = {}): Rules {
  const k = { ...AS_IS, ...over };
  /** When there was last something longer than a ping. */
  type N = Noise & { talked?: number; held?: number };
  const hold = (n: Noise): number => Math.max(k.PING, n.lately > k.TALK ? n.wait : Math.min(n.wait, n.lately * k.EACH));
  const rest = (n: N, now: number): number => {
    if (n.on) return Infinity;
    const ago = now - n.at;
    if (ago < -k.PING) return 0;
    // A ping long after anyone talked is only a ping. What was owed before it still is.
    if (n.held !== undefined) return Math.max(0, k.PING - ago, n.held - now);
    return Math.max(0, hold(n) - ago);
  };
  return {
    left: rest,
    noise(n: N, on, now) {
      if (n.on === on) return n;
      const since = Math.max(0, now - n.at);
      const talked = n.talked ?? -1e9;
      if (on) {
        const back = since - hold(n);
        const long = k.fresh ? now - talked : since;
        const owed = now + rest(n, now);
        return { on, at: now, lately: n.lately * Math.exp(-since / k.FADES), wait: long > k.OVER ? k.WAIT : n.wait, early: back > 0 && back < k.FADES, talked, held: owed } as N;
      }
      if (since <= k.BLIP) return { ...n, on, at: now, held: now - talked > k.nods ? n.held : undefined } as N;
      const wait = n.early && n.lately > k.DOUBLE ? Math.min(k.LONGEST, n.wait * 2) : n.wait;
      return { ...n, on, at: now, lately: Math.min(k.CAP, n.lately + Math.min(k.FADES, since)), wait, talked: now, held: undefined } as N;
    },
  };
}

export const DAYS: Record<string, Parts> = {
  "nothing but single pings": { pings: "single" },
  "a group chat, in bunches": { pings: "bunched" },
  "a lively one": { pings: "lively" },
  "a call you mostly talk in": { calls: ["talk"], chimes: true },
  "... and they hardly say a word": { calls: ["terse"], chimes: true },
  "a call you mostly listen in": { calls: ["listen"], chimes: true },
  "you present, they're on mute": { calls: ["present"], chimes: true },
  "four videos": { videos: 4 },
  "two goes at a feed": { feeds: 2 },
  "songs from 13:30 to 14:54": { music: true },
  "all of it": { pings: "bunched", calls: ["talk", "listen"], chimes: true, videos: 3, feeds: 1, music: true },
};
export function average(parts: Parts, r: Rules, days = 60): Average {
  const all = Array.from({ length: days }, (_, i) => judge(day(i + 1, parts), r));
  const mean = (f: (s: Score) => number): number => all.reduce((n, s) => n + f(s), 0) / days;
  return { exposed: mean((s) => s.exposed), over: mean((s) => s.over), fair: mean((s) => s.fair), missed: mean((s) => s.missed), drought: mean((s) => s.drought), worst: Math.max(...all.map((s) => s.drought)) };
}

if (import.meta.main) {
  const table = (name: string, r: Rules): void => {
    console.log(`\n${name}\n${"".padEnd(30)} free in a call   music over it   replies missed   longest silence, and the worst day's`);
    for (const [what, parts] of Object.entries(DAYS)) {
      const s = average(parts, r);
      console.log(`${what.padEnd(30)} ${s.exposed.toFixed(1).padStart(8)} min ${s.over.toFixed(1).padStart(12)} min ${`${s.missed.toFixed(1)} of ${s.fair.toFixed(0)}`.padStart(15)} ${s.drought.toFixed(0).padStart(12)} min ${s.worst.toFixed(0).padStart(6)} min`);
    }
  };
  table("as it is", NOW);
}
