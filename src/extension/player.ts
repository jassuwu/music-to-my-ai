import { CHOICES } from "../directions";
import type { Place, ReplyEvent } from "../core/types";
import { join } from "../music/gather";
import { House } from "../stage/house";
import { Stage } from "../stage/live";
import { isFor, send, type Briefing, type FromTab, type Kept, type Settings, type ToPopup, type ToTab } from "./wire";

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
const tabs = new Map<chrome.runtime.Port, Set<string>>();
const popups = new Set<chrome.runtime.Port>();
const talking = new Map<string, { from: string; place: Place }>();
/** Replies being remembered, and the last one that finished. */
const takes = new Map<string, ReplyEvent[]>();
let kept: Kept | null = null;
let stage: Stage | null = null;
let settings: Settings | null = null;
/** Landed before the player was up. */
let early: Heard[] = [];
let replaying = false;
let replays = 0;

type Heard = Extract<FromTab, { t: "event" }>;

/** Three quarters of an hour of reply. Nobody keeps longer than that. */
const TAKE = 4000;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "popup") {
    popups.add(port);
    port.onDisconnect.addListener(() => popups.delete(port));
    const now = [...takes.values()].pop() ?? kept?.events;
    if (now) port.postMessage({ t: "sofar", events: now } satisfies ToPopup);
    report();
    return;
  }
  const streams = new Set<string>();
  tabs.set(port, streams);
  port.onMessage.addListener((m: FromTab) => {
    if (m.t === "look") for (const s of streams) house.look(s, m.front || popups.size > 0, wall());
    else {
      if (m.event.type === "begin") streams.add(m.event.stream);
      if (m.event.type === "end") streams.delete(m.event.stream);
      if (stage) hear(m);
      else early.push(m);
    }
  });
  port.onDisconnect.addListener(() => {
    tabs.delete(port);
    // The tab closed mid-sentence. So does the music.
    for (const stream of streams) hear({ t: "event", event: { type: "end", stream, at: 0, how: "lost", asked: false }, front: false });
  });
});

function hear({ event, front }: Heard): void {
  if (!stage) return;
  if (replaying) stopReplay();
  const at = stage.now();
  const now = wall();
  const e = { ...event, at } as ReplyEvent;
  remember({ ...event, at: now } as ReplyEvent);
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
  else report();
  if (e.type === "begin") tellPopups({ t: "begin" });
  const admitted = house.admit(e, now, hour());
  if (e.type === "begin") house.look(e.stream, front || popups.size > 0, now);
  for (const { event: ev, scene } of admitted) stage.hear(ev, scene);
}

function remember(e: ReplyEvent): void {
  if (e.type === "begin") takes.set(e.stream, [e]);
  else {
    const take = takes.get(e.stream);
    if (!take) return;
    if (take.length < TAKE) take.push(e);
    if (e.type === "end") {
      takes.delete(e.stream);
      const first = take[0]!;
      // A reply with nothing in it isn't worth keeping.
      if (first.type === "begin" && take.length > 6) {
        kept = { from: first.from, events: take.map((x) => ({ ...x, at: x.at - first.at })) };
        save();
      }
    }
  }
}

function save(): void {
  void send({ to: "background", t: "remember", tally: house.tally, kept });
}

function report(): void {
  tellPopups({ t: "now", playing: [...talking.values()], quiet: house.quiet(wall()), again: replaying });
}

function tellPopups(m: ToPopup): void {
  for (const p of popups) {
    try {
      p.postMessage(m);
    } catch {
      popups.delete(p);
    }
  }
}

/** Play the last reply again, because someone asked to. Booked ahead, so no timer can trip it. */
async function again(sound: string): Promise<void> {
  const s = await ready;
  if (talking.size > 0) return;
  stopReplay();
  await s.use(sound);
  if (!kept) return;
  replaying = true;
  report();
  tellPopups({ t: "begin" });
  const stream = `again-${++replays}`;
  const scene = { near: 1, tired: 0, voices: 1, seat: 0, hour: hour() };
  let at = s.now() + 0.15;
  let before = 0;
  for (const e of kept.events) {
    // Long waits were the model's. Nobody needs those twice.
    at += Math.min(1.2, Math.max(0, e.at - before));
    before = e.at;
    s.hear({ ...e, stream, at } as ReplyEvent, scene);
    if (e.type === "stroke") tellPopups({ t: "stroke", stroke: { ...e, at }, now: s.now() });
  }
}

function stopReplay(): void {
  if (!replaying) return;
  replaying = false;
  stage?.hush(0.3);
  report();
}

function apply(s: Settings): void {
  const switched = settings !== null && settings.sound !== s.sound;
  const silenced = settings?.on !== false && !s.on;
  settings = s;
  house.wish({ volume: s.volume, muted: !s.on, away: s.away, skip: s.skip });
  if (!stage) return;
  stage.volume = house.level(wall());
  if (silenced) stage.hush(0.3);
  if (switched) void stage.use(s.sound);
}

chrome.runtime.onMessage.addListener((m: unknown) => {
  if (!isFor("player", m)) return;
  if (m.t === "settings") apply(m.settings);
  else if (m.t === "outside") {
    if (house.outside(m.audible, wall())) stage?.hush(0.5);
    report();
  } else if (m.t === "hush") {
    stopReplay();
    stage?.hush(0.3);
  } else void again(m.sound);
});

async function open(): Promise<Stage> {
  const opening = Stage.open({
    worklet: chrome.runtime.getURL("worklet.js"),
    url: (path) => chrome.runtime.getURL(path),
    seed: Math.floor(Math.random() * 2 ** 31),
  });
  const brief = await send<Briefing>({ to: "background", t: "hello" });
  const s = await opening;
  if (brief) {
    apply(brief.settings);
    if (brief.tally) house.restore(brief.tally);
    kept = brief.kept;
    house.outside(brief.audible, wall() - (brief.audible ? 0 : 60));
  }
  s.volume = house.level(wall());
  await s.use(settings?.sound ?? CHOICES[0]!.id);
  s.onGestures((list) => {
    if (popups.size > 0) tellPopups({ t: "gestures", list, now: s.now() });
  });
  s.onIdle = () => {
    if (replaying) {
      replaying = false;
      report();
    }
    save();
  };
  s.onLevel = beat;
  stage = s;
  // Whatever landed while the lid was opening, as one breath.
  const late = early;
  early = [];
  let held: Heard | null = null;
  for (const m of late) {
    if (held && m.event.type === "stroke" && held.event.type === "stroke" && held.event.stream === m.event.stream) {
      held = { ...m, event: join(held.event, m.event) };
      continue;
    }
    if (held) hear(held);
    held = m;
  }
  if (held) hear(held);
  return s;
}

/** About sixteen times a second while there's a clock. The audio thread's, so it's never late. */
let beats = 0;
function beat(rms: number): void {
  const now = wall();
  if (rms > 0.0004) house.sounded(1 / 16, now);
  if (++beats % 4 !== 0) return;
  for (const [port, streams] of tabs) {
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
ready.catch((error) => console.error("[music to my ai]", error));
