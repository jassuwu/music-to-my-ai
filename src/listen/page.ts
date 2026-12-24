import type { Gesture, Note, ReplyEvent, Scene, Stroke } from "../core/types";
import { CHOICES } from "../directions";
import { shown } from "../look/colour";
import { surface, type Surface } from "../look/surface";
import { House, type Tally } from "../stage/house";
import { Stage } from "../stage/live";
import type { Agent, Doing, Feed } from "./feed";
import { arrange as fit, lay, type Laid, type Space, type Spot } from "./lay";
import { Letters, noteColour } from "./letters";
import { Pace } from "./pace";
import { headline, near, type Kind, type Line, type Seen } from "./room";
import { Silent } from "./silent";

/**
 * The page you leave open. It's told strokes; it plays them, the way the
 * extension's player does, and it writes down who's doing what in glass. What
 * it says and where is room.ts and lay.ts, how it looks is letters.ts, and when
 * it bothers to draw is pace.ts.
 */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const go = $<HTMLButtonElement>("go");
const volume = $<HTMLInputElement>("volume");
const mute = $<HTMLButtonElement>("mute");
const list = $("agents");
const hint = $("hint");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const stark = matchMedia("(prefers-contrast: more)");

/** Strokes kept to say again when someone asks what it sounds like. */
const KEEP = 48;
/** What someone's doing stays up at least this long, or it's only flicker. */
const READ = 1.3;

const wall = (): number => Date.now() / 1000;
const hour = (): number => {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
};

// ---------------------------------------------------------------- what it keeps

const store = {
  get<T>(key: string, or: T): T {
    try {
      return (JSON.parse(localStorage.getItem(`listen ${key}`) ?? "null") as T | null) ?? or;
    } catch {
      return or;
    }
  },
  set(key: string, value: unknown): void {
    try {
      localStorage.setItem(`listen ${key}`, JSON.stringify(value));
    } catch {
      // Private window. It forgets, that's all.
    }
  },
};
let sound = store.get("sound", CHOICES[0]!.id);
if (!CHOICES.some((d) => d.id === sound)) sound = CHOICES[0]!.id;
let level = Math.min(1, Math.max(0, Number(store.get("volume", 0.6)) || 0));
let muted = false;
let picked: string | null = null;
let sat = store.get("sat", false);
let made = false;
/** The other half: not heard from yet, there, or gone. */
let feedIs: "new" | "there" | "gone" = "new";

const house = new House();
house.wish({ volume: level });
const tally = store.get<Tally | null>("tally", null);
if (tally) house.restore(tally);

interface Row {
  agent: Agent;
  /** What the glass says it's doing, and since when. */
  doing: Doing;
  since: number;
  /** When it was last heard from. */
  spoke: number;
  said: { event: Stroke; at: number }[];
}
const rows = new Map<string, Row>();
/** Turns that have begun and haven't ended, and whose they are. */
const open = new Map<string, string>();

// ----------------------------------------------------------------------- sound

let stage: Stage | null = null;
/** Audio clock minus this page's clock, so lights keep fading while the audio rests. */
let offset = 0;
const clock = (): number => performance.now() / 1000 + offset;

/** Notes that have been written and haven't sounded. */
let due: { id: string; n: Note }[] = [];
function take(all: readonly Gesture[]): void {
  if (document.hidden) return;
  let last = 0;
  for (const g of all) {
    if (g.type !== "note") continue;
    const id = g.stream.startsWith("again") ? playing : (open.get(g.stream) ?? `a${g.stream.slice(1).split(".")[0]}`);
    if (!id) continue;
    due.push({ id, n: g });
    last = Math.max(last, g.at);
  }
  if (last > 0) pace.wake(Math.max(0, last - clock()) + 5);
}
let silent: Silent | null = new Silent(sound, clock, take);

function play(admitted: readonly { event: ReplyEvent; scene: Scene }[]): void {
  for (const { event, scene } of admitted) (stage ?? silent)?.hear(event, scene);
}

const crowd = (now: number): number => [...rows.values()].filter((r) => r.agent.of === null && now - r.spoke < 60).length;

