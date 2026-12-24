import type { Gesture, ReplyEvent, Scene, Stroke } from "../core/types";
import { CHOICES } from "../directions";
import { noteLight, shown } from "../look/colour";
import { Lines } from "../look/lines";
import { House, type Tally } from "../stage/house";
import { Stage } from "../stage/live";
import type { Agent, Doing, Feed } from "./feed";
import { lines, near, type Seen } from "./room";

/**
 * The page you leave open. It's told strokes and it plays them, the way the
 * extension's player does: house decides who's heard, stage makes the sound.
 */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const go = $<HTMLButtonElement>("go");
const volume = $<HTMLInputElement>("volume");
const mute = $<HTMLButtonElement>("mute");
const room = $("room");
const list = $("agents");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const DOING: Record<Doing, string> = {
  working: "working", thinking: "thinking", talking: "talking", code: "writing code", tool: "running something", yours: "waiting for you", done: "done", stopped: "stopped",
};
/** Strokes kept to draw again after a resize. */
const KEEP = 48;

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
let stage: Stage | null = null;
let connected = false;
let made = false;

const house = new House();
house.wish({ volume: level });
const tally = store.get<Tally | null>("tally", null);
if (tally) house.restore(tally);

/** Audio clock minus this page's clock, so lights keep fading while the audio rests. */
let offset = 0;
const clock = (): number => performance.now() / 1000 + offset;

// ------------------------------------------------------------------------ rows

class Row {
  readonly li = document.createElement("li");
  private readonly name = document.createElement("b");
  private readonly word = document.createElement("span");
  private readonly glow = document.createElement("div");
  private readonly pool = document.createElement("div");
  private readonly tint = document.createElement("div");
  private readonly canvas = document.createElement("canvas");
  private lines: Lines | null = null;
  private size = "";
  said: { event: Stroke; at: number }[] = [];
  /** The last landing and how it ended, to play again when someone asks. */
  spoke = 0;

  constructor(public agent: Agent) {
    const button = document.createElement("button");
    const who = document.createElement("span");
    who.className = "who";
    who.append(this.name, this.word);
    this.pool.className = "pool";
    this.glow.className = "glow";
    this.tint.className = "tint";
    this.canvas.setAttribute("aria-hidden", "true");
    button.append(this.pool, who, this.canvas, this.tint);
    button.addEventListener("click", () => pick(picked === this.agent.id ? null : this.agent.id));
    this.li.append(this.glow, button);
    watch.observe(this.canvas);
    rowOf.set(this.canvas, this);
    this.is(agent);
  }

  is(agent: Agent): void {
    this.agent = agent;
    this.name.textContent = agent.name;
    this.word.textContent = DOING[agent.doing];
    const { classList } = this.li;
    classList.add("agent");
    classList.toggle("helper", agent.of !== null);
    for (const d of ["yours", "done", "stopped"] as const) classList.toggle(d, agent.doing === d);
  }

  stands(how: number, now: number): void {
    this.li.classList.toggle("cool", now - this.spoke > 25 && this.agent.doing !== "yours");
    this.li.style.setProperty("--near", String(how));
    this.li.classList.toggle("picked", picked === this.agent.id);
    this.li.querySelector("button")!.setAttribute("aria-pressed", String(picked === this.agent.id));
  }

  stroke(event: Stroke, at: number): void {
    this.said.push({ event, at });
    if (this.said.length > KEEP) this.said.shift();
    this.lines?.stroke(event, at);
  }

  /** Its canvas has a size, or a new one. */
  draw(): void {
    const size = `${this.canvas.clientWidth} ${this.canvas.clientHeight}`;
    if (size === this.size || this.canvas.clientWidth < 40) return;
    this.size = size;
    if (!this.lines) {
      this.lines = new Lines(this.canvas, clock);
      this.lines.calm = calm;
    } else this.lines.fit();
    this.lines.clear();
    for (const s of this.said) this.lines.stroke(s.event, s.at);
  }

