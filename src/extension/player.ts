import type { Place, ReplyEvent, Scene } from "../core/types";
import { join } from "../music/gather";
import { House } from "../stage/house";
import { Stage } from "../stage/live";
import { sample } from "./sample";
import { soundOf } from "./sound";
import { isFor, isOurs, send, type Briefing, type FromPopup, type FromTab, type Kept, type Settings, type ToPopup, type ToTab, type Trouble } from "./wire";

/**
 * The hidden page that makes the sound. One for every tab, so three replies
 * are one piece of music. Chrome closes it after half a minute of quiet; it
 * hands its memory to the background before that and gets it back next time.
 */
const wall = (): number => Date.now() / 1000;
const hour = (): number => {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
};

const house = new House();
/** A chat tab, on the other end of a port. */
interface Tab {
  readonly id: number | undefined;
  readonly streams: Set<string>;
  /** It has the keyboard. */
  front: boolean;
  /** May it be remembered? Not a private window. */
  keep: boolean;
}
const tabs = new Map<chrome.runtime.Port, Tab>();
/** Each open popup, and the tab it's open over. */
const popups = new Map<chrome.runtime.Port, number | undefined>();
const talking = new Map<string, { from: string; place: Place }>();
/** Replies being remembered, and the last one that finished. */
const takes = new Map<string, ReplyEvent[]>();
let kept: Kept | null = null;
let stage: Stage | null = null;
let settings: Settings | null = null;
/** Landed before the player was up. */
let early: { event: ReplyEvent; tab: Tab }[] = [];
/** May what's sounding be counted? Not if it's from a private window. */
let counting = true;
let unsaved = false;
let replaying = false;
let replays = 0;
let trouble: Trouble = "";
let watchdog: ReturnType<typeof setTimeout> | undefined;

/** Three quarters of an hour of reply. Nobody keeps longer than that. */
const TAKE = 4000;
/** Asked for sound and the clock hasn't moved for this long: it's not coming. */
const STUCK = 1500;
/** Opening the popup takes the keyboard away from the page, a moment before the popup is here to say so. */
const MOMENT = 3000;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "popup") {
    if (!isOurs(port.sender)) return port.disconnect();
    popups.set(port, undefined);
    port.onMessage.addListener((m: FromPopup) => {
      popups.set(port, m.tab);
      look();
    });
    port.onDisconnect.addListener(() => {
      popups.delete(port);
      look();
    });
    const now = [...takes.values()].pop() ?? kept?.events;
    if (now) port.postMessage({ t: "sofar", events: now } satisfies ToPopup);
    if (kept) port.postMessage({ t: "kept", kept } satisfies ToPopup);
    report();
    return;
  }
  const tab: Tab = { id: port.sender?.tab?.id, streams: new Set(), front: false, keep: false };
  tabs.set(port, tab);
  port.onMessage.addListener((m: FromTab) => {
    if (m.t === "look") {
      tab.front = m.front;
      return look();
    }
    tab.keep = m.keep;
    if (m.t === "sofar") {
      tab.front = m.front;
      return catchUp(m, tab);
    }
    if (m.event.type === "begin") {
      tab.front = m.front;
      tab.streams.add(m.event.stream);
    }
    if (m.event.type === "end") tab.streams.delete(m.event.stream);
    land(m.event, tab);
  });
  port.onDisconnect.addListener(() => {
    tabs.delete(port);
    // The tab closed mid-sentence. So does the music.
    for (const stream of tab.streams) land({ type: "end", stream, at: 0, how: "lost", asked: false }, tab);
  });
});

const land = (event: ReplyEvent, tab: Tab): void => {
  if (stage) hear(event, tab);
  else early.push({ event, tab });
};

/** The popup isn't somewhere else: the page under it is still what you're looking at. */
const inFront = (t: Tab): boolean => t.front || (t.id !== undefined && [...popups.values()].includes(t.id));

/** Coming back is at once. Leaving waits a moment, in case it was only to open the popup. */
let leaving: ReturnType<typeof setTimeout> | undefined;
function look(): void {
  const turn = (to: boolean): void => {
    const before = house.seen;
    for (const t of tabs.values()) if (inFront(t) === to) for (const s of t.streams) house.look(s, to, wall());
    if (house.seen !== before) report();
  };
  turn(true);
  clearTimeout(leaving);
  leaving = setTimeout(() => turn(false), MOMENT);
}

