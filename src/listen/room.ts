import type { Agent, Doing } from "./feed";

/**
 * Who's in the room, as a sentence. Pure, like the house: the page asks, and
 * writes down what it says. Everybody is in exactly one line of it, however
 * many there are.
 */

/** This many talking is company. Each one more and everybody moves back a little. */
const COMPANY = 3;

/**
 * How near someone is, 0 the next room to 1 in front of you. The directions
 * play further off as softer and fewer notes, so a crowd thins itself.
 */
export function near(a: Pick<Agent, "id" | "of">, picked: string | null, talking = 1): number {
  if (picked === null) return a.of ? 0.2 : Math.max(0.4, 0.75 - 0.06 * Math.max(0, talking - COMPANY));
  if (a.id === picked) return 1;
  if (a.of === picked) return 0.5;
  return a.of ? 0.08 : 0.35;
}

export interface Seen extends Agent {
  /** When it was last heard from, seconds. */
  readonly spoke: number;
}

/** What a line is about, from the back of the room to the front. */
export type Kind = "done" | "stopped" | "busy" | "helper" | "yours" | "over" | "nobody" | "lost";

export interface Line {
  /** The same line next time, whatever it says by then. */
  readonly key: string;
  /** Who you'd be sitting next to if you clicked it. */
  readonly id: string | null;
  /** Everyone it speaks for. */
  readonly who: readonly string[];
  readonly kind: Kind;
  readonly words: string;
  /** The longest it gets while it's at it, so it can change its mind without changing its size. */
  readonly longest: string;
}

export const DOING: Record<Doing, string> = {
  working: "working", thinking: "thinking", talking: "talking", code: "writing code", tool: "running something", yours: "waiting for you", done: "done", stopped: "stopped halfway",
};
/** Finished, it keeps its own line this long. Then it's one of the finished ones. */
const FRESH = 12;
/** Leave a line up this long after its last word before giving its place away. */
const LINGER = 40;
/** At the same thing for this long, and it's "still". */
const STILL = 3 * 60;

const number = (a: Seen): number => Number(a.id.slice(1));
const resting = (a: Seen): boolean => a.doing === "done" || a.doing === "stopped";

export function ago(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 1) return "just now";
  if (m === 1) return "a minute ago";
  if (m < 55) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  return h <= 1 ? "an hour ago" : `${h} hours ago`;
}

const names = (all: readonly Seen[]): string => (all.length === 1 ? all[0]!.name : `${all.slice(0, -1).map((a) => a.name).join(", ")} and ${all[all.length - 1]!.name}`);
const are = (n: number): string => (n === 1 ? "is" : "are");

/** How hard to fold: 0 everyone has a line, 1 the finished share one, 2 helpers go with whoever they help. */
export type Fold = 0 | 1 | 2;

/**
 * `most` is how many lines there's room for. Past that, whoever has been quiet
 * longest shares one that counts them.
 */
