import type { Pack, Place, ReplyEvent, Stroke } from "../core/types";
import { CHOICES, direction } from "../directions";
import { change, onSettings, settings } from "../extension/settings";
import { soundOf } from "../extension/sound";
import { isFor, send, WHERE, type FromPopup, type Kept, type Settings, type ToPopup } from "../extension/wire";
import { noteLight, shown } from "../look/colour";
import { Pool } from "../look/pool";
import { SITES } from "../sites";
import { fetchPack } from "../stage/packs";
import { rendering, score } from "../stage/perform";
import { wav } from "../stage/wav";

/** Is it on, what is it playing, how do I stop it. In that order. */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const on = $<HTMLInputElement>("on");
const volume = $<HTMLInputElement>("volume");
const away = $<HTMLInputElement>("away");
const over = $<HTMLInputElement>("over");
const skip = $<HTMLInputElement>("skip");
const againButton = $<HTMLButtonElement>("again");
const saveButton = $<HTMLButtonElement>("save");

const DOING: Record<Place, string> = {
  thinking: "thinking", prose: "talking", heading: "talking", list: "making a list", quote: "quoting", table: "drawing a table", code: "writing code", tool: "using a tool",
};

let now: Settings;
/** The site this tab is on. Null: not one of ours. Undefined: hasn't said yet. */
let here: string | null | undefined;
let port: chrome.runtime.Port | null = null;
/** The last one that finished: what "again" and "save it" are about. */
let last: Kept | null = null;
/** It's being played again, and it was told to forget it half way. It's still not a made-up one. */
let forgotten = false;
let live: Extract<ToPopup, { t: "now" }> | null = null;
/** Is there a hidden page to play from? Not every browser has one. */
let able = true;
/** Audio clock minus this page's clock. */
let offset = 0;

const pool = new Pool($("pane"), () => performance.now() / 1000 + offset, matchMedia("(prefers-reduced-motion: reduce)").matches);

function show(): void {
  on.checked = now.on;
  $("on-word").textContent = now.on ? "on" : "off";
  const sound = soundOf(now);
  document.body.classList.toggle("off", !now.on);
  pool.on = now.on;
  // Not under someone's finger. What we hear back is always a moment old.
  if (document.activeElement !== volume) volume.value = String(Math.round(now.volume * 100));
  away.checked = now.away;
  over.checked = now.over;
  // Only worth the room when it's what's keeping us quiet, or was.
  $("over-row").hidden = !now.over && !live?.quiet;
  skip.checked = !!here && now.skip.includes(here);
  $("skip-row").hidden = !here;
  $("skip-word").textContent = `not on ${here}`;
  for (const r of document.querySelectorAll<HTMLInputElement>("#sounds input")) r.checked = r.value === sound;
  if (last && now.skip.includes(last.from)) {
    last = null;
    forgotten = !!live?.again;
  }
  if (!live?.again) forgotten = false;
  const busy = (live?.playing.length ?? 0) > 0;
  againButton.disabled = !live?.again && (!now.on || !last || busy);
  againButton.textContent = live?.again ? "stop" : "play the last one again";
  // Not while it works: that would take the keyboard away from whoever pressed it.
  saveButton.disabled = !saving && (!last || busy);
  // Said aloud by a screen reader when it matters. Not "talking", "making a
  // list", "talking" all the way through a reply.
  const line = $("state");
  line.setAttribute("aria-live", busy && !live?.trouble && !live?.quiet ? "off" : "polite");
  const text = state();
  if (line.textContent !== text) line.textContent = text;
}

/** When a note last sounded and when text last came, on this page's clock. Text and no notes is a silence with a reason. */
let noteAt = -Infinity;
let textAt = -Infinity;