function heard(id: string, event: ReplyEvent, last: boolean): void {
  const row = rows.get(id);
  if (!row) return;
  const now = wall();
  if (stage) offset = stage.now() - performance.now() / 1000;
  const at = stage ? stage.now() : clock();
  const e = { ...event, at } as ReplyEvent;
  row.spoke = now;
  // I came in halfway through a sentence. It's still a sentence.
  if (e.type === "stroke" && !open.has(e.stream)) heard(id, { type: "begin", stream: e.stream, at: 0, from: "", seed: Number(id.slice(1)) * 7919 }, last);
  if (e.type === "begin") open.set(e.stream, id);
  if (e.type === "stroke") {
    row.said.push({ event: e, at });
    if (row.said.length > KEEP) row.said.shift();
    letters?.stroke(id, e, at);
    // Whoever is finishing, or needs you, steps forward to say so.
    house.look(e.stream, last ? 1 : near(row.agent, picked, crowd(now)), now);
  }
  const some = house.admit(e, now, hour());
  play(some);
  if (e.type === "stroke" && !some.some((x) => x.event.type === "stroke")) letters?.mark(id, e);
  if (e.type === "end") open.delete(e.stream);
  pace.wake();
}

/** Whatever was being said won't be finished, as far as I'll ever know. The band can't rest until somebody tells it. */
function hangUp(): void {
  for (const [stream] of open) play(house.admit({ type: "end", stream, at: stage ? stage.now() : clock(), how: "lost", asked: false }, wall(), hour()));
  open.clear();
}

/** The last thing anyone said, once more, because you asked what it sounds like. */
let again = 0;
let playing: string | null = null;
function once(): void {
  const s = stage;
  const [id, row] = [...rows].filter(([, r]) => r.said.length > 0).sort((a, b) => b[1].spoke - a[1].spoke)[0] ?? [];
  if (!s || !row || !id || muted) return;
  const some = row.said.slice(-9);
  const from = Math.max(0, some.map((x) => x.event.opens && x.event.place !== "tool").lastIndexOf(true, some.length - 4));
  const stream = `again.${++again}`;
  const scene: Scene = { near: 0.75, tired: 0, voices: 1, seat: 0, hour: hour() };
  playing = id;
  let at = s.now() + 0.3;
  s.hear({ type: "begin", stream, at, from: "", seed: again }, scene);
  for (const { event } of some.slice(from)) {
    s.hear({ ...event, stream, at, total: event.total - some[from]!.event.total } as ReplyEvent, scene);
    at += 0.17;
  }
  s.hear({ type: "end", stream, at: at + 0.3, how: row.agent.doing === "done" || row.agent.doing === "yours" ? "done" : "lost", asked: row.agent.doing === "yours" }, scene);
}

function set(): void {
  house.wish({ volume: level, muted });
  if (stage) stage.volume = house.level(wall());
  volume.value = String(Math.round(level * 100));
  volume.style.setProperty("--at", `${Math.round(level * 100)}%`);
  mute.setAttribute("aria-pressed", String(muted));
  mute.textContent = muted ? "muted" : "mute";
}

let beats = 0;
function beat(rms: number): void {
  const now = wall();
  if (rms > 0.0004) house.sounded(1 / 16, now);
  if (++beats % 16 === 0 && stage) stage.volume = house.level(now);
}

/** Two of these open would be two radios. The one you clicked last plays. */
const others = new BroadcastChannel("music to my ai, listen");
others.onmessage = () => {
  if (!stage) return;
  hangUp();
  void stage.close();
  stage = null;
  silent = new Silent(sound, clock, take);
  go.textContent = "play them here instead";
  $("why").textContent = "another tab of mine has the sound.";
  go.disabled = false;
  document.body.classList.add("silent");
  arrange("moved");
};