/** A reply this player slept through the start of. Nothing here is played. */
function catchUp({ events, now }: Extract<FromTab, { t: "sofar" }>, tab: Tab): void {
  const [begin] = events;
  if (begin?.type !== "begin") return;
  tab.streams.add(begin.stream);
  const at = wall();
  if (tab.keep) takes.set(begin.stream, events.map((e) => ({ ...e, at: at - (now - e.at) })));
  const last = events[events.length - 1]!;
  talking.set(begin.stream, { from: begin.from, place: last.type === "stroke" ? last.place : "prose" });
  house.admit({ ...begin, at: 0 }, at, hour());
  house.look(begin.stream, inFront(tab), at);
  tellPopups({ t: "sofar", events });
  report();
}

function hear(event: ReplyEvent, tab: Tab): void {
  if (!stage) return;
  if (replaying) stopReplay();
  const at = stage.now();
  const now = wall();
  const e = { ...event, at } as ReplyEvent;
  if (tab.keep || event.type !== "begin") remember({ ...event, at: now } as ReplyEvent);
  if (e.type === "begin") talking.set(e.stream, { from: e.from, place: "prose" });
  else if (e.type === "end") talking.delete(e.stream);
  else {
    const t = talking.get(e.stream);
    if (t && t.place !== e.place) {
      t.place = e.place;
      report();
    }
  }
  if (e.type === "stroke") tellPopups({ t: "stroke", stroke: e, now: at });
  if (e.type === "begin") tellPopups({ t: "begin" });
  const admitted = house.admit(e, now, hour());
  if (e.type === "begin") house.look(e.stream, inFront(tab), now);
  if (e.type !== "stroke") report();
  if (admitted.length > 0) counting = tab.keep;
  for (const { event: ev, scene } of admitted) play(stage, ev, scene);
}

/** Give it to the band, unless the band is stuck outside. */
function play(s: Stage, e: ReplyEvent, scene: Scene): void {
  if (trouble === "broken") return;
  if (trouble === "blocked") {
    // Queueing it all up would play it all at once, later. Keep knocking instead.
    void s.ctx.resume();
    return;
  }
  s.hear(e, scene);
  watch(s);
}

/** Asked for sound. Does the clock move? */
function watch(s: Stage): void {
  const then = s.now();
  watchdog ??= setTimeout(() => {
    watchdog = undefined;
    if (s.now() > then) return;
    trouble = "blocked";
    replaying = false;
    s.hush(0.1);
    report();
  }, STUCK);
}

function remember(e: ReplyEvent): void {
  if (e.type === "begin") takes.set(e.stream, [e]);
  else {
    const take = takes.get(e.stream);
    if (!take) return;
    // However long it was, it ended.
    if (take.length < TAKE || e.type === "end") take.push(e);
    if (e.type === "end") {
      takes.delete(e.stream);
      const first = take[0]!;
      // A reply with nothing in it isn't worth keeping.
      if (first.type === "begin" && take.length > 6 && !settings?.skip.includes(first.from)) {
        kept = { from: first.from, events: brisk(take) };
        tellPopups({ t: "kept", kept });
        save();
      }
    }
  }
}

/** From nought, with the long waits cut short. Those were the model's, and nobody needs them twice. */
function brisk(take: readonly ReplyEvent[]): ReplyEvent[] {
  let at = 0;
  return take.map((e, i) => ({ ...e, at: (at += i === 0 ? 0 : Math.min(1.2, Math.max(0, e.at - take[i - 1]!.at))) }));
}

function save(): void {
  unsaved = false;
  void send({ to: "background", t: "remember", tally: house.tally, kept });
}

let free: ReturnType<typeof setTimeout> | undefined;
function report(): void {
  const quiet = house.quiet(wall());
  tellPopups({ t: "now", playing: [...talking.values()], quiet, seen: house.seen, again: replaying, trouble });
  // Nothing happens when the floor is free again, so somebody has to look.
  clearTimeout(free);
  const left = house.left(wall());
  if (quiet && popups.size > 0 && left < Infinity) free = setTimeout(report, left * 1000 + 20);
}

function tellPopups(m: ToPopup): void {
  for (const p of popups.keys()) {
    try {
      p.postMessage(m);
    } catch {
      popups.delete(p);
    }
  }
}