  note(g: Gesture): void {
    this.lines?.note(g);
    if (g.type !== "note" || g.role === "inner") return;
    const [r, gr, b] = noteLight(g.midi);
    const colour = `rgb(${shown(r)} ${shown(gr)} ${shown(b)})`;
    const wait = Math.max(0, g.at - clock()) * 1000;
    setTimeout(() => {
      this.li.style.setProperty("--mine", colour);
      document.documentElement.style.setProperty("--lit", colour);
    }, wait);
    if (calm) return;
    const strength = (0.25 + g.vel) * (0.35 + 0.65 * g.near);
    const over = { duration: g.role === "bass" ? 2600 : 1500, delay: wait, easing: "cubic-bezier(0.1, 0.6, 0.3, 1)" };
    // The last frame is wherever the stylesheet has it by then.
    this.pool.animate([{ offset: 0, opacity: Math.min(1, 0.9 * strength) }], over);
    this.glow.animate([{ offset: 0, opacity: 0.5 * strength }], over);
  }
}

const rowOf = new WeakMap<Element, Row>();
const watch = new ResizeObserver((all) => {
  for (const { target } of all) rowOf.get(target)?.draw();
});
const rows = new Map<string, Row>();
let up = new Set<string>();

/** Who's drawn, where they stand, and what's said about the rest. */
function arrange(): void {
  const now = wall();
  const all: Seen[] = [...rows.values()].map((r) => ({ ...r.agent, spoke: r.spoke }));
  const tall = innerWidth <= 620 ? 95 : 94;
  const most = Math.max(2, Math.floor((room.clientHeight - 86 - (picked ? 96 : 0)) / tall));
  const drawn = lines(all, most, now, up, picked);
  const want = drawn.map((a) => rows.get(a.id)!);
  const talking = crowd(now);
  for (const r of want) {
    if (!up.has(r.agent.id)) {
      r.li.classList.add("new");
      r.li.addEventListener("animationend", () => r.li.classList.remove("new"), { once: true });
    }
    r.stands(near(r.agent, picked, talking), now);
  }
  const now_ = [...list.children];
  if (now_.length !== want.length || want.some((r, i) => now_[i] !== r.li)) {
    const focused = document.activeElement;
    list.replaceChildren(...want.map((r) => r.li));
    if (focused instanceof HTMLElement && list.contains(focused)) focused.focus();
  }
  up = new Set(drawn.map((a) => a.id));
  say(all, drawn, now);
}

const crowd = (now: number): number => [...rows.values()].filter((r) => r.agent.of === null && now - r.spoke < 60).length;

function say(all: readonly Seen[], drawn: readonly Seen[], now: number): void {
  const more = all.filter((a) => now - a.spoke < 60 && !up.has(a.id)).length;
  const yours = all.filter((a) => a.doing === "yours");
  $("state").textContent = !connected
    ? "i've lost the other half of me. `bun run listen` starts it again."
    : drawn.length === 0
      ? "nobody has said anything yet. i'm listening."
      : more > 0
        ? `and ${more} more, too far off to draw.`
        : made
          ? "nobody here is real. it's a demo."
          : "";
  document.title = yours.length === 0 ? "music to my ai" : yours.length === 1 ? `${yours[0]!.name} is waiting for you` : `${yours.length} are waiting for you`;
}

function pick(id: string | null): void {
  picked = id;
  arrange();
}

// ----------------------------------------------------------------------- sound

function play(admitted: readonly { event: ReplyEvent; scene: Scene }[]): void {
  for (const { event, scene } of admitted) stage?.hear(event, scene);
}

function heard(id: string, event: ReplyEvent, last: boolean): void {
  const row = rows.get(id);
  if (!row) return;
  const now = wall();
  if (stage) offset = stage.now() - performance.now() / 1000;
  const at = stage ? stage.now() : clock();
  const e = { ...event, at } as ReplyEvent;
  if (e.type === "stroke") {
    row.spoke = now;
    row.stroke(e, at);
  }
  if (!stage) return;
  // Whoever is finishing, or needs you, steps forward to say so.
  if (e.type === "stroke") house.look(e.stream, last ? 1 : near(row.agent, picked, crowd(now)), now);
  play(house.admit(e, now, hour()));
}