async function start(): Promise<void> {
  go.disabled = true;
  go.textContent = "one moment";
  try {
    const s = await Stage.open({ worklet: "/worklet.js", url: (path) => `/${path}`, seed: Math.floor(Math.random() * 2 ** 31) });
    s.volume = house.level(wall());
    await s.use(sound);
    s.onLevel = beat;
    s.onIdle = () => store.set("tally", house.tally);
    s.onTrouble = () => {
      trouble = true;
      arrange("moved");
    };
    s.onGestures((all) => {
      offset = s.now() - performance.now() / 1000;
      take(all);
    });
    // Nobody real has heard any of it yet. Everyone starts a new sentence.
    hangUp();
    silent?.stop();
    silent = null;
    stage = s;
    others.postMessage("mine");
    document.body.classList.remove("silent");
    arrange("moved");
    once();
  } catch {
    go.textContent = "this browser won't let me";
    $("why").textContent = "everything else still works.";
  }
}
let trouble = false;

// -------------------------------------------------------------------- the glass

let glass: Surface;
let letters: Letters | null = null;
/** 1, or less when there's nobody to light it for. */
let lamp = 1;

const pace = new Pace(({ dt, at, flow }) => {
  if (!letters) return false;
  const now = clock();
  if (due.length > 0) {
    due.sort((a, b) => a.n.at - b.n.at);
    while (due.length > 0 && due[0]!.n.at <= now) {
      const { id, n } = due.shift()!;
      // The tab was away. Nobody needs a hundred lights at once.
      if (now - n.at > 0.4) continue;
      letters.note(id, n);
      if (n.role !== "bass" && n.role !== "inner") document.documentElement.style.setProperty("--lit", `rgb(${noteColour(n.midi).map((c) => shown(c * 1.4)).join(" ")})`);
    }
  }
  while (hello > 0 && now > greeted + 0.09) {
    greeted = now;
    letters.greet(20 - hello--);
  }
  // Finished is dark, for one line and for all of them.
  const want = feedIs === "gone" ? 0.4 : laid.spots.some((s) => s.line.kind === "over") ? 0.62 : 1;
  lamp = Math.abs(want - lamp) > 0.004 ? lamp + (want - lamp) * (1 - Math.exp(-dt * (calm.matches ? 9 : 2.2))) : want;
  glass.lit = lamp;
  const moving = letters.step(dt, flow);
  glass.frame(at, feedIs === "gone" ? 0.2 : 0.4);
  // Lights going up and down are fine at thirty. Whatever turned them on has woken the water for longer than they take.
  return moving;
});
/** Letters still to light for someone who's just walked in, and when the last one was. */
let hello = 0;
let greeted = 0;

function pour(): void {
  glass = surface($<HTMLCanvasElement>("glass"));
  glass.still = calm.matches;
  if (letters) letters.glass = glass;
  else letters = new Letters(glass);
  letters.still = calm.matches;
  letters.stark = stark.matches;
  const canvas = $<HTMLCanvasElement>("glass");
  // It's open all day. Sooner or later a graphics driver has a bad moment.
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    pace.hide(true);
  }, { once: true });
  canvas.addEventListener("webglcontextrestored", () => {
    pour();
    pace.hide(document.hidden);
    arrange("moved");
  }, { once: true });
}

// ------------------------------------------------------------------ the sentence

function space(): Space {
  const wide = innerWidth;
  const under = rows.size > 0 || hint.textContent ? 50 : 12;
  return { wide, tall: innerHeight, top: document.querySelector("header")!.offsetHeight + 4, bottom: document.querySelector("footer")!.offsetHeight + under, side: Math.max(20, Math.min(120, wide * 0.075)) };
}

const TIMES = /, (just now|an? \w+ ago|\d+ \w+ ago)$/;
let up = new Set<string>();
let before = "";
let amber = false;
let laid: Laid = { spots: [], fits: true, least: 0 };
let later = 0;

/**
 * Work out what the room says and put it there. `why`: something happened, it
 * only got later, or the window's a different shape.
 */