function state(): string {
  if (!able) return "this browser has nowhere for me to play from. chrome does.";
  if (!now.on) return "off. nothing is being read.";
  if (live?.trouble === "blocked") return "the browser isn't letting any sound out. are your speakers there?";
  if (live?.trouble === "broken") return "something of mine broke. give it half a minute, then try again.";
  if (live?.quiet) return "another tab has the floor, so i'm not playing.";
  const nothing = now.volume < 0.005 ? " the volume's at nothing." : "";
  if (live?.again) return (last || forgotten ? "the last one, again." : "a made-up one, so you can hear it.") + nothing;
  const playing = live?.playing ?? [];
  if (playing.length > 0) {
    const what = playing.length > 1 ? `${playing.map((p) => p.from).join(", ")}, all at once.` : `${playing[0]!.from} is ${DOING[playing[0]!.place]}.`;
    // The player has the last word on who's looking at what, so go by what comes of it.
    if (now.away && textAt - noteAt > 2500) return `${what} you're looking at it, so i'm not playing.`;
    return what + nothing;
  }
  if (here && now.skip.includes(here)) return `not playing ${here}. you said.`;
  if (here) return `waiting for ${here} to say something.${nothing}`;
  if (here === undefined) return "";
  return `can't read this page. if it's one of the ${COUNT[SITES.length] ?? SITES.length} i know, reload it.`;
}
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** More than fits in the picture. No need to work out the notes for what's gone off the top. */
const IN_SIGHT = 120;
let drawn = "";
/** One that's already been written, or some of one. Its colours are the notes "save it" would give it. */
function draw(events: readonly ReplyEvent[]): void {
  const [begin] = events;
  const which = `${begin?.stream} ${events.length} ${soundOf(now)}`;
  if (!begin || which === drawn) return;
  drawn = which;
  const recent = events.length > IN_SIGHT ? [begin, ...events.slice(-IN_SIGHT)] : events;
  pool.lay(events.filter((e): e is Stroke => e.type === "stroke"), score(direction(soundOf(now)), recent, 1));
}

function told(m: ToPopup): void {
  if ("now" in m) offset = m.now - performance.now() / 1000;
  if (m.t === "sofar") draw(m.events);
  else if (m.t === "kept") last = m.kept;
  else if (m.t === "begin") {
    drawn = "";
    pool.clear();
    noteAt = -Infinity;
  } else if (m.t === "stroke") {
    pool.stroke(m.stroke);
    textAt = performance.now();
  }
  else if (m.t === "gestures") {
    for (const g of m.list) {
      pool.note(g);
      if (g.type === "note") noteAt = performance.now();
      if (g.type === "note" && g.role !== "bass") {
        const [r, gr, b] = noteLight(g.midi);
        document.documentElement.style.setProperty("--lit", `rgb(${shown(r)} ${shown(gr)} ${shown(b)})`);
      }
    }
  } else live = m;
  show();
}

/** Open the player, so a choice can be heard at once. It may have gone to sleep while this was open. */
async function reach(): Promise<void> {
  if (port || !now.on || !able) return;
  if (!(await send<boolean>({ to: "background", t: "wake" }))) return;
  if (port) return;
  join();
}

function join(): void {
  if (port) return;
  const p = (port = chrome.runtime.connect({ name: "popup" }));
  // So it knows that this page is still the one you're looking at.
  void tab.then((t) => port === p && p.postMessage({ t: "over", tab: t?.id } satisfies FromPopup)).catch(() => {});
  port.onMessage.addListener(told);
  port.onDisconnect.addListener(() => {
    port = null;
    live = null;
    show();
  });
}

/** Play it, waking the player first if it has dozed off. */
async function again(sound: string): Promise<void> {
  await reach();
  await send({ to: "player", t: "again", sound });
}