export function sentence(all: readonly Seen[], now: number, picked: string | null, fold: Fold = 0, most = Infinity, up: ReadonlySet<string> = new Set()): Line[] {
  const tops = all.filter((a) => a.of === null).sort((a, b) => number(a) - number(b));
  // A helper that's finished has handed it over and left.
  const helpers = all.filter((a) => a.of !== null && !resting(a)).sort((a, b) => number(a) - number(b));
  if (tops.length === 0 && helpers.length === 0) return [{ key: "room", id: null, who: [], kind: "nobody", words: "nobody yet. i'm listening.", longest: "" }];

  const yours = tops.filter((a) => a.doing === "yours");
  const busy = tops.filter((a) => !resting(a) && a.doing !== "yours");
  const stopped = tops.filter((a) => a.doing === "stopped");
  const done = tops.filter((a) => a.doing === "done");
  const quiet = yours.length + busy.length + helpers.length === 0;
  const own = (a: Seen, kind: Kind, words: string, longest = words): Line => ({ key: a.id, id: a.id, who: [a.id], kind, words, longest });
  const ids = (some: readonly Seen[]): string[] => some.map((a) => a.id);

  const back: Line[] = [];
  const front: Line[] = [];
  const fresh = fold === 0 && !quiet ? done.filter((a) => now - a.spoke < FRESH) : [];
  const old = done.filter((a) => !fresh.includes(a));
  if (quiet && done.length > 0) {
    const last = ago(now - Math.max(...done.map((a) => a.spoke)));
    const all_ = stopped.length > 0 ? (done.length === 1 ? `${done[0]!.name} is done` : "the rest are done") : done.length === 1 ? `${done[0]!.name} is done` : done.length === 2 ? "both are done" : `all ${done.length} are done`;
    front.push({ key: "room", id: null, who: ids(done), kind: "over", words: `${all_}, ${last}`, longest: "" });
  } else if (old.length === 1) back.push(own(old[0]!, "done", `${old[0]!.name} is done`));
  else if (old.length > 1) back.push({ key: "done", id: null, who: ids(old), kind: "done", words: `${old.length < 5 ? names(old) : old.length} are done`, longest: "" });
  for (const a of fresh) back.push(own(a, "done", `${a.name} is done`));

  const since = (a: Seen): string => (quiet ? `, ${ago(now - a.spoke)}` : "");
  if (fold > 0 && stopped.length > 2) back.push({ key: "stopped", id: null, who: ids(stopped), kind: "stopped", words: `${stopped.length < 5 ? names(stopped) : stopped.length} stopped halfway`, longest: "" });
  else for (const a of stopped) back.push(own(a, "stopped", `${a.name} stopped halfway${since(a)}`));

  const does = (a: Seen, who: string, many = false): [string, string] => {
    const be = many ? "are" : "is";
    return [`${who} ${be} ${now - a.spoke > STILL ? "still " : ""}${DOING[a.doing]}`, `${who} ${be} ${now - a.spoke > STILL ? "still " : ""}${DOING.tool}`];
  };
  /** One of them and whoever's helping, as the lines they come to. */
  const group = (a: Seen): Line[] => {
    const mine = helpers.filter((h) => h.of === a.id);
    const at = !resting(a) && a.doing !== "yours";
    if (fold < 2 || mine.length === 0 || mine.some((h) => h.id === picked)) return [...(at ? [own(a, "busy", ...does(a, a.name))] : []), ...mine.map((h) => own(h, "helper", ...does(h, h.name)))];
    const n = mine.length;
    if (at) return [{ ...own(a, "busy", ...does(a, `${a.name} and ${n === 1 ? "its helper" : `${n} helpers`}`, true)), who: [a.id, ...ids(mine)] }];
    return [{ key: `${a.id}+`, id: null, who: ids(mine), kind: "helper", words: `${a.name}'s ${n === 1 ? "helper is" : `${n} helpers are`} still at it`, longest: "" }];
  };
  let middle = tops.flatMap(group);
  // Whose it was has gone. Shouldn't happen, but nobody gets lost over it.
  middle.push(...helpers.filter((h) => !tops.some((a) => a.id === h.of)).map((h) => own(h, "helper", ...does(h, h.name))));

  let mine = yours.map((a) => own(a, "yours", `${a.name} is waiting for you`));
  const room = Math.max(1, most - back.length - front.length);
  if (mine.length > Math.max(1, room - (middle.length > 0 ? 1 : 0))) {
    const keep = Math.max(0, room - (middle.length > 0 ? 2 : 1));
    const rest = mine.slice(keep);
    mine = [...mine.slice(0, keep), { key: "yours", id: null, who: rest.flatMap((l) => l.who), kind: "yours", words: keep === 0 ? `${rest.length} are waiting for you` : `${rest.length} more ${are(rest.length)} waiting for you`, longest: "" }];
  }
  const left = Math.max(1, room - mine.length);
  if (middle.length > left) {
    const when = new Map(all.map((a) => [a.id, a.spoke]));
    const rank = (l: Line): number => {
      const spoke = Math.max(...l.who.map((id) => when.get(id) ?? 0));
      if (l.who.includes(picked ?? "")) return 1e12;
      return spoke + (up.has(l.key) && now - spoke < LINGER ? 1e6 : 0);
    };
    const keep = new Set([...middle].sort((a, b) => rank(b) - rank(a)).slice(0, left - 1));
    const rest = middle.filter((l) => !keep.has(l)).flatMap((l) => l.who);
    middle = middle.filter((l) => keep.has(l));
    middle.push({ key: "rest", id: null, who: rest, kind: "busy", words: keep.size === 0 ? `${rest.length} are working` : `and ${rest.length} more ${are(rest.length)} working`, longest: "" });
  }
  return [...back, ...middle, ...mine, ...front];
}

/** What there is to say out loud about it, for the tab and for whoever can't see the glass. */
export function headline(all: readonly Seen[]): string {
  const yours = all.filter((a) => a.doing === "yours").sort((a, b) => number(a) - number(b));
  if (yours.length === 1) return `${yours[0]!.name} is waiting for you`;
  if (yours.length > 1) return `${yours.length} are waiting for you`;
  return "";
}