function arrange(why: "news" | "later" | "moved" = "news"): void {
  if (!letters || feedIs === "new") return;
  const now = wall();
  let next = Infinity;
  for (const r of rows.values()) {
    const { doing } = r.agent;
    if (r.doing === doing) continue;
    const urgent = [doing, r.doing].some((d) => d === "yours" || d === "done" || d === "stopped");
    if (urgent || now - r.since >= READ) [r.doing, r.since] = [doing, now];
    else next = Math.min(next, r.since + READ - now);
  }
  clearTimeout(later);
  if (next < Infinity) later = setTimeout(() => arrange(), next * 1000 + 20) as unknown as number;

  const all: Seen[] = [...rows.values()].map((r) => ({ ...r.agent, doing: r.doing, spoke: r.spoke }));
  point(all);
  const gone: Line = { key: "room", id: null, who: [], kind: "lost", words: "i can't hear them any more", longest: "" };
  laid = feedIs === "gone" ? lay([gone], space(), letters.em) : fit(all, now, picked, up, space(), letters.em);
  up = new Set(laid.spots.map((s) => s.line.key));
  const says = laid.spots.map((s) => `${s.line.key} ${s.line.words.replace(TIMES, "")}`).join("\n");
  const same = says === before;
  before = says;
  const nobody = laid.spots[0]?.line.kind === "nobody";
  // Somebody was waiting and now nobody is. The water runs until the last of the amber has gone out of it.
  const waits = laid.spots.some((s) => s.line.kind === "yours");
  if (amber && !waits) pace.wake(20);
  amber = waits;
  if (!nobody) hello = 0;
  else if (!same) hello = 20;
  // A minute going by isn't news. It's written down without disturbing the water.
  letters.set(laid.spots, why === "moved" || (same && why === "later"));
  write(laid.spots);
  if (why === "later" && same) pace.once();
  else pace.wake(laid.spots.some((s) => s.line.kind === "over") ? 14 : why === "news" ? 3 : 1.5);
  announce(all);
}

const RANK: Record<Kind, number> = { lost: 0, nobody: 0, yours: 1, over: 2, busy: 3, helper: 3, stopped: 4, done: 5 };
const items = new Map<string, HTMLLIElement>();

/** The same sentence for whoever can't see glass, lying where the glass is so it can be pressed. */
function write(spots: readonly Spot[]): void {
  const want: HTMLLIElement[] = [];
  for (const s of [...spots].sort((a, b) => RANK[a.line.kind] - RANK[b.line.kind])) {
    const { key, id, words } = s.line;
    let li = items.get(key);
    if (!li || (li.firstElementChild!.tagName === "BUTTON") !== (id !== null)) {
      li = document.createElement("li");
      const face = document.createElement(id === null ? "span" : "button");
      if (id !== null) {
        (face as HTMLButtonElement).type = "button";
        face.addEventListener("click", () => pick(picked === id ? null : id));
        face.addEventListener("pointermove", () => point_(key));
        face.addEventListener("focus", () => face.matches(":focus-visible") && point_(key));
        for (const off of ["pointerleave", "blur"]) face.addEventListener(off, () => point_(null));
      }
      li.append(face);
      items.set(key, li);
    }
    const face = li.firstElementChild as HTMLElement;
    if (face.textContent !== words) face.textContent = words;
    if (id !== null) face.setAttribute("aria-pressed", String(picked === id));
    const pad = s.size * 0.12;
    li.style.transform = `translate(${s.x - pad}px, ${s.y - pad * 0.4}px)`;
    li.style.width = `${s.w + pad * 2}px`;
    li.style.height = `${s.h}px`;
    want.push(li);
  }
  for (const key of items.keys()) if (!up.has(key)) items.delete(key);
  const is = [...list.children];
  if (is.length !== want.length || want.some((li, i) => is[i] !== li)) {
    const focused = document.activeElement;
    list.replaceChildren(...want);
    if (focused instanceof HTMLElement && list.contains(focused)) focused.focus();
  }
  const low = spots.reduce((a, s) => Math.max(a, s.y + s.h), 0);
  const left = spots.length > 0 ? Math.min(...spots.map((s) => s.x)) : 20;
  hint.style.transform = `translate(${left - 4}px, ${low + 10}px)`;
  hint.hidden = hint.textContent === "";
  if (over && !up.has(over)) point_(null);
}