let saving = false;
/** The last reply as a file. Played again from its rhythm; the words were never here. */
async function save(): Promise<void> {
  if (saving || !last) return;
  const { events } = last;
  saving = true;
  show();
  try {
    const d = direction(soundOf(now));
    const ctx = new OfflineAudioContext(2, 1, 48000);
    const packs = new Map<string, Pack>();
    await Promise.all(d.packs.map(async (id) => packs.set(id, await fetchPack(id, (p) => chrome.runtime.getURL(p), ctx))));
    const gestures = score(d, events, 1);
    const until = (events[events.length - 1]?.at ?? 0) + 7;
    const job = rendering(d.build(48000, packs, 1), gestures, { rate: 48000, from: 0, seconds: until });
    let step = job.next();
    while (!step.done) {
      saveButton.textContent = `${Math.round(step.value * 100)}%`;
      await new Promise((r) => setTimeout(r));
      step = job.next();
    }
    const { l, r } = step.value;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([wav(l, r, 48000) as BlobPart], { type: "audio/wav" }));
    a.download = `a reply, ${d.name}.wav`;
    a.click();
    saveButton.textContent = "saved";
  } catch {
    saveButton.textContent = "couldn't";
  }
  saving = false;
  show();
  setTimeout(() => (saveButton.textContent = "save it"), 1800);
}

/** The tab this is open over. */
const tab = chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => t);
/** Where are we, and is it one of ours? A busy page takes a moment to say. */
async function where(): Promise<void> {
  const id = (await tab)?.id;
  here = (id !== undefined && (await chrome.tabs.sendMessage(id, WHERE).catch(() => null))) || null;
}

/** Chrome gives a shortcut only if nobody else has it. Then it's theirs to pick. */
async function shortcut(): Promise<void> {
  const keys = (await chrome.commands.getAll()).find((c) => c.name === "toggle")?.shortcut;
  const key = $("key");
  key.textContent = `on and off: ${keys || "no shortcut yet"}`;
  key.addEventListener("click", () => void chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));
}

/** Everything that's the same whatever the settings are, before anything's asked. So the first thing you see is all there. */
function furnish(): void {
  for (const d of CHOICES) {
    const row = document.createElement("label");
    row.className = "sound";
    row.innerHTML = '<input type="radio" name="sound" /><span><b></b> <small></small></span>';
    const input = row.querySelector("input")!;
    input.value = d.id;
    row.querySelector("b")!.textContent = d.name;
    row.querySelector("small")!.textContent = d.about ?? "";
    input.addEventListener("change", () => {
      now = { ...now, sound: d.id };
      void change({ sound: d.id }).then(() => {
        // Something's playing: it changes under you. Otherwise, a reminder of what it does.
        if (!live?.playing.length) void again(d.id);
      });
      show();
    });
    $("sounds").append(row);
  }
}

async function main(): Promise<void> {
  furnish();
  able = typeof chrome.offscreen !== "undefined";
  const asked = [where(), shortcut()];
  // Straight from memory. Asking the background would mean waking it.
  const [s, { kept }] = await Promise.all([settings(), chrome.storage.session.get("kept") as Promise<{ kept?: Kept | null }>]);
  now = s;
  last = kept ?? null;
  if (last) draw(last.events);
  show();
  // It opens the way it is. From here on it can take its time changing.
  requestAnimationFrame(() => document.body.classList.add("known"));
  for (const a of asked) void a.then(show, show);
  void reach();

  /** Show it now. Chrome gets round to telling us in a moment. */
  const set = (s: Partial<Settings>): void => {
    now = { ...now, ...s };
    show();
    void change(s);
  };
  on.addEventListener("change", () => set({ on: on.checked }));
  volume.addEventListener("input", () => set({ volume: Number(volume.value) / 100 }));
  away.addEventListener("change", () => set({ away: away.checked }));
  over.addEventListener("change", () => set({ over: over.checked }));
  skip.addEventListener("change", () => {
    if (here) set({ skip: skip.checked ? [...now.skip, here] : now.skip.filter((s) => s !== here) });
  });
  // Chrome closes the player when it's been quiet for a while, and the next reply opens it again. It says hello to the background, and that's heard in here too.
  chrome.runtime.onMessage.addListener((m: unknown) => {
    if (isFor("background", m) && m.t === "hello") join();
  });
  againButton.addEventListener("click", () =>
    void (live?.again ? send({ to: "player", t: "hush" }) : again(soundOf(now))),
  );
  saveButton.addEventListener("click", () => void save());
  onSettings((s) => {
    now = s;
    show();
    void reach();
  });
}

void main();
