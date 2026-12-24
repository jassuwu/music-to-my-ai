import { AT_HAND, type ReplyEvent, type Scene } from "../core/types";
import { join } from "../music/gather";
import { House } from "../stage/house";
import { Stage } from "../stage/live";
import { sample } from "./sample";
import { soundOf } from "./sound";
import { isFor, isOurs, send, type Briefing, type FromPopup, type FromTab, type Settings, type ToPopup, type ToTab, type Trouble } from "./wire";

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
  /** Does it count towards the day? Not a private window. */
  keep: boolean;
}
const tabs = new Map<chrome.runtime.Port, Tab>();
/** Each open popup, and the tab it's open over. */
const popups = new Map<chrome.runtime.Port, number | undefined>();
let stage: Stage | null = null;
let settings: Settings | null = null;
/** Landed before the player was up. */
let early: { event: ReplyEvent; tab: Tab }[] = [];
/** May what's sounding be counted? Not if it's from a private window. */
let counting = true;
let unsaved = false;
/** An example is playing, because someone picked a voice. */
let sampling = false;
let samples = 0;
let trouble: Trouble = "";
let watchdog: ReturnType<typeof setTimeout> | undefined;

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
    for (const t of tabs.values()) if (inFront(t) === to) for (const s of t.streams) house.look(s, to, wall());
  };
  turn(true);
  clearTimeout(leaving);
  leaving = setTimeout(() => turn(false), MOMENT);
}

function hear(event: ReplyEvent, tab: Tab): void {
  if (!stage) return;
  const now = wall();
  const e = { ...event, at: stage.now() } as ReplyEvent;
  const admitted = house.admit(e, now, hour());
  if (e.type === "begin") house.look(e.stream, inFront(tab), now);
  if (admitted.length === 0) return;
  // A real one. That's what they want to hear.
  stopSample();
  counting = tab.keep;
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
    sampling = false;
    s.hush(0.1);
    report();
  }, STUCK);
}

function save(): void {
  unsaved = false;
  void send({ to: "background", t: "remember", tally: house.tally });
}

let free: ReturnType<typeof setTimeout> | undefined;
/** For the popup: is there a reason it's silent? */
function report(): void {
  const quiet = house.quiet(wall());
  for (const p of popups.keys()) {
    try {
      p.postMessage({ t: "now", quiet, trouble } satisfies ToPopup);
    } catch {
      popups.delete(p);
    }
  }
  // Nothing happens when the floor is free again, so somebody has to look.
  clearTimeout(free);
  const left = house.left(wall());
  if (quiet && popups.size > 0 && left < Infinity) free = setTimeout(report, left * 1000 + 20);
}

/** Someone picked a voice: a few seconds of it. Booked ahead, so no timer can trip it. */
async function example(sound: string): Promise<void> {
  const s = await ready;
  // There's a reply playing, so they'll hear it in that.
  if (house.voices > 0 || trouble === "broken") return;
  stopSample();
  await use(s, sound);
  trouble = "";
  counting = true;
  sampling = true;
  report();
  const stream = `sample-${++samples}`;
  const start = s.now() + 0.15;
  for (const e of sample()) s.hear({ ...e, stream, at: start + e.at } as ReplyEvent, { ...AT_HAND, hour: hour() });
  watch(s);
}

function stopSample(): void {
  if (!sampling) return;
  sampling = false;
  stage?.hush(0.3);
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
  house.wish({ volume: s.volume, muted: !s.on, over: s.over, skip: s.skip });
  if (!stage) return;
  stage.volume = house.level(wall());
  if (silenced) {
    sampling = false;
    stage.hush(0.3);
  }
  if (switched) void use(stage, soundOf(s));
  report();
}

chrome.runtime.onMessage.addListener((m: unknown) => {
  if (!isFor("player", m)) return;
  if (m.t === "settings") apply(m.settings);
  else if (m.t === "outside") {
    const started = m.audible && !house.others.on;
    outside = m.audible;
    if (house.outside(m.audible, wall()) || (started && sampling && !settings?.over)) {
      sampling = false;
      stage?.hush(0.5);
    }
    report();
  } else void example(m.sound);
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
  s.onIdle = () => {
    sampling = false;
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