/** What's worth saying under the sentence. One thing at a time. */
function point(all: readonly Seen[]): void {
  const at = picked ? rows.get(picked) : undefined;
  const under = laid.spots.find((l) => l.line.key === over)?.line.id;
  const it = under ? rows.get(under) : undefined;
  const yours = all.filter((a) => a.doing === "yours");
  const tops = all.filter((a) => a.of === null).length;
  let text = "";
  let code = "";
  if (feedIs === "gone") [text, code] = ["the window i run in has closed, or i broke. this starts me again: ", "bun run listen"];
  else if (trouble) text = "the sound broke. reload me.";
  else if (all.length === 0) text = made ? "they'll be along. until then there's the water." : "start claude code or codex in a terminal. or put your hand in the water.";
  else if (at && (!it || it === at)) text = `you're sitting next to ${at.agent.name}${where(at.agent.id) && `, in ${where(at.agent.id)}`}. press it again to get up.`;
  else if (it) text = `${isIn(it.agent) && `${isIn(it.agent)}. `}press it to sit next to it.`;
  // The one thing you'd want to know: which window to go to.
  else if (yours.length > 0 && tops > 1 && yours.some(isIn)) text = `${yours.slice(0, 3).map(isIn).filter(Boolean).join(", ")}.`;
  else if (!sat && all.filter((a) => a.doing !== "done" && a.doing !== "stopped").length > 1) text = "press one to sit next to it. the others move back.";
  if (hint.dataset.is !== text + code) {
    hint.dataset.is = text + code;
    hint.textContent = text;
    if (code) {
      const c = document.createElement("code");
      c.textContent = code;
      hint.append(c);
    }
  }
}

let over: string | null = null;
/** You're pointing at a line. The one underneath them all says who that is. */
function point_(key: string | null): void {
  if (key === over) return;
  over = key;
  letters?.hover(key);
  pace.wake(3);
  hinted();
}

/** What's underneath, when nothing else has changed. */
function hinted(): void {
  point([...rows.values()].map((r) => ({ ...r.agent, doing: r.doing, spoke: r.spoke })));
  hint.hidden = hint.textContent === "";
}

/** Folder names, as far as I've asked. They aren't in the feed. */
const places = new Map<string, { readonly name: string; readonly at: number }>();
function where(id: string): string {
  const now = wall();
  const was = places.get(id);
  // It may not have said yet.
  if (!was || (was.name === "" && now - was.at > 4)) {
    places.set(id, { name: "", at: now });
    void fetch(`/where?${id}`)
      .then((r) => (r.ok ? r.text() : ""))
      .then((name) => {
        if (name === "") return;
        places.set(id, { name, at: now });
        hinted();
      })
      .catch(() => {});
  }
  return was?.name ?? "";
}
/** "two is in music-to-my-ai", if it's known. */
const isIn = (a: Agent): string => {
  const place = where(a.id);
  return place && `${a.name} is in ${place}`;
};

function pick(id: string | null): void {
  picked = id;
  if (id && !sat) store.set("sat", (sat = true));
  arrange();
}

/** Said out loud, politely, and on the tab. Only what you'd want to be told. */
function announce(all: readonly Seen[]): void {
  const waiting = headline(all);
  const quiet = laid.spots.some((s) => s.line.kind === "over");
  const text = feedIs === "gone" ? "i can't hear your agents any more. bun run listen starts me again." : waiting || (quiet ? "everyone's done" : "");
  if ($("said").textContent !== text) $("said").textContent = text;
  document.title = feedIs === "gone" ? "i can't hear them" : waiting || (quiet ? "everyone's done" : "music to my ai");
}

// -------------------------------------------------------------------- the feed

let missing = 0;
function told(m: Feed): void {
  clearTimeout(missing);
  missing = 0;
  feedIs = "there";
  if (m.t === "hello") {
    // Whatever was going on when I last heard, I missed the end of it.
    hangUp();
    made = m.made;
    places.clear();
    $("made").hidden = !made;
    rows.clear();
    const now = wall();
    for (const { said, quiet, ...agent } of m.agents) {
      const strokes = said.filter((e) => e.type === "stroke");
      rows.set(agent.id, { agent, doing: agent.doing, since: 0, spoke: now - quiet, said: strokes.map((event) => ({ event, at: -9 })) });
    }
    if (picked && !rows.has(picked)) picked = null;
    arrange();
    // The last thing each of them wrote, so it isn't a blank page.
    for (const [id, r] of rows) for (const { event } of r.said.slice(-5)) letters?.stroke(id, event, clock());
    return;
  }
  if (m.t === "agent") {
    const now = wall();
    const row = rows.get(m.agent.id);
    if (row) [row.agent, row.spoke] = [m.agent, now];
    else rows.set(m.agent.id, { agent: m.agent, doing: m.agent.doing, since: now, spoke: now, said: [] });
  } else if (m.t === "gone") {
    rows.delete(m.id);
    if (picked === m.id) picked = null;
  } else return heard(m.id, m.event, m.last);
  arrange();
}