/** Play the last reply again, because someone asked to, or a made-up one if there isn't a last. Booked ahead, so no timer can trip it. */
async function again(sound: string): Promise<void> {
  const s = await ready;
  if (talking.size > 0 || trouble === "broken") return;
  stopReplay();
  await use(s, sound);
  trouble = "";
  counting = true;
  replaying = true;
  report();
  tellPopups({ t: "begin" });
  const stream = `again-${++replays}`;
  const scene = { near: 1, tired: 0, voices: 1, seat: 0, hour: hour() };
  const start = s.now() + 0.15;
  for (const e of kept?.events ?? brisk(sample())) {
    const at = start + e.at;
    s.hear({ ...e, stream, at } as ReplyEvent, scene);
    if (e.type === "stroke") tellPopups({ t: "stroke", stroke: { ...e, at }, now: s.now() });
  }
  watch(s);
}

function stopReplay(): void {
  if (!replaying) return;
  replaying = false;
  stage?.hush(0.3);
  report();
}

/** The popup's choice arrives twice, as a setting and as "play it". Sit down once. */
let using = "";
async function use(s: Stage, sound: string): Promise<void> {
  if (sound === using) return;
  using = sound;
  await s.use(sound);
}

function apply(s: Settings): void {
  const switched = settings !== null && settings.sound !== s.sound;
  const silenced = settings?.on !== false && !s.on;
  settings = s;
  house.wish({ volume: s.volume, muted: !s.on, away: s.away, over: s.over, skip: s.skip });
  if (kept && s.skip.includes(kept.from)) kept = null;
  if (!stage) return;
  stage.volume = house.level(wall());
  if (silenced) stage.hush(0.3);
  if (switched) void use(stage, soundOf(s));
  report();
}

chrome.runtime.onMessage.addListener((m: unknown) => {
  if (!isFor("player", m)) return;
  if (m.t === "settings") apply(m.settings);
  else if (m.t === "outside") {
    const started = m.audible && !house.others.on;
    outside = m.audible;
    if (house.outside(m.audible, wall()) || (started && replaying && !settings?.over)) {
      stopReplay();
      stage?.hush(0.5);
    }
    report();
  } else if (m.t === "hush") {
    stopReplay();
    stage?.hush(0.3);
  } else void again(m.sound);
});

/** The last we heard of other tabs, first hand. */
let outside: boolean | null = null;

async function open(): Promise<Stage> {
  const opening = Stage.open({
    worklet: chrome.runtime.getURL("worklet.js"),
    url: (path) => chrome.runtime.getURL(path),
    seed: Math.floor(Math.random() * 2 ** 31),
  });
  const brief = await send<Briefing>({ to: "background", t: "hello" });
  const s = await opening;
  if (brief) {
    // Not if it's been changed since.
    if (!settings) apply(brief.settings);
    if (brief.tally) house.restore(brief.tally);
    kept = brief.kept;
    house.others = brief.others;
    // Something started while that was on its way.
    if (outside !== null) house.outside(outside, wall());
  }
  s.volume = house.level(wall());
  s.onTrouble = (what) => {
    console.warn("[music to my ai]", what);
    trouble = "broken";
    report();
  };
  await use(s, soundOf(settings));
  s.onGestures((list) => {
    if (popups.size > 0) tellPopups({ t: "gestures", list, now: s.now() });
  });
  s.onIdle = () => {
    if (replaying) {
      replaying = false;
      report();
    }
    if (unsaved) save();
  };
  s.onLevel = beat;
  stage = s;
  // Whatever landed while the lid was opening, as one breath.
  const late = early;
  early = [];
  let held: (typeof late)[number] | null = null;
  for (const m of late) {
    if (held && m.event.type === "stroke" && held.event.type === "stroke" && held.event.stream === m.event.stream) {
      held = { ...m, event: join(held.event, m.event) };
      continue;
    }
    if (held) hear(held.event, held.tab);
    held = m;
  }
  if (held) hear(held.event, held.tab);
  report();
  return s;
}

/** About sixteen times a second while there's a clock. The audio thread's, so it's never late. */
let beats = 0;
function beat(rms: number): void {
  const now = wall();
  if (trouble === "blocked") {
    trouble = "";
    report();
  }
  if (rms > 0.0004 && counting) {
    house.sounded(1 / 16, now);
    unsaved = true;
  }
  if (++beats % 4 !== 0) return;
  for (const [port, { streams }] of tabs) {
    if (streams.size === 0) continue;
    try {
      port.postMessage({ t: "nudge" } satisfies ToTab);
    } catch {
      // Closing. Its goodbye is on the way.
    }
  }
  if (beats % 16 === 0 && stage) stage.volume = house.level(now);
}

const ready = open();
ready.catch((error) => {
  console.error("[music to my ai]", error);
  trouble = "broken";
  early = [];
  report();
});