/** The last thing anyone said, once more, because you asked what it sounds like. */
let again = 0;
let playing: Row | null = null;
function once(): void {
  const s = stage;
  const row = [...rows.values()].filter((r) => r.said.length > 0).sort((a, b) => b.spoke - a.spoke)[0];
  if (!s || !row || muted) return;
  const some = row.said.slice(-9);
  const from = Math.max(0, some.map((x) => x.event.opens && x.event.place !== "tool").lastIndexOf(true, some.length - 4));
  const stream = `again.${++again}`;
  const scene: Scene = { near: 0.75, tired: 0, voices: 1, seat: 0, hour: hour() };
  playing = row;
  let at = s.now() + 0.3;
  s.hear({ type: "begin", stream, at, from: "", seed: again }, scene);
  for (const { event } of some.slice(from)) {
    s.hear({ ...event, stream, at, total: event.total - some[from]!.event.total } as ReplyEvent, scene);
    row.stroke({ ...event, at }, at);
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
  void stage.close();
  stage = null;
  $("go-word").textContent = "let me hear them here";
  go.classList.remove("gone");
  go.disabled = false;
  document.body.classList.add("silent");
};

async function start(): Promise<void> {
  go.disabled = true;
  try {
    const s = await Stage.open({ worklet: "/worklet.js", url: (path) => `/${path}`, seed: Math.floor(Math.random() * 2 ** 31) });
    s.volume = house.level(wall());
    await s.use(sound);
    s.onLevel = beat;
    s.onIdle = () => store.set("tally", house.tally);
    s.onTrouble = () => {
      $("state").textContent = "the sound broke. reload me.";
    };
    s.onGestures((all) => {
      offset = s.now() - performance.now() / 1000;
      for (const g of all) (g.stream.startsWith("again") ? playing : rows.get(g.stream.split(".")[0]!))?.note(g);
    });
    stage = s;
    others.postMessage("mine");
    go.classList.add("gone");
    document.body.classList.remove("silent");
    once();
  } catch {
    $("go-word").textContent = "this browser won't let me";
  }
}

// -------------------------------------------------------------------- the feed

function told(m: Feed): void {
  connected = true;
  if (m.t === "hello") {
    made = m.made;
    rows.clear();
    up = new Set();
    for (const { said, quiet, ...agent } of m.agents) {
      const row = new Row(agent);
      rows.set(agent.id, row);
      for (const e of said) if (e.type === "stroke") row.stroke(e, -9);
      if (said.length > 0) row.spoke = wall() - quiet;
    }
    if (picked && !rows.has(picked)) picked = null;
  } else if (m.t === "agent") {
    const row = rows.get(m.agent.id);
    if (row) row.is(m.agent);
    else {
      const fresh = new Row(m.agent);
      fresh.spoke = wall();
      rows.set(m.agent.id, fresh);
    }
  } else if (m.t === "gone") {
    rows.delete(m.id);
    if (picked === m.id) picked = null;
  } else {
    heard(m.id, m.event, m.last);
    if (m.event.type === "stroke" && up.has(m.id)) return;
  }
  arrange();
}

const feed = new EventSource("/feed");
feed.onmessage = (e: MessageEvent<string>) => told(JSON.parse(e.data) as Feed);
feed.onerror = () => {
  connected = false;
  arrange();
};

// ------------------------------------------------------------------------ hands

document.body.classList.add("silent");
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
addEventListener("resize", arrange);
addEventListener("pagehide", () => store.set("tally", house.tally));
setInterval(arrange, 5000);
room.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  for (const li of list.children) {
    const box = li.getBoundingClientRect();
    // It's drawn smaller or bigger than it is, depending how far off it stands.
    const size = (li as HTMLElement).offsetWidth / box.width;
    (li as HTMLElement).style.setProperty("--x", `${(e.clientX - box.left) * size}px`);
    (li as HTMLElement).style.setProperty("--y", `${(e.clientY - box.top) * size}px`);
  }
  room.classList.add("lamp");
});
room.addEventListener("pointerleave", () => room.classList.remove("lamp"));