function lost(): void {
  missing = 0;
  if (feedIs === "gone") return;
  hangUp();
  feedIs = "gone";
  due = [];
  arrange();
}

const feed = new EventSource("/feed");
feed.onmessage = (e: MessageEvent<string>) => told(JSON.parse(e.data) as Feed);
// It asks again every second. If that hasn't worked by now, it isn't going to.
feed.onerror = () => {
  hangUp();
  missing ||= setTimeout(lost, 2600) as unknown as number;
};

// ------------------------------------------------------------------------ hands

for (const d of CHOICES) {
  const label = document.createElement("label");
  label.className = "sound";
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "sound";
  input.value = d.id;
  input.checked = d.id === sound;
  input.addEventListener("change", () => {
    sound = d.id;
    store.set("sound", sound);
    silent?.use(sound);
    void stage?.use(sound).then(once);
  });
  label.append(input, d.name);
  $("sounds").append(label);
}
set();
go.addEventListener("click", () => void start());
volume.addEventListener("input", () => {
  level = Number(volume.value) / 100;
  store.set("volume", level);
  if (muted && level > 0) muted = false;
  set();
});
mute.addEventListener("click", () => {
  muted = !muted;
  if (muted) stage?.hush(0.3);
  set();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && picked) pick(null);
});
addEventListener("pagehide", () => store.set("tally", house.tally));
setInterval(() => arrange("later"), 5000);

/** Put your hand in it. Moving stirs the water, and the letters go with it. */
let hand: { x: number; y: number; t: number } | null = null;
let hue = 250;
document.addEventListener("pointermove", (e) => {
  const [x, y, t] = [e.clientX, e.clientY, performance.now()];
  if (letters && hand && t - hand.t < 120) {
    const dt = Math.max(8, t - hand.t) / 1000;
    const [vx, vy] = [(x - hand.x) / dt, (y - hand.y) / dt];
    const speed = Math.hypot(vx, vy);
    hue += speed * 0.002;
    const k = Math.min(1, speed / 1600) * (e.buttons ? 0.5 : 0.12);
    // From green round through blue to pink and back. Amber means something, so it isn't in here.
    const c = noteColour(48 + (Math.floor(hue / 30) % 12) * 7);
    glass.light(x, y, [c[0] * k * 1.8, c[1] * k * 1.8, c[2] * k * 1.8], 27, [vx * 0.28, vy * 0.28]);
  }
  hand = { x, y, t };
  pace.wake(2.5);
});
document.addEventListener("pointerleave", () => (hand = null));

let reshaped = 0;
addEventListener("resize", () => {
  cancelAnimationFrame(reshaped);
  reshaped = requestAnimationFrame(() => {
    if (!letters) return;
    glass.resize();
    letters.redraw();
    arrange("moved");
  });
});
document.addEventListener("visibilitychange", () => {
  pace.hide(document.hidden);
  if (document.hidden) return;
  due = [];
  arrange("moved");
});
for (const m of [calm, stark])
  m.addEventListener("change", () => {
    if (!letters) return;
    glass.still = letters.still = calm.matches;
    letters.stark = stark.matches;
    arrange("moved");
  });

// For measuring: how many frames it has drawn, and where the letters are.
Object.assign(window, { pace, paper: () => glass.paper });

// Letters are measured before they're drawn, so the letters have to be here.
void Promise.race([document.fonts.load("800 40px rounded"), new Promise((r) => setTimeout(r, 1500))]).catch(() => {}).then(() => {
  pour();
  arrange("moved");
});
